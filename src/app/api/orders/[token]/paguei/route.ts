import { NextResponse } from "next/server";
import { avisarPixInformado } from "@/lib/notify";
import { avisarPagamento } from "@/lib/orders";

/** "Já fiz o Pix": registra o aviso da cliente e avisa o ateliê (uma vez só). */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const r = await avisarPagamento(token);
  if (!r)
    return NextResponse.json(
      { error: "Este pedido não está aguardando pagamento." },
      { status: 409 },
    );
  if (r.novo) await avisarPixInformado(r.pedido.code, r.pedido.totalCents);
  return NextResponse.json({ ok: true });
}
