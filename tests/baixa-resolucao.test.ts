import { describe, expect, it } from "vitest";
import { impressaoEscolhida, modoDoTexto, type CardPrint } from "@/lib/types";

const print = (lang: string, extra: Partial<CardPrint> = {}): CardPrint => ({
  id: lang, oracleId: "o", name: "Kamiz", printedName: null, lang, set: "ncc", setName: "NCC", collectorNumber: "188", image: "x", ...extra,
});

describe("impressão oficial em português em baixa resolução", () => {
  const item = { en: print("en"), pt: print("pt", { baixaResolucao: true }), lang: "pt" as const, arte: "padrao" as const };
  it("traduz a arte em inglês quando dá para traduzir", () => {
    expect(impressaoEscolhida(item, true).lang).toBe("en");
    expect(modoDoTexto(item, true)).toBe("traduzida");
  });
  it("fica com a oficial quando não há tradução, e quando a cliente escolheu a arte em português", () => {
    expect(modoDoTexto(item, false)).toBe("oficial");
    expect(impressaoEscolhida({ ...item, arte: "pt" }, true).lang).toBe("pt");
  });
  it("impressão em boa resolução continua sendo a oficial", () => {
    expect(impressaoEscolhida({ ...item, pt: print("pt") }, true).lang).toBe("pt");
  });
});
