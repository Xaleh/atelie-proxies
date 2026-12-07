import { describe, expect, it } from "vitest";
import { loja } from "@/config/loja";
import { juntarIguais } from "@/lib/itens-do-pedido";

const item = (printId: string, qty: number, lang: "en" | "pt" = "en") => ({
  printId,
  oracleId: "o-1",
  name: "Mountain",
  printedName: null,
  set: "sld",
  collectorNumber: printId,
  lang,
  traduzida: false,
  image: `https://cards.scryfall.io/${printId}.jpg`,
  qty,
});

describe("juntarIguais", () => {
  it("junta cópias separadas que ficaram com a mesma arte", () => {
    const out = juntarIguais([item("a", 1), item("a", 1), item("b", 1), item("a", 1)]);
    expect(out.map((i) => [i.printId, i.qty])).toEqual([["a", 3], ["b", 1]]);
  });

  it("mantém separadas a mesma arte em idiomas diferentes", () => {
    expect(juntarIguais([item("a", 1, "en"), item("a", 1, "pt")])).toHaveLength(2);
  });

  it("não deixa uma linha passar do máximo de cópias", () => {
    const max = loja.maxCopiasPorCarta;
    const out = juntarIguais([item("a", max), item("a", 3), item("a", 2)]);
    expect(out.map((i) => i.qty)).toEqual([max, 5]);
  });

  it("uma lista de 600 terrenos iguais separados cabe no pedido", () => {
    const out = juntarIguais(Array.from({ length: 600 }, () => item("a", 1)));
    expect(out.reduce((n, i) => n + i.qty, 0)).toBe(600);
    expect(out.length).toBeLessThanOrEqual(Math.ceil(600 / loja.maxCopiasPorCarta));
  });
});
