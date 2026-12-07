import { describe, expect, it } from "vitest";
import { parseDecklist } from "@/lib/decklist";
import { buscarFichas, nomeDeFicha } from "@/lib/scryfall";

describe("busca de fichas com t:", () => {
  it("troca os nomes comuns em português pelo nome em inglês", async () => {
    const pedidos: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      pedidos.push(decodeURIComponent(String(url)));
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    try {
      await buscarFichas("Espírito");
    } finally {
      globalThis.fetch = original;
    }
    expect(
      pedidos.some(
        (u) => u.includes('name:"Spirit"') || u.includes("name:Spirit"),
      ),
    ).toBe(true);
  });
  it("reconhece t: com e sem espaço, e só no começo", () => {
    expect(nomeDeFicha("t: tesouro")).toBe("tesouro");
    expect(nomeDeFicha("T:Treasure")).toBe("Treasure");
    expect(nomeDeFicha("Treasure Chest")).toBeNull();
    expect(nomeDeFicha("at: x")).toBeNull();
  });
  it("na lista colada, a linha guarda o t: para o servidor saber que é ficha", () => {
    expect(parseDecklist("2 t: Treasure\n1 Sol Ring")).toEqual([
      expect.objectContaining({ name: "t: Treasure", qty: 2 }),
      expect.objectContaining({ name: "Sol Ring", qty: 1 }),
    ]);
  });
});
