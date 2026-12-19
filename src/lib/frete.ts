import { z } from "zod";

/**
 * Como o ateliê embala e despacha, para cotar o frete e preencher a etiqueta no
 * Melhor Envio. Fica no banco (o painel muda em Frete); enquanto ninguém salvar,
 * vale FRETE_PADRAO. Medidas em centímetros, pesos em gramas — as do pacote JÁ embalado.
 */
export type Embalagem = {
  /** Singles, Decks, Packs… (aparece no pedido do painel). */
  nome: string;
  ateCartas: number;
  alturaCm: number;
  larguraCm: number;
  comprimentoCm: number;
  pesoGramas: number;
};

/** Quem despacha: vai como remetente na etiqueta do Melhor Envio. */
export type Remetente = {
  nome: string;
  /** CPF ou CNPJ. */
  documento: string;
  telefone: string;
  email: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
};

export const REMETENTE_VAZIO: Remetente = {
  nome: "",
  documento: "",
  telefone: "",
  email: "",
  rua: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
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
  remetente: Remetente;
};

export const FRETE_PADRAO: ConfigDeFrete = {
  cepOrigem: "",
  // medidas provisórias: o ateliê troca pelas do pacote de verdade no painel (Frete)
  embalagens: [
    { nome: "Singles", ateCartas: 39, alturaCm: 2, larguraCm: 11, comprimentoCm: 16, pesoGramas: 30 },
    { nome: "Decks", ateCartas: 120, alturaCm: 4, larguraCm: 12, comprimentoCm: 17, pesoGramas: 60 },
    { nome: "Packs", ateCartas: 5000, alturaCm: 10, larguraCm: 20, comprimentoCm: 25, pesoGramas: 200 },
  ],
  pesoPorCartaGramas: 2,
  pesoPorAcessorioGramas: 80,
  diasDeProducao: 3,
  servicos: [],
  remetente: REMETENTE_VAZIO,
};

const medida = z.number().min(1).max(100);
const campo = (max: number) => z.string().trim().max(max).optional().default("");

export const configDeFreteSchema = z.object({
  cepOrigem: z.string().regex(/^\d{8}$/, "Informe o CEP de origem com 8 números"),
  embalagens: z
    .array(
      z.object({
        nome: campo(30),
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
  // configurações salvas antes do remetente existir continuam valendo
  remetente: z
    .object({
      nome: campo(120),
      documento: campo(20),
      telefone: campo(30),
      email: campo(160),
      rua: campo(160),
      numero: campo(20),
      complemento: campo(80),
      bairro: campo(80),
      cidade: campo(80),
      uf: campo(2),
    })
    .optional()
    .default(REMETENTE_VAZIO),
});

/** "31.140-000" ou "31140000" viram "31140000"; null se não for um CEP. */
export function cepLimpo(texto: string | null | undefined): string | null {
  const s = String(texto ?? "").replace(/\D/g, "");
  return s.length === 8 ? s : null;
}

export type Pacote = { height: number; width: number; length: number; weight: number };

/** A categoria (embalagem) do pedido: a primeira em que cabem as cartas. */
export function embalagemDoPedido(config: ConfigDeFrete, cartas: number): Embalagem {
  return config.embalagens.find((x) => cartas <= x.ateCartas) ?? config.embalagens[config.embalagens.length - 1];
}

/** O pacote do pedido: a menor embalagem em que cabem as cartas, mais o peso de tudo (kg). */
export function pacoteDoPedido(config: ConfigDeFrete, cartas: number, acessorios: number): Pacote {
  const e = embalagemDoPedido(config, cartas);
  const gramas = e.pesoGramas + cartas * config.pesoPorCartaGramas + acessorios * config.pesoPorAcessorioGramas;
  return { height: e.alturaCm, width: e.larguraCm, length: e.comprimentoCm, weight: Math.max(0.01, Math.round(gramas) / 1000) };
}

/** O que falta no remetente para mandar pedidos ao Melhor Envio ([] = completo). */
export function faltasNoRemetente(r: Remetente): string[] {
  const doc = r.documento.replace(/\D/g, "");
  return [
    !r.nome && "nome",
    doc.length !== 11 && doc.length !== 14 && "CPF ou CNPJ",
    r.telefone.replace(/\D/g, "").length < 10 && "telefone com DDD",
    !/^\S+@\S+\.\S+$/.test(r.email) && "e-mail",
    !r.rua && "rua",
    !r.numero && "número",
    !r.bairro && "bairro",
    !r.cidade && "cidade",
    r.uf.length !== 2 && "estado",
  ].filter((x): x is string => Boolean(x));
}

/** Uma opção de frete cotada, como a cliente vê e o pedido guarda. */
export type OpcaoDeFrete = { id: number; nome: string; centavos: number; prazoDias: number | null };

/** "Correios PAC · até 8 dias úteis" */
export function descreverFrete(o: Pick<OpcaoDeFrete, "nome" | "prazoDias">): string {
  return o.prazoDias ? `${o.nome} · até ${o.prazoDias} ${o.prazoDias === 1 ? "dia útil" : "dias úteis"}` : o.nome;
}
