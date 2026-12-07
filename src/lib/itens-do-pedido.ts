import { loja } from "@/config/loja";

/** O que identifica uma carta impressa no pedido; a quantidade fica de fora. */
type ItemDoPedido = {
  printId: string;
  oracleId: string;
  name: string;
  printedName: string | null;
  set: string;
  collectorNumber: string;
  lang: "en" | "pt";
  traduzida: boolean;
  image: string;
  qty: number;
  tipo?: "carta" | "ficha";
};

/**
 * Junta as linhas que imprimem exatamente a mesma carta (mesma arte, idioma e
 * texto), somando as quantidades. Cópias separadas no montador que ficaram com a
 * mesma arte viram uma linha só no pedido; as de arte diferente seguem à parte.
 * Uma linha nunca passa de `loja.maxCopiasPorCarta`: o excedente abre outra.
 */
export function juntarIguais<T extends ItemDoPedido>(itens: T[]): T[] {
  const max = loja.maxCopiasPorCarta;
  const out: T[] = [];
  const aberta = new Map<string, number>(); // chave → posição da linha que ainda cabe cópias
  for (const item of itens) {
    const chave = JSON.stringify([item.printId, item.oracleId, item.name, item.printedName, item.set, item.collectorNumber, item.lang, item.traduzida, item.image, item.tipo ?? "carta"]);
    let resta = item.qty;
    const k = aberta.get(chave);
    if (k !== undefined) {
      const cabe = Math.min(resta, max - out[k].qty);
      out[k] = { ...out[k], qty: out[k].qty + cabe };
      resta -= cabe;
      if (out[k].qty >= max) aberta.delete(chave);
    }
    while (resta > 0) {
      const qty = Math.min(resta, max);
      out.push({ ...item, qty });
      resta -= qty;
      if (qty < max) aberta.set(chave, out.length - 1);
    }
  }
  return out;
}
