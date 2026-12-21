import { afterEach, describe, expect, it, vi } from "vitest";
import { cpfValido } from "@/lib/cpf";
import { FRETE_PADRAO, REMETENTE_VAZIO, cepLimpo, descreverFrete, embalagemDoPedido, faltasNoRemetente, pacoteDoPedido } from "@/lib/frete";
import { cotarNoMelhorEnvio } from "@/lib/frete-servidor";

const config = { ...FRETE_PADRAO, cepOrigem: "30140000" };
const REMETENTE = {
  nome: "Ateliê Teste",
  documento: "529.982.247-25",
  telefone: "(31) 99999-0000",
  email: "atelie@exemplo.com",
  rua: "Rua da Bahia",
  numero: "100",
  complemento: "",
  bairro: "Centro",
  cidade: "Belo Horizonte",
  uf: "MG",
};

describe("CPF", () => {
  it("confere os dígitos", () => {
    expect(cpfValido("529.982.247-25")).toBe("52998224725");
    expect(cpfValido("529.982.247-26")).toBeNull();
    expect(cpfValido("111.111.111-11")).toBeNull();
  });
});

describe("pacote do pedido", () => {
  const embalagens = [
    { nome: "Singles", ateCartas: 39, alturaCm: 2, larguraCm: 11, comprimentoCm: 16, pesoGramas: 30 },
    { nome: "Decks", ateCartas: 120, alturaCm: 4, larguraCm: 12, comprimentoCm: 17, pesoGramas: 60 },
    { nome: "Packs", ateCartas: 5000, alturaCm: 10, larguraCm: 20, comprimentoCm: 25, pesoGramas: 200 },
  ];
  const c = { ...config, embalagens, pesoPorCartaGramas: 2, pesoPorAcessorioGramas: 80 };
  it("escolhe a categoria pela quantidade de cartas e soma os pesos", () => {
    expect(embalagemDoPedido(c, 39).nome).toBe("Singles");
    expect(embalagemDoPedido(c, 40).nome).toBe("Decks");
    expect(embalagemDoPedido(c, 121).nome).toBe("Packs");
    expect(pacoteDoPedido(c, 30, 0)).toEqual({ height: 2, width: 11, length: 16, weight: 0.09 });
    expect(pacoteDoPedido(c, 100, 1)).toEqual({ height: 4, width: 12, length: 17, weight: 0.34 });
    // acima da maior, fica a maior
    expect(pacoteDoPedido(c, 9999, 0).height).toBe(10);
  });
  it("limpa o CEP e descreve o frete", () => {
    expect(cepLimpo("31.140-000")).toBe("31140000");
    expect(cepLimpo("123")).toBeNull();
    expect(descreverFrete({ nome: "Correios PAC", prazoDias: 8 })).toBe("Correios PAC · até 8 dias úteis");
  });
  it("diz o que falta no remetente", () => {
    expect(faltasNoRemetente(REMETENTE_VAZIO)).toContain("CPF ou CNPJ");
    expect(faltasNoRemetente(REMETENTE)).toEqual([]);
  });
});

describe("cotação no Melhor Envio", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("manda o pacote, usa o preço da conta, soma a produção e ordena pelo preço", async () => {
    vi.stubEnv("MELHOR_ENVIO_TOKEN", "tok");
    vi.stubEnv("MELHOR_ENVIO_CONTATO", "loja@exemplo.com");
    let pedido: { url: string; init: RequestInit } | null = null;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      pedido = { url, init };
      return Response.json([
        {
          id: 2,
          name: "SEDEX",
          price: "30.10",
          custom_price: "28.50",
          delivery_time: 2,
          company: { name: "Correios" },
        },
        {
          id: 1,
          name: "PAC",
          price: "19.90",
          delivery_time: 6,
          company: { name: "Correios" },
        },
        {
          id: 3,
          name: ".Package",
          error: "Transportadora não atende este trecho.",
        },
      ]);
    });
    const opcoes = await cotarNoMelhorEnvio(
      { ...config, servicos: [1, 2] },
      "01001000",
      pacoteDoPedido(config, 30, 0),
      12000,
    );
    expect(opcoes).toEqual([
      { id: 1, nome: "Correios PAC", centavos: 1990, prazoDias: 9 },
      { id: 2, nome: "Correios SEDEX", centavos: 2850, prazoDias: 5 },
    ]);
    expect(pedido!.url).toBe(
      "https://melhorenvio.com.br/api/v2/me/shipment/calculate",
    );
    const h = pedido!.init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer tok");
    expect(h["User-Agent"]).toContain("loja@exemplo.com");
    const corpo = JSON.parse(String(pedido!.init.body));
    expect(corpo).toMatchObject({
      from: { postal_code: "30140000" },
      to: { postal_code: "01001000" },
      options: { insurance_value: 120 },
      services: "1,2",
    });
  });

  it("token recusado ou nenhuma opção viram erro claro", async () => {
    vi.stubEnv("MELHOR_ENVIO_TOKEN", "tok");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    await expect(
      cotarNoMelhorEnvio(config, "01001000", pacoteDoPedido(config, 1, 0), 100),
    ).rejects.toThrow(/token/);
    vi.stubGlobal("fetch", async () =>
      Response.json([{ id: 1, name: "PAC", error: "CEP sem atendimento" }]),
    );
    await expect(
      cotarNoMelhorEnvio(config, "01001000", pacoteDoPedido(config, 1, 0), 100),
    ).rejects.toThrow(/Nenhuma/);
  });
});
