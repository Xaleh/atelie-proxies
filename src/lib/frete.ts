import { z } from "zod";

/**
 * Como o ateliê embala e despacha, para cotar o frete no Melhor Envio. Fica no
 * banco (o painel muda em Frete); enquanto ninguém salvar, vale FRETE_PADRAO.
 * Medidas em centímetros, pesos em gramas — as do pacote JÁ embalado.
 */
export type Embalagem = {
  ateCartas: number;
  alturaCm: number;
  larguraCm: number;
  comprimentoCm: number;
  pesoGramas: number;
};

export type ConfigDeFrete = {
  /** CEP de onde os pedidos saem. */
  cepOrigem: string;
  /** Do menor para o maior: vale a primeira que comporta as cartas do pedido. */
  embalagens: Embalagem[];
  pesoPorCartaGramas: number;
  /** Sleeves, deckbox: cada unidade soma este peso. */
  pesoPorAcessorioGramas: number;
  /** Dias de produção somados ao prazo da transportadora. */
  diasDeProducao: number;
  /** Ids dos serviços do Melhor Envio oferecidos à cliente; vazio = todos que cotarem. */
  servicos: number[];
};

export const FRETE_PADRAO: ConfigDeFrete = {
  cepOrigem: "",
  embalagens: [
    {
      ateCartas: 40,
      alturaCm: 3,
      larguraCm: 11,
      comprimentoCm: 16,
      pesoGramas: 40,
    },
    {
      ateCartas: 120,
      alturaCm: 6,
      larguraCm: 11,
      comprimentoCm: 16,
      pesoGramas: 80,
    },
    {
      ateCartas: 2000,
      alturaCm: 10,
      larguraCm: 20,
      comprimentoCm: 25,
      pesoGramas: 200,
    },
  ],
  pesoPorCartaGramas: 2,
  pesoPorAcessorioGramas: 80,
  diasDeProducao: 3,
  servicos: [],
};

const medida = z.number().min(1).max(100);
export const configDeFreteSchema = z.object({
  cepOrigem: z
    .string()
    .regex(/^\d{8}$/, "Informe o CEP de origem com 8 números"),
  embalagens: z
    .array(
      z.object({
        ateCartas: z.number().int().min(1).max(5000),
        alturaCm: medida,
        larguraCm: medida,
        comprimentoCm: medida,
        pesoGramas: z.number().int().min(1).max(30000),
      }),
    )
    .min(1)
    .max(6)
    .refine(
      (l) => l.every((e, i) => i === 0 || e.ateCartas > l[i - 1].ateCartas),
      "Cada embalagem precisa caber mais cartas que a anterior",
    ),
  pesoPorCartaGramas: z.number().min(0).max(50),
  pesoPorAcessorioGramas: z.number().int().min(0).max(5000),
  diasDeProducao: z.number().int().min(0).max(60),
  servicos: z.array(z.number().int().positive()).max(30),
});

/** "31.140-000" ou "31140000" viram "31140000"; null se não for um CEP. */
export function cepLimpo(texto: string | null | undefined): string | null {
  const s = String(texto ?? "").replace(/\D/g, "");
  return s.length === 8 ? s : null;
}

export type Pacote = {
  height: number;
  width: number;
  length: number;
  weight: number;
};

/** O pacote do pedido: a menor embalagem em que cabem as cartas, mais o peso de tudo (kg). */
export function pacoteDoPedido(
  config: ConfigDeFrete,
  cartas: number,
  acessorios: number,
): Pacote {
  const e =
    config.embalagens.find((x) => cartas <= x.ateCartas) ??
    config.embalagens[config.embalagens.length - 1];
  const gramas =
    e.pesoGramas +
    cartas * config.pesoPorCartaGramas +
    acessorios * config.pesoPorAcessorioGramas;
  return {
    height: e.alturaCm,
    width: e.larguraCm,
    length: e.comprimentoCm,
    weight: Math.max(0.01, Math.round(gramas) / 1000),
  };
}

/** Uma opção de frete cotada, como a cliente vê e o pedido guarda. */
export type OpcaoDeFrete = {
  id: number;
  nome: string;
  centavos: number;
  prazoDias: number | null;
};

/** "Correios PAC · 5 a 7 dias úteis" */
export function descreverFrete(
  o: Pick<OpcaoDeFrete, "nome" | "prazoDias">,
): string {
  return o.prazoDias
    ? `${o.nome} · até ${o.prazoDias} ${o.prazoDias === 1 ? "dia útil" : "dias úteis"}`
    : o.nome;
}
