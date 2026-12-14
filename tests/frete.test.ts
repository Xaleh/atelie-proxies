import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FRETE_PADRAO,
  cepLimpo,
  descreverFrete,
  pacoteDoPedido,
} from "@/lib/frete";
import { cotarNoMelhorEnvio } from "@/lib/frete-servidor";

const config = { ...FRETE_PADRAO, cepOrigem: "30140000" };

describe("pacote do pedido", () => {
  it("usa a menor embalagem que comporta as cartas e soma os pesos", () => {
    expect(pacoteDoPedido(config, 30, 0)).toEqual({
      height: 3,
      width: 11,
      length: 16,
      weight: 0.1,
    });
    expect(pacoteDoPedido(config, 100, 1)).toEqual({
      height: 6,
      width: 11,
      length: 16,
      weight: 0.36,
    });
    // acima da maior, fica a maior
    expect(pacoteDoPedido(config, 9999, 0).height).toBe(10);
  });
  it("limpa o CEP e descreve o frete", () => {
    expect(cepLimpo("31.140-000")).toBe("31140000");
    expect(cepLimpo("123")).toBeNull();
    expect(descreverFrete({ nome: "Correios PAC", prazoDias: 8 })).toBe(
      "Correios PAC · até 8 dias úteis",
    );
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
