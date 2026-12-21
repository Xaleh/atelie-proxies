import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { COMBOS_PADRAO } from "@/lib/acessorios";
import { FRETE_PADRAO } from "@/lib/frete";
import { VALORES_PADRAO } from "@/lib/valores";

const dir = mkdtempSync(join(tmpdir(), "pdr-me-"));
process.env.TURSO_DATABASE_URL = `file:${join(dir, "teste.db")}`;

const { criarPedido, mudarStatus, pedidoPorCodigo, pedidoSchema } = await import("@/lib/orders");
const { salvarConfigDeFrete } = await import("@/lib/frete-servidor");
const { EnvioRecusado, mandarParaOCarrinho, montarEnvio } = await import("@/lib/melhor-envio-carrinho");

const V = { valores: { ...VALORES_PADRAO, faixasDePreco: [{ aPartirDe: 1, centavos: 700 }], freteFixoCentavos: 1500 }, produtos: [], combos: COMBOS_PADRAO };

const item = (qty: number) => ({
  printId: "11111111-1111-4111-8111-111111111111",
  oracleId: "22222222-2222-4222-8222-222222222222",
  name: "Sol Ring",
  printedName: null,
  set: "c21",
  collectorNumber: "263",
  lang: "en" as const,
  image: "https://cards.scryfall.io/normal/front/1/1/11111111.jpg",
  qty,
});

const pedido = {
  nome: "Marina Albuquerque",
  email: "marina@exemplo.com",
  telefone: "(11) 98888-7777",
  entrega: "envio" as const,
  cep: "01001-000",
  cpf: "529.982.247-25",
  rua: "Praça da Sé",
  numero: "1",
  complemento: "ap 2",
  bairro: "Sé",
  cidade: "São Paulo",
  uf: "sp",
  observacoes: "",
  site: "",
};

const remetente = {
  nome: "Ateliê Teste",
  documento: "12.345.678/0001-95",
  telefone: "(31) 99999-0000",
  email: "atelie@exemplo.com",
  rua: "Rua da Bahia",
  numero: "100",
  complemento: "",
  bairro: "Centro",
  cidade: "Belo Horizonte",
  uf: "MG",
};
const config = {
  ...FRETE_PADRAO,
  cepOrigem: "30140000",
  servicos: [1, 2],
  remetente,
  embalagens: [
    { nome: "Singles", ateCartas: 39, alturaCm: 2, larguraCm: 11, comprimentoCm: 16, pesoGramas: 30 },
    { nome: "Decks", ateCartas: 120, alturaCm: 4, larguraCm: 12, comprimentoCm: 17, pesoGramas: 60 },
  ],
  pesoPorCartaGramas: 2,
};

beforeAll(async () => {
  const client = createClient({ url: process.env.TURSO_DATABASE_URL! });
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  client.close();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.MELHOR_ENVIO_TOKEN;
});

describe("endereço separado no fechamento", () => {
  it("pede CPF válido e o endereço em campos", () => {
    expect(pedidoSchema.safeParse({ ...pedido, itens: [item(1)] }).success).toBe(true);
    const r = pedidoSchema.safeParse({ ...pedido, cpf: "111.111.111-11", numero: "", uf: "XX", itens: [item(1)] });
    expect(r.success).toBe(false);
    const campos = r.success ? [] : r.error.issues.map((i) => i.path[0]);
    expect(campos).toEqual(expect.arrayContaining(["cpf", "numero", "uf"]));
    // retirada não pede endereço nem CPF
    expect(pedidoSchema.safeParse({ ...pedido, entrega: "retirada", cpf: "", rua: "", itens: [item(1)] }).success).toBe(true);
  });

  it("guarda as partes do endereço e a linha única", async () => {
    const order = await criarPedido(pedidoSchema.parse({ ...pedido, itens: [item(2)] }), V);
    expect(order.address).toBe("Praça da Sé, 1, ap 2 – Sé, São Paulo/SP");
    expect([order.customerDocument, order.addrStreet, order.addrNumber, order.addrComplement, order.addrDistrict, order.addrCity, order.addrState]).toEqual([
      "52998224725",
      "Praça da Sé",
      "1",
      "ap 2",
      "Sé",
      "São Paulo",
      "SP",
    ]);
  });
});

describe("e-mail e telefone", () => {
  const erros = (p: object) => {
    const r = pedidoSchema.safeParse({ ...pedido, itens: [item(1)], ...p });
    return r.success ? [] : r.error.issues.map((i) => i.path[0]);
  };
  it("envio pede os dois, retirada pede um, e @usuario não é e-mail", () => {
    expect(erros({})).toEqual([]);
    expect(erros({ telefone: "" })).toEqual(["telefone"]);
    expect(erros({ email: "@marina" })).toEqual(["email"]);
    expect(erros({ telefone: "98888-7777" })).toEqual(["telefone"]);
    expect(erros({ entrega: "retirada", email: "" })).toEqual([]);
    expect(erros({ entrega: "retirada", email: "", telefone: "" })).toEqual(["email", "telefone"]);
    // página antiga ainda aberta: contato em um campo só
    expect(erros({ email: "", telefone: "", contato: "marina@exemplo.com" })).toEqual([]);
  });

  it("guarda separado, e pedido antigo só manda o que for válido", async () => {
    const order = await criarPedido(pedidoSchema.parse({ ...pedido, telefone: "+55 (11) 98888-7777", itens: [item(1)] }), V);
    expect([order.customerContact, order.customerEmail, order.customerPhone]).toEqual(["marina@exemplo.com · +55 (11) 98888-7777", "marina@exemplo.com", "11988887777"]);
    const p = (await pedidoPorCodigo(order.code))!;
    const antigo = (customerContact: string) => montarEnvio({ ...p, order: { ...p.order, customerContact, customerEmail: null, customerPhone: null } }, config, 1).to;
    expect(antigo("(11) 98888-7777")).toMatchObject({ phone: "11988887777" });
    expect(antigo("a@b.com")).toMatchObject({ email: "a@b.com" });
    expect(antigo("@marina")).not.toHaveProperty("email");
    expect(antigo("@marina")).not.toHaveProperty("phone");
  });
});

describe("envio para o carrinho do Melhor Envio", () => {
  it("monta a etiqueta completa: remetente, destinatário, produtos, pacote", async () => {
    const order = await criarPedido(pedidoSchema.parse({ ...pedido, itens: [item(10)] }), V);
    const p = (await pedidoPorCodigo(order.code))!;
    const envio = montarEnvio(p, config, 1);
    expect(envio.service).toBe(1);
    // CNPJ do remetente vai como company_document
    expect(envio.from).toMatchObject({ company_document: "12345678000195", postal_code: "30140000", state_abbr: "MG", city: "Belo Horizonte" });
    expect(envio.to).toMatchObject({ name: "Marina Albuquerque", document: "52998224725", email: "marina@exemplo.com", phone: "11988887777", postal_code: "01001000", address: "Praça da Sé", number: "1", complement: "ap 2", district: "Sé", city: "São Paulo", state_abbr: "SP", country_id: "BR" });
    expect(envio.products).toEqual([{ name: "Cartas impressas para jogo de cartas", quantity: "10", unitary_value: "7.00" }]);
    expect(envio.volumes).toEqual([{ height: 2, width: 11, length: 16, weight: 0.05 }]);
    expect(envio.options).toMatchObject({ insurance_value: 70, non_commercial: true, reminder: order.code });
    // remetente incompleto: recusa com o que falta
    expect(() => montarEnvio(p, { ...config, remetente: { ...remetente, telefone: "" } }, 1)).toThrow(/telefone/);
  });

  it("só manda pedido pago, guarda o id e não duplica", async () => {
    await salvarConfigDeFrete(config);
    const order = await criarPedido(pedidoSchema.parse({ ...pedido, itens: [item(3)] }), V);
    process.env.MELHOR_ENVIO_TOKEN = "tok";
    await expect(mandarParaOCarrinho((await pedidoPorCodigo(order.code))!)).rejects.toThrow(/pagamento confirmado/);

    await mudarStatus(order.code, "pago");
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      return new Response(JSON.stringify({ id: "9f1c-abc" }), { status: 201 });
    });
    const id = await mandarParaOCarrinho((await pedidoPorCodigo(order.code))!);
    expect(id).toBe("9f1c-abc");
    expect(chamadas).toHaveLength(1);
    // só o carrinho: nada de checkout, gerar ou imprimir
    expect(chamadas[0].url).toBe("https://melhorenvio.com.br/api/v2/me/cart");
    expect((chamadas[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    const salvo = (await pedidoPorCodigo(order.code))!;
    expect(salvo.order.meCartId).toBe("9f1c-abc");
    expect(salvo.order.meSentAt).toBeTruthy();

    await expect(mandarParaOCarrinho(salvo)).rejects.toThrow(/já está no carrinho/);
    await mandarParaOCarrinho(salvo, true);
    expect(chamadas).toHaveLength(2);
  });

  it("explica quando o token não tem permissão de carrinho", async () => {
    await salvarConfigDeFrete(config);
    const order = await criarPedido(pedidoSchema.parse({ ...pedido, itens: [item(1)] }), V);
    await mudarStatus(order.code, "pago");
    process.env.MELHOR_ENVIO_TOKEN = "tok";
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ message: "Unauthorized" }), { status: 403 }));
    const erro = await mandarParaOCarrinho((await pedidoPorCodigo(order.code))!).catch((e) => e);
    expect(erro).toBeInstanceOf(EnvioRecusado);
    expect(erro.message).toMatch(/cart-read e cart-write/);
    expect((await pedidoPorCodigo(order.code))!.order.meCartId).toBeNull();
  });
});
