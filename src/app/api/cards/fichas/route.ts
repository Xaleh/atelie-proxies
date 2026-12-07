import { NextResponse } from "next/server";
import { z } from "zod";
import { LIMITES } from "@/lib/valores";
import { fichasParaLoja } from "@/lib/scryfall";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const body = z.object({
  /** Impressões das cartas do pedido e o idioma em que cada uma foi pedida. */
  cartas: z.array(z.object({ id: uuid, lang: z.enum(["en", "pt"]) })).min(1).max(LIMITES.cartasPorPedido),
});

/** Fichas (tokens) que as cartas do montador criam, uma de cada, para entrarem de brinde. */
export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Lista de cartas inválida." }, { status: 400 });
  const ids = parsed.data.cartas.map((c) => c.id);
  const idiomas = Object.fromEntries(parsed.data.cartas.map((c) => [c.id, c.lang]));
  try {
    return NextResponse.json({ fichas: await fichasParaLoja(ids, idiomas) });
  } catch (err) {
    console.error("[cards/fichas]", err);
    return NextResponse.json({ error: "O Scryfall não respondeu." }, { status: 502 });
  }
}
