"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { loja } from "@/config/loja";
import { LIMITES_DE_ACESSORIOS, type Escolha } from "./acessorios";
import type { CardPrint, CartItem, CatalogEntry, Lang } from "./types";

const CHAVE = "proxy-do-reis:carrinho:v1";
const CHAVE_ACESSORIOS = "proxy-do-reis:acessorios:v1";

type Carrinho = {
  itens: CartItem[];
  /** Falso até o carrinho salvo no navegador ser lido. */
  pronto: boolean;
  quantidade: number;
  /** Sleeves e deckbox escolhidos, pelo id do produto no catálogo. */
  acessorios: Escolha[];
  /** Define quantas unidades de um acessório vão no pedido; zero tira. */
  mudarAcessorio: (id: number, qty: number) => void;
  /** `separar`: cada cópia entra como uma carta à parte, para escolher uma arte para cada. */
  adicionar: (entradas: Array<{ entry: CatalogEntry; qty: number }>, idioma: Lang, separar?: boolean) => void;
  // as funções abaixo recebem a `chave` da linha do carrinho
  mudarQuantidade: (chave: string, qty: number) => void;
  mudarIdioma: (chave: string, lang: Lang) => void;
  escolherArte: (chave: string, print: CardPrint) => void;
  remover: (chave: string) => void;
  /** Divide a linha em uma carta por cópia, lado a lado, cada uma com a arte que estava. */
  separar: (chave: string) => void;
  /** Junta de volta todas as cópias da carta numa linha só, com a arte da primeira. */
  juntar: (oracleId: string) => void;
  tudoEmPortugues: () => void;
  limpar: () => void;
};

const Ctx = createContext<Carrinho | null>(null);

function limitar(qty: number): number {
  return Math.max(1, Math.min(loja.maxCopiasPorCarta, Math.round(qty) || 1));
}

let contador = 0;
/** Chave nova para uma cópia separada da carta. */
function novaChave(oracleId: string): string {
  contador++;
  return `${oracleId}#${Date.now().toString(36)}${contador.toString(36)}`;
}

/** Linhas de uma cópia cada, com a mesma arte e idioma da linha original. */
function copias(item: CartItem, n: number, manterPrimeira: boolean): CartItem[] {
  return Array.from({ length: n }, (_, i) => ({ ...item, qty: 1, chave: i === 0 && manterPrimeira ? item.chave : novaChave(item.oracleId) }));
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [itens, setItens] = useState<CartItem[]>([]);
  const [acessorios, setAcessorios] = useState<Escolha[]>([]);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    try {
      const salvo = window.localStorage.getItem(CHAVE);
      // Carrinhos antigos não tinham a escolha de arte: viram "padrao".
      // Carrinhos de antes da separação por cópia não tinham chave: usam o oracleId.
      const lidos = salvo
        ? (JSON.parse(salvo) as Array<Omit<CartItem, "arte" | "chave"> & { arte?: CartItem["arte"]; chave?: string }>)
        : [];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura única do navegador ao montar
      if (lidos.length) setItens(lidos.map((i) => ({ ...i, arte: i.arte ?? "padrao", chave: i.chave ?? i.oracleId })));
      const extras = JSON.parse(window.localStorage.getItem(CHAVE_ACESSORIOS) ?? "[]") as unknown;
      if (Array.isArray(extras)) {
        const validos = extras.filter((e): e is Escolha => Number.isInteger(e?.id) && Number.isInteger(e?.qty) && e.qty > 0);
        if (validos.length) setAcessorios(validos);
      }
    } catch {
      // Carrinho ilegível ou armazenamento bloqueado: começa vazio.
    }
    setPronto(true);
  }, []);

  useEffect(() => {
    if (!pronto) return;
    try {
      window.localStorage.setItem(CHAVE, JSON.stringify(itens));
      window.localStorage.setItem(CHAVE_ACESSORIOS, JSON.stringify(acessorios));
    } catch {
      // Sem armazenamento, o carrinho vale só enquanto a aba estiver aberta.
    }
  }, [itens, acessorios, pronto]);

  const adicionar = useCallback<Carrinho["adicionar"]>((entradas, idioma, separar = false) => {
    setItens((atual) => {
      const proximo = [...atual];
      for (const { entry, qty } of entradas) {
        const n = limitar(qty);
        // depois da última linha que já existe da carta, para as cópias ficarem juntas
        let fim = -1;
        proximo.forEach((x, k) => x.oracleId === entry.oracleId && (fim = k));
        const jaSeparada = fim >= 0 && proximo.filter((x) => x.oracleId === entry.oracleId).length > 1;
        if (fim >= 0 && !separar && !jaSeparada) {
          proximo[fim] = { ...proximo[fim], qty: limitar(proximo[fim].qty + n) };
          continue;
        }
        const base: CartItem =
          fim >= 0
            ? { ...proximo[fim], qty: n }
            : { chave: entry.oracleId, oracleId: entry.oracleId, name: entry.name, en: entry.en, pt: entry.pt, lang: idioma, arte: "padrao", qty: n };
        const novas = separar || jaSeparada ? copias(base, n, fim < 0) : [base];
        if (fim >= 0) proximo.splice(fim + 1, 0, ...novas);
        else proximo.push(...novas);
      }
      return proximo;
    });
  }, []);

  const alterar = useCallback((chave: string, fn: (item: CartItem) => CartItem) => {
    setItens((atual) => atual.map((x) => (x.chave === chave ? fn(x) : x)));
  }, []);

  const valor = useMemo<Carrinho>(() => {
    const quantidade = itens.reduce((n, i) => n + i.qty, 0);
    return {
      itens,
      pronto,
      quantidade,
      acessorios,
      mudarAcessorio: (id, qty) => {
        const n = Math.max(0, Math.min(LIMITES_DE_ACESSORIOS.porProduto, Math.round(qty) || 0));
        setAcessorios((atual) => {
          const resto = atual.filter((e) => e.id !== id);
          if (n === 0) return resto;
          // mantém a posição de quem já estava na lista
          return atual.some((e) => e.id === id) ? atual.map((e) => (e.id === id ? { id, qty: n } : e)) : [...resto, { id, qty: n }];
        });
      },
      adicionar,
      mudarQuantidade: (id, qty) => alterar(id, (x) => ({ ...x, qty: limitar(qty) })),
      // Voltar para o inglês com a impressão em português escolhida volta para a arte em inglês.
      mudarIdioma: (id, lang) =>
        alterar(id, (x) => ({ ...x, lang, arte: lang === "en" && x.arte === "pt" ? "padrao" : x.arte })),
      // Arte em português leva o texto junto; arte em inglês mantém o idioma escolhido.
      escolherArte: (id, print) =>
        alterar(id, (x) =>
          print.lang === "pt" ? { ...x, pt: print, arte: "pt", lang: "pt" } : { ...x, en: print, arte: "en" },
        ),
      remover: (id) => setItens((atual) => atual.filter((x) => x.chave !== id)),
      separar: (id) => setItens((atual) => atual.flatMap((x) => (x.chave === id ? copias(x, x.qty, true) : [x]))),
      juntar: (oracleId) =>
        setItens((atual) => {
          const delas = atual.filter((x) => x.oracleId === oracleId);
          if (delas.length < 2) return atual;
          const qty = limitar(delas.reduce((n, x) => n + x.qty, 0));
          return atual.flatMap((x) => (x === delas[0] ? [{ ...x, chave: oracleId, qty }] : x.oracleId === oracleId ? [] : [x]));
        }),
      tudoEmPortugues: () => setItens((atual) => atual.map((x) => ({ ...x, lang: "pt" }))),
      limpar: () => {
        setItens([]);
        setAcessorios([]);
      },
    };
  }, [itens, acessorios, pronto, adicionar, alterar]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useCart(): Carrinho {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart precisa estar dentro de <CartProvider>");
  return ctx;
}
