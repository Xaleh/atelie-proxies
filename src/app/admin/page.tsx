import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell } from "@/components/AdminShell";
import { StatusPill } from "@/components/StatusPill";
import type { Order } from "@/lib/db/schema";
import { brl, dataHora } from "@/lib/format";
import { listarPedidos, type Filtro } from "@/lib/orders";
import { exigirAdmin } from "@/lib/session";
import { ExcluirPedido } from "@/components/ExcluirPedido";
import { atualizarStatus } from "./actions";

export const metadata: Metadata = {
  title: "Pedidos",
  robots: { index: false, follow: false },
};

const FILTROS: Array<[Filtro, string]> = [
  ["abertos", "Abertos"],
  ["enviados", "Enviados"],
  ["todos", "Todos"],
];

const PAGAMENTO = { pix: "Pix direto", mercadopago: "Mercado Pago" } as const;

type Linha = { order: Order; emPortugues: number };

/** "há 3 dias", "hoje" — quanto tempo o pedido está esperando o pagamento. */
function espera(desde: string): string {
  const dias = Math.floor(
    (Date.now() - new Date(desde + "Z").getTime()) / 86_400_000,
  );
  return dias <= 0 ? "hoje" : dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

function Tabela({
  linhas,
  colunas,
  celulas,
}: {
  linhas: Linha[];
  colunas: string[];
  celulas: (l: Linha, i: number) => React.ReactNode[];
}) {
  return (
    <div className="panel overflow-x-auto rounded-[14px]">
      <table className="w-full min-w-[800px] border-collapse text-left">
        <thead>
          <tr className="text-xs uppercase tracking-wider text-muted">
            {colunas.map((h, i) => (
              <th key={i} scope="col" className="px-4 py-3.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={l.order.id} className="border-t border-line">
              {celulas(l, i).map((c, k) => (
                <td key={k} className="px-4 py-3">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const cliente = ({ order }: Linha) => (
  <>
    {order.customerName}
    <span className="block font-mono text-xs text-muted">{order.code}</span>
  </>
);
const cartas = ({ order }: Linha) => (
  <>
    {order.quantity}
    {order.accessoriesCents > 0 && (
      <span className="ml-2 rounded-full border border-gold px-2 py-0.5 text-xs font-semibold text-gold">
        + acessórios
      </span>
    )}
  </>
);
const abrir = ({ order }: Linha) => (
  <Link
    href={`/admin/pedidos/${order.code}`}
    className="inline-block py-2.5 font-semibold underline hover:text-gold-soft"
  >
    Abrir
  </Link>
);

function ConfirmarPagamento({ code }: { code: string }) {
  return (
    <form action={atualizarStatus}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="status" value="pago" />
      <button type="submit" className="btn btn-gold min-h-11 px-4 text-sm">
        Confirmar pagamento
      </button>
    </form>
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; excluido?: string }>;
}) {
  await exigirAdmin();
  const sp = await searchParams;
  const filtro: Filtro =
    sp.filtro === "enviados" || sp.filtro === "todos" ? sp.filtro : "abertos";
  const pedidos = (await listarPedidos(filtro)) as Linha[];

  // Abertos: a fila de produção é só de pedidos pagos, na ordem em que foram pagos.
  const porData =
    (campo: "paidAt" | "paymentNotifiedAt" | "createdAt") =>
    (a: Linha, b: Linha) =>
      String(a.order[campo] ?? "9").localeCompare(
        String(b.order[campo] ?? "9"),
      ) || a.order.id - b.order.id;
  const fila = pedidos
    .filter((l) => l.order.status === "pago" || l.order.status === "producao")
    .sort(porData("paidAt"));
  const avisados = pedidos
    .filter((l) => l.order.status === "recebido" && l.order.paymentNotifiedAt)
    .sort(porData("paymentNotifiedAt"));
  const aguardando = pedidos
    .filter((l) => l.order.status === "recebido" && !l.order.paymentNotifiedAt)
    .sort(porData("createdAt"));

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3.5">
        <h1 className="display text-[40px]">Pedidos</h1>
        <nav aria-label="Filtrar por status" className="flex flex-wrap gap-2">
          {FILTROS.map(([valor, rotulo]) => (
            <Link
              key={valor}
              href={valor === "abertos" ? "/admin" : `/admin?filtro=${valor}`}
              aria-current={filtro === valor ? "page" : undefined}
              className={`btn px-4 text-sm ${filtro === valor ? "bg-cream text-ink" : "btn-ghost"}`}
            >
              {rotulo}
            </Link>
          ))}
        </nav>
      </div>

      {sp.excluido && /^PX-[0-9A-Z]{4}$/.test(sp.excluido) && (
        <p role="status" className="panel p-4">
          Pedido {sp.excluido} excluído.
        </p>
      )}
      {pedidos.length === 0 && (
        <p className="panel p-8 text-center text-muted">
          Nenhum pedido neste filtro.
        </p>
      )}

      {filtro === "abertos" ? (
        <>
          <section aria-labelledby="fila" className="flex flex-col gap-3">
            <h2
              id="fila"
              className="font-display text-2xl font-bold uppercase tracking-wide"
            >
              Fila de produção <span className="text-gold">· pagos</span>
            </h2>
            <p className="text-sm text-muted">
              Na ordem em que foram pagos: quem pagou primeiro é produzido
              primeiro.
            </p>
            {fila.length === 0 ? (
              <p className="panel p-5 text-muted">
                Nenhum pedido pago esperando produção.
              </p>
            ) : (
              <form
                action="/admin/producao"
                method="get"
                className="flex flex-col gap-4"
              >
                <Tabela
                  linhas={fila}
                  colunas={[
                    "Lote",
                    "Fila",
                    "Cliente",
                    "Cartas",
                    "Em PT",
                    "Total",
                    "Status",
                    "Pago em",
                    "",
                  ]}
                  celulas={(l, i) => [
                    <label
                      key="c"
                      className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center"
                    >
                      <input
                        type="checkbox"
                        name="pedidos"
                        value={l.order.code}
                        aria-label={`Incluir ${l.order.code} no lote de produção`}
                        className="h-5 w-5"
                      />
                    </label>,
                    <span key="n" className="font-display text-xl font-bold">
                      {i + 1}º
                    </span>,
                    cliente(l),
                    cartas(l),
                    l.emPortugues,
                    brl(l.order.totalCents),
                    <>
                      <StatusPill status={l.order.status} />
                      {l.order.paymentMethod && (
                        <span className="ml-2 text-xs text-muted">
                          {PAGAMENTO[l.order.paymentMethod]}
                        </span>
                      )}
                    </>,
                    <span key="d" className="text-muted">
                      {l.order.paidAt ? dataHora(l.order.paidAt + "Z") : "—"}
                    </span>,
                    abrir(l),
                  ]}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" className="btn btn-gold">
                    Abrir marcados na produção
                  </button>
                  <span className="text-muted">
                    Marque um ou mais pedidos para imprimir juntos, na mesma
                    folha.
                  </span>
                </div>
              </form>
            )}
          </section>

          {avisados.length > 0 && (
            <section aria-labelledby="avisados" className="flex flex-col gap-3">
              <h2
                id="avisados"
                className="font-display text-2xl font-bold uppercase tracking-wide"
              >
                Pagamento avisado{" "}
                <span className="text-gold">· confira o Pix</span>
              </h2>
              <p className="text-sm text-muted">
                A cliente avisou pelo site que fez o Pix. Confira no banco e
                confirme: o pedido entra na fila de produção.
              </p>
              <Tabela
                linhas={avisados}
                colunas={["Cliente", "Cartas", "Total", "Avisou em", "", ""]}
                celulas={(l) => [
                  cliente(l),
                  cartas(l),
                  <strong key="t">{brl(l.order.totalCents)}</strong>,
                  <span key="d" className="text-muted">
                    {dataHora(l.order.paymentNotifiedAt! + "Z")}
                  </span>,
                  <ConfirmarPagamento key="b" code={l.order.code} />,
                  abrir(l),
                ]}
              />
            </section>
          )}

          {aguardando.length > 0 && (
            <section
              aria-labelledby="aguardando"
              className="flex flex-col gap-3"
            >
              <h2
                id="aguardando"
                className="font-display text-2xl font-bold uppercase tracking-wide"
              >
                Aguardando pagamento
              </h2>
              <p className="text-sm text-muted">
                Ainda não entram na produção. Se o Pix cair sem aviso, confirme
                por aqui.
              </p>
              <Tabela
                linhas={aguardando}
                colunas={[
                  "Cliente",
                  "Cartas",
                  "Total",
                  "Feito em",
                  "Esperando",
                  "",
                  "",
                  "",
                ]}
                celulas={(l) => [
                  cliente(l),
                  cartas(l),
                  brl(l.order.totalCents),
                  <span key="d" className="text-muted">
                    {dataHora(l.order.createdAt + "Z")}
                  </span>,
                  espera(l.order.createdAt),
                  <ConfirmarPagamento key="b" code={l.order.code} />,
                  abrir(l),
                  <ExcluirPedido key="x" code={l.order.code} compacto />,
                ]}
              />
            </section>
          )}
        </>
      ) : (
        pedidos.length > 0 && (
          <Tabela
            linhas={pedidos}
            colunas={[
              "Cliente",
              "Cartas",
              "Em PT",
              "Total",
              "Status",
              "Recebido em",
              "",
            ]}
            celulas={(l) => [
              cliente(l),
              cartas(l),
              l.emPortugues,
              brl(l.order.totalCents),
              <>
                <StatusPill status={l.order.status} />
                {l.order.paymentMethod && (
                  <span className="ml-2 text-xs text-muted">
                    {PAGAMENTO[l.order.paymentMethod]}
                  </span>
                )}
              </>,
              <span key="d" className="text-muted">
                {dataHora(l.order.createdAt + "Z")}
              </span>,
              abrir(l),
            ]}
          />
        )
      )}
    </AdminShell>
  );
}
