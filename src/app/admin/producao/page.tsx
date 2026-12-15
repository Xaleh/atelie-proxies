import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell } from "@/components/AdminShell";
import type { PedidoDoLote } from "@/lib/print/lote";
import { pedidoPorCodigo } from "@/lib/orders";
import { exigirAdmin } from "@/lib/session";
import { Producao } from "./Producao";

export const metadata: Metadata = { title: "Produção", robots: { index: false, follow: false } };

export default async function ProducaoPage({
  searchParams,
}: {
  searchParams: Promise<{ pedidos?: string | string[]; naoPagos?: string }>;
}) {
  await exigirAdmin();
  const sp = await searchParams;
  const bruto = Array.isArray(sp.pedidos) ? sp.pedidos : (sp.pedidos ?? "").split(",");
  const codigos = [...new Set(bruto.map((c) => c.trim().toUpperCase()).filter(Boolean))].slice(0, 30);

  const pedidos: PedidoDoLote[] = [];
  const naoEncontrados: string[] = [];
  // a produção só começa com o pagamento confirmado (a menos que o ateliê decida abrir assim mesmo)
  const incluirNaoPagos = sp.naoPagos === "1";
  const naoPagos: string[] = [];
  for (const code of codigos) {
    const p = await pedidoPorCodigo(code);
    if (!p) {
      naoEncontrados.push(code);
      continue;
    }
    if (p.order.status === "recebido" && !incluirNaoPagos) {
      naoPagos.push(code);
      continue;
    }
    pedidos.push({
      code: p.order.code,
      itens: p.items.map((i) => ({
        printId: i.printId,
        oracleId: i.oracleId,
        traduzida: i.translated,
        nome: i.name,
        nomeImpresso: i.printedName,
        lang: i.lang,
        image: i.image,
        quantidade: i.quantity,
        ficha: i.kind === "ficha",
      })),
    });
  }

  return (
    <AdminShell>
      <Link href="/admin" className="self-start py-2 font-semibold underline hover:text-gold-soft">
        Voltar aos pedidos
      </Link>
      <h1 className="display text-[40px]">Produção</h1>
      {naoEncontrados.length > 0 && (
        <p role="alert" className="panel border-gold p-4">
          Não encontrei {naoEncontrados.length === 1 ? "o pedido" : "os pedidos"} {naoEncontrados.join(", ")}.
        </p>
      )}
      {naoPagos.length > 0 && (
        <p
          role="alert"
          className="panel flex flex-wrap items-center gap-3 border-gold p-4"
        >
          <span className="flex-1">
            {naoPagos.length === 1 ? "O pedido" : "Os pedidos"}{" "}
            {naoPagos.join(", ")} {naoPagos.length === 1 ? "ficou" : "ficaram"}{" "}
            de fora: o pagamento ainda não foi confirmado.
          </span>
          <Link
            href={`/admin/producao?${new URLSearchParams([...codigos.map((c) => ["pedidos", c] as [string, string]), ["naoPagos", "1"]])}`}
            className="py-2 font-semibold underline hover:text-gold-soft"
          >
            Abrir mesmo assim
          </Link>
        </p>
      )}
      <Producao pedidos={pedidos} />
    </AdminShell>
  );
}
