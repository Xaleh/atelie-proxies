import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import {
  FRETE_PADRAO,
  configDeFreteSchema,
  pacoteDoPedido,
  type ConfigDeFrete,
  type OpcaoDeFrete,
  type Pacote,
} from "./frete";

const { settings } = schema;
const CHAVE = "frete";

/** O Melhor Envio está ligado: há token no Netlify. Sem ele, vale o frete fixo de Valores. */
export function melhorEnvioLigado(): boolean {
  return Boolean(process.env.MELHOR_ENVIO_TOKEN);
}

export async function configDeFrete(): Promise<{
  config: ConfigDeFrete;
  salvoEm: string | null;
}> {
  const [linha] = await db()
    .select()
    .from(settings)
    .where(eq(settings.key, CHAVE))
    .limit(1);
  if (linha) {
    try {
      const lido = configDeFreteSchema.safeParse(JSON.parse(linha.value));
      if (lido.success) return { config: lido.data, salvoEm: linha.updatedAt };
    } catch {
      // cai no padrão
    }
  }
  return { config: FRETE_PADRAO, salvoEm: null };
}

export async function salvarConfigDeFrete(
  config: ConfigDeFrete,
): Promise<void> {
  const value = JSON.stringify(configDeFreteSchema.parse(config));
  const agora = new Date().toISOString().replace("T", " ").slice(0, 19);
  await db()
    .insert(settings)
    .values({ key: CHAVE, value, updatedAt: agora })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: agora },
    });
}

export class FreteIndisponivel extends Error {}

type RespostaDoServico = {
  id: number;
  name: string;
  price?: string;
  custom_price?: string;
  delivery_time?: number;
  custom_delivery_time?: number;
  error?: string;
  company?: { name?: string };
};

/**
 * Cota o pacote no Melhor Envio, com os preços e descontos da conta do ateliê.
 * Devolve as opções sem erro, da mais barata para a mais cara. Erro de rede,
 * token recusado ou CEP sem atendimento viram FreteIndisponivel.
 */
export async function cotarNoMelhorEnvio(
  config: ConfigDeFrete,
  cepDestino: string,
  pacote: Pacote,
  valorSeguradoCentavos: number,
): Promise<OpcaoDeFrete[]> {
  const token = process.env.MELHOR_ENVIO_TOKEN;
  if (!token)
    throw new FreteIndisponivel("O Melhor Envio não está configurado.");
  if (!config.cepOrigem)
    throw new FreteIndisponivel("Falta o CEP de origem no painel (Frete).");
  // MELHOR_ENVIO_BASE só para testes locais; MELHOR_ENVIO_SANDBOX=1 usa o ambiente de testes do Melhor Envio
  const base =
    process.env.MELHOR_ENVIO_BASE ??
    (process.env.MELHOR_ENVIO_SANDBOX === "1"
      ? "https://sandbox.melhorenvio.com.br"
      : "https://melhorenvio.com.br");
  const contato =
    process.env.MELHOR_ENVIO_CONTATO || "contato@proxydoreis.com.br";
  let res: Response;
  try {
    res = await fetch(`${base}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        // o Melhor Envio exige o nome da aplicação e um e-mail de contato
        "User-Agent": `Proxy do Reis (${contato})`,
      },
      body: JSON.stringify({
        from: { postal_code: config.cepOrigem },
        to: { postal_code: cepDestino },
        package: pacote,
        options: {
          insurance_value: valorSeguradoCentavos / 100,
          receipt: false,
          own_hand: false,
        },
        ...(config.servicos.length
          ? { services: config.servicos.join(",") }
          : {}),
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch {
    throw new FreteIndisponivel("O Melhor Envio não respondeu.");
  }
  if (!res.ok) {
    console.error(
      "[frete] Melhor Envio respondeu",
      res.status,
      await res.text().catch(() => ""),
    );
    throw new FreteIndisponivel(
      res.status === 401
        ? "O token do Melhor Envio foi recusado."
        : "O Melhor Envio não conseguiu cotar agora.",
    );
  }
  const lista = (await res.json()) as RespostaDoServico[] | RespostaDoServico;
  const opcoes = (Array.isArray(lista) ? lista : [lista])
    // só os serviços marcados no painel (o Melhor Envio já filtra; aqui é a garantia)
    .filter((s) => !config.servicos.length || config.servicos.includes(s.id))
    .filter((s) => !s.error && (s.custom_price ?? s.price))
    .map((s) => {
      const prazo = s.custom_delivery_time ?? s.delivery_time;
      return {
        id: s.id,
        nome: [s.company?.name, s.name].filter(Boolean).join(" "),
        centavos: Math.round(
          parseFloat(String(s.custom_price ?? s.price)) * 100,
        ),
        prazoDias: prazo ? prazo + config.diasDeProducao : null,
      };
    })
    .filter((o) => Number.isFinite(o.centavos) && o.centavos > 0)
    .sort((a, b) => a.centavos - b.centavos);
  if (!opcoes.length)
    throw new FreteIndisponivel(
      "Nenhuma transportadora atende esse CEP com este pacote.",
    );
  return opcoes;
}

export type ResultadoDaCotacao =
  | { ligado: false }
  | { ligado: true; opcoes: OpcaoDeFrete[] }
  | { ligado: true; opcoes: []; erro: string };

/**
 * Opções de frete de um pedido: monta o pacote (cartas + fichas + acessórios)
 * e cota com o valor do pedido como valor segurado. É o que o fechamento mostra
 * e o que o servidor confere ao criar o pedido.
 */
export async function cotarPedido(
  cep: string,
  cartas: number,
  fichas: number,
  acessorios: number,
  valorCentavos: number,
): Promise<ResultadoDaCotacao> {
  if (!melhorEnvioLigado()) return { ligado: false };
  try {
    const { config } = await configDeFrete();
    const pacote = pacoteDoPedido(config, cartas + fichas, acessorios);
    return {
      ligado: true,
      opcoes: await cotarNoMelhorEnvio(config, cep, pacote, valorCentavos),
    };
  } catch (err) {
    if (!(err instanceof FreteIndisponivel)) console.error("[frete]", err);
    return {
      ligado: true,
      opcoes: [],
      erro:
        err instanceof FreteIndisponivel
          ? err.message
          : "Não consegui cotar o frete agora.",
    };
  }
}
