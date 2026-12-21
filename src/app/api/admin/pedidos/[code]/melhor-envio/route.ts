import { NextResponse } from "next/server";
import { EnvioRecusado, mandarParaOCarrinho } from "@/lib/melhor-envio-carrinho";
import { pedidoPorCodigo } from "@/lib/orders";
import { estaLogado } from "@/lib/session";

/** Põe o pedido no carrinho do Melhor Envio (sem pagar). `{ deNovo: true }` manda outra vez. */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  if (!(await estaLogado())) return NextResponse.json({ error: "Entre no painel de novo." }, { status: 401 });
  const { code } = await params;
  const pedido = await pedidoPorCodigo(code);
  if (!pedido) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const corpo = (await request.json().catch(() => ({}))) as { deNovo?: boolean };
  try {
    const id = await mandarParaOCarrinho(pedido, corpo.deNovo === true);
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    if (err instanceof EnvioRecusado) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error("[admin/melhor-envio]", err);
    return NextResponse.json({ error: "Não consegui falar com o Melhor Envio." }, { status: 500 });
  }
}
