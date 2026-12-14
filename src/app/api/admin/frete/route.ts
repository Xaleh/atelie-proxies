import { NextResponse } from "next/server";
import { configDeFreteSchema } from "@/lib/frete";
import { salvarConfigDeFrete } from "@/lib/frete-servidor";
import { estaLogado } from "@/lib/session";

/** Grava como o ateliê embala e despacha (CEP de origem, embalagens, serviços). */
export async function POST(request: Request) {
  if (!(await estaLogado()))
    return NextResponse.json(
      { error: "Entre no painel de novo." },
      { status: 401 },
    );
  const parsed = configDeFreteSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 },
    );
  try {
    await salvarConfigDeFrete(parsed.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin/frete]", err);
    return NextResponse.json(
      { error: "Não consegui gravar no banco." },
      { status: 500 },
    );
  }
}
