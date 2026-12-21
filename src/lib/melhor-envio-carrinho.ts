import { eq } from "drizzle-orm";
import { emailValido, telefoneValido } from "./contato";
import { cpfValido } from "./cpf";
import { db, schema } from "./db";
import { faltasNoRemetente, pacoteDoPedido, type ConfigDeFrete } from "./frete";
import { configDeFrete } from "./frete-servidor";
import type { PedidoCompleto } from "./orders";
import { siteUrl } from "./site";

const { orders } = schema;

/** Não deu para mandar ao carrinho: a mensagem diz o que corrigir. */
export class EnvioRecusado extends Error {}

const soNumeros = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "");
const reais = (centavos: number) => (Math.round(centavos) / 100).toFixed(2);

/**
 * Monta o envio do pedido como o Melhor Envio pede para o carrinho: remetente
 * (o ateliê), destinatária, declaração de conteúdo, o pacote da categoria e o
 * serviço que a cliente escolheu. Não paga nada: o pagamento é feito pelo
 * ateliê no próprio Melhor Envio.
 */
export function montarEnvio(p: PedidoCompleto, config: ConfigDeFrete, servicoPadrao?: number) {
  const { order, items, accessories } = p;
  const faltaRemetente = faltasNoRemetente(config.remetente);
  if (faltaRemetente.length) throw new EnvioRecusado(`Complete os dados do remetente em Frete: ${faltaRemetente.join(", ")}.`);
  if (!config.cepOrigem) throw new EnvioRecusado("Falta o CEP de origem em Frete.");
  if (!order.addrStreet || !order.addrCity) {
    throw new EnvioRecusado("Este pedido foi feito antes do endereço separado em campos: preencha o envio direto no Melhor Envio.");
  }
  const cpf = cpfValido(order.customerDocument);
  if (!cpf) throw new EnvioRecusado("O pedido está sem um CPF válido da cliente.");
  const servico = order.shippingServiceId ?? servicoPadrao;
  if (!servico) throw new EnvioRecusado("O pedido não tem um frete do Melhor Envio escolhido (foi com o frete fixo).");

  const cartas = items.filter((i) => i.kind !== "ficha").reduce((n, i) => n + i.quantity, 0);
  const fichas = items.filter((i) => i.kind === "ficha").reduce((n, i) => n + i.quantity, 0);
  const nAcessorios = accessories.reduce((n, a) => n + a.quantity, 0);
  // declaração de conteúdo: o que vai na caixa e quanto a cliente pagou por cada coisa
  const valorDasCartas = Math.max(0, order.subtotalCents - order.discountCents);
  const products = [
    { name: "Cartas impressas para jogo de cartas", quantity: String(cartas), unitary_value: reais(valorDasCartas / Math.max(1, cartas)) },
    ...accessories.map((a) => ({ name: a.name.slice(0, 60), quantity: String(a.quantity), unitary_value: reais(a.unitCents) })),
  ];
  const segurado = valorDasCartas + accessories.reduce((n, a) => n + a.unitCents * a.quantity, 0);

  const r = config.remetente;
  const docRemetente = soNumeros(r.documento);
  // pedidos de antes do e-mail e telefone separados: aproveita o contato, se for um dos dois
  const email = order.customerEmail ?? emailValido(order.customerContact);
  const telefone = order.customerPhone ?? telefoneValido(order.customerContact);
  return {
    service: servico,
    from: {
      name: r.nome,
      phone: soNumeros(r.telefone),
      email: r.email,
      ...(docRemetente.length === 14 ? { company_document: docRemetente, state_register: "ISENTO" } : { document: docRemetente }),
      address: r.rua,
      complement: r.complemento,
      number: r.numero,
      district: r.bairro,
      city: r.cidade,
      state_abbr: r.uf.toUpperCase(),
      country_id: "BR",
      postal_code: config.cepOrigem,
    },
    to: {
      name: order.customerName,
      ...(email ? { email } : {}),
      ...(telefone ? { phone: telefone } : {}),
      document: cpf,
      address: order.addrStreet,
      complement: order.addrComplement ?? "",
      number: order.addrNumber ?? "S/N",
      district: order.addrDistrict ?? "",
      city: order.addrCity,
      state_abbr: (order.addrState ?? "").toUpperCase(),
      country_id: "BR",
      postal_code: soNumeros(order.cep),
    },
    products,
    volumes: [pacoteDoPedido(config, cartas + fichas, nAcessorios)],
    options: {
      insurance_value: Number(reais(segurado)),
      receipt: false,
      own_hand: false,
      reverse: false,
      non_commercial: true,
      platform: "Proxy do Reis",
      reminder: order.code,
      tags: [{ tag: order.code, url: `${siteUrl()}/admin/pedidos/${order.code}` }],
    },
  };
}

/**
 * Manda o pedido pago para o carrinho do Melhor Envio. Só o carrinho: a compra
 * da etiqueta fica com o ateliê, no Melhor Envio. Guarda o id do envio no pedido.
 * Pedido já mandado só vai de novo com `deNovo` (para não duplicar no carrinho).
 */
export async function mandarParaOCarrinho(p: PedidoCompleto, deNovo = false): Promise<string> {
  const token = process.env.MELHOR_ENVIO_TOKEN;
  if (!token) throw new EnvioRecusado("O token do Melhor Envio não está cadastrado no Netlify.");
  if (p.order.delivery !== "envio") throw new EnvioRecusado("Este pedido é para retirar no ateliê.");
  if (p.order.status === "recebido" || p.order.status === "cancelado") {
    throw new EnvioRecusado("Só pedidos com pagamento confirmado vão para o Melhor Envio.");
  }
  if (p.order.meCartId && !deNovo) throw new EnvioRecusado("Este pedido já está no carrinho do Melhor Envio.");
  const { config } = await configDeFrete();
  const envio = montarEnvio(p, config, config.servicos[0]);

  const base = process.env.MELHOR_ENVIO_BASE ?? (process.env.MELHOR_ENVIO_SANDBOX === "1" ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br");
  const contato = process.env.MELHOR_ENVIO_CONTATO || "contato@proxydoreis.com.br";
  let res: Response;
  try {
    res = await fetch(`${base}/api/v2/me/cart`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "User-Agent": `Proxy do Reis (${contato})`,
      },
      body: JSON.stringify(envio),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new EnvioRecusado("O Melhor Envio não respondeu. Tente de novo em alguns minutos.");
  }
  const corpo = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string; errors?: Record<string, string[]> };
  if (!res.ok || !corpo.id) {
    console.error("[melhor-envio/carrinho]", res.status, JSON.stringify(corpo).slice(0, 2000));
    if (res.status === 401 || res.status === 403) throw new EnvioRecusado("O token do Melhor Envio não tem permissão de carrinho (cart-read e cart-write).");
    const detalhes = corpo.errors ? Object.values(corpo.errors).flat().slice(0, 3).join(" ") : "";
    throw new EnvioRecusado(`O Melhor Envio recusou: ${[corpo.message ?? corpo.error, detalhes].filter(Boolean).join(" ") || `erro ${res.status}`}`);
  }
  await db()
    .update(orders)
    .set({ meCartId: corpo.id, meSentAt: new Date().toISOString().replace("T", " ").slice(0, 19) })
    .where(eq(orders.id, p.order.id));
  return corpo.id;
}
