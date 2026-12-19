"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { brl } from "@/lib/format";
import { UFS } from "@/lib/cpf";
import {
  configDeFreteSchema,
  faltasNoRemetente,
  type ConfigDeFrete,
  type Embalagem,
  type OpcaoDeFrete,
  type Pacote,
  type Remetente,
} from "@/lib/frete";

type Texto<T> = { [K in keyof T]: string };
const numero = (t: string) => Number(t.replace(",", "."));

function ler(
  cep: string,
  linhas: Texto<Embalagem>[],
  porCarta: string,
  porAcessorio: string,
  dias: string,
  servicos: number[],
  remetente: Remetente,
) {
  const config = {
    cepOrigem: cep.replace(/\D/g, ""),
    embalagens: linhas.map((l) => ({
      nome: l.nome,
      ateCartas: numero(l.ateCartas),
      alturaCm: numero(l.alturaCm),
      larguraCm: numero(l.larguraCm),
      comprimentoCm: numero(l.comprimentoCm),
      pesoGramas: numero(l.pesoGramas),
    })),
    pesoPorCartaGramas: numero(porCarta),
    pesoPorAcessorioGramas: numero(porAcessorio),
    diasDeProducao: numero(dias),
    servicos,
    remetente,
  };
  const lido = configDeFreteSchema.safeParse(config);
  return lido.success
    ? { config: lido.data }
    : { erro: lido.error.issues[0]?.message ?? "Confira os campos." };
}

const paraTexto = (e: Embalagem): Texto<Embalagem> => ({
  nome: e.nome,
  ateCartas: String(e.ateCartas),
  alturaCm: String(e.alturaCm),
  larguraCm: String(e.larguraCm),
  comprimentoCm: String(e.comprimentoCm),
  pesoGramas: String(e.pesoGramas),
});

const COLUNAS: Array<[keyof Embalagem, string]> = [
  ["nome", "Categoria"],
  ["ateCartas", "Até quantas cartas"],
  ["alturaCm", "Altura (cm)"],
  ["larguraCm", "Largura (cm)"],
  ["comprimentoCm", "Comprimento (cm)"],
  ["pesoGramas", "Peso da embalagem (g)"],
];

export function FormularioDeFrete({
  iniciais,
  salvoEm,
  podeSalvar,
  ligado,
}: {
  iniciais: ConfigDeFrete;
  salvoEm: string | null;
  podeSalvar: boolean;
  ligado: boolean;
}) {
  const router = useRouter();
  const [cep, setCep] = useState(iniciais.cepOrigem);
  const [linhas, setLinhas] = useState(() =>
    iniciais.embalagens.map(paraTexto),
  );
  const [porCarta, setPorCarta] = useState(String(iniciais.pesoPorCartaGramas));
  const [porAcessorio, setPorAcessorio] = useState(
    String(iniciais.pesoPorAcessorioGramas),
  );
  const [dias, setDias] = useState(String(iniciais.diasDeProducao));
  const [servicos, setServicos] = useState<number[]>(iniciais.servicos);
  const [remetente, setRemetente] = useState<Remetente>(iniciais.remetente);
  const mudarRemetente = (campo: keyof Remetente, v: string) => {
    setRemetente((r) => ({ ...r, [campo]: v }));
    setStatus(null);
  };
  const faltas = faltasNoRemetente(remetente);
  const [status, setStatus] = useState<{ ok: boolean; texto: string } | null>(
    null,
  );
  const [gravando, setGravando] = useState(false);
  const [teste, setTeste] = useState({ cep: "", cartas: "60" });
  const [resultado, setResultado] = useState<{
    pacote?: Pacote;
    opcoes?: OpcaoDeFrete[];
    erro?: string;
  } | null>(null);
  const [testando, setTestando] = useState(false);

  const lido = ler(cep, linhas, porCarta, porAcessorio, dias, servicos, remetente);
  const config = lido.config ?? null;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!config)
      return setStatus({
        ok: false,
        texto: lido.erro ?? "Confira os campos.",
      });
    setGravando(true);
    setStatus(null);
    try {
      const res = await fetch("/api/admin/frete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const r = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(r.error ?? "Não consegui gravar.");
      setStatus({
        ok: true,
        texto: "Frete salvo. Já vale para as próximas cotações.",
      });
      router.refresh();
    } catch (err) {
      setStatus({ ok: false, texto: (err as Error).message });
    } finally {
      setGravando(false);
    }
  }

  async function testar() {
    if (!config)
      return setResultado({
        erro: lido.erro ?? "Confira os campos.",
      });
    setTestando(true);
    setResultado(null);
    try {
      const res = await fetch("/api/admin/frete/teste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cep: teste.cep,
          cartas: Number(teste.cartas) || 1,
          config,
        }),
      });
      const r = (await res.json().catch(() => ({}))) as {
        pacote?: Pacote;
        opcoes?: OpcaoDeFrete[];
        error?: string;
      };
      setResultado(res.ok ? r : { erro: r.error ?? "Não consegui cotar." });
    } finally {
      setTestando(false);
    }
  }

  const mudarLinha = (i: number, campo: keyof Embalagem, v: string) => {
    setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, [campo]: v } : l)));
    setStatus(null);
  };

  return (
    <form onSubmit={salvar} className="flex max-w-4xl flex-col gap-6">
      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
          De onde sai
        </h2>
        <div className="flex flex-wrap gap-4">
          <div className="flex-[1_1_160px]">
            <label htmlFor="cep-origem" className="label">
              CEP de origem
            </label>
            <input
              id="cep-origem"
              className="field"
              inputMode="numeric"
              placeholder="00000-000"
              value={cep}
              onChange={(e) => setCep(e.target.value)}
            />
          </div>
          <div className="flex-[1_1_160px]">
            <label htmlFor="dias" className="label">
              Dias de produção
            </label>
            <input
              id="dias"
              className="field"
              inputMode="numeric"
              value={dias}
              onChange={(e) => setDias(e.target.value)}
            />
            <p className="mt-1 text-[13px] text-muted">
              Somados ao prazo da transportadora no que a cliente vê.
            </p>
          </div>
        </div>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
          Embalagens
        </h2>
        <p className="text-sm text-muted">
          Medidas do pacote já fechado. O site usa a primeira embalagem em que
          cabem as cartas do pedido (contando as fichas).
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                {COLUNAS.map(([, rotulo]) => (
                  <th
                    key={rotulo}
                    className="pb-2 text-left font-semibold text-muted"
                  >
                    {rotulo}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={i}>
                  {COLUNAS.map(([campo, rotulo]) => (
                    <td key={campo} className="pr-2 pb-2">
                      <input
                        aria-label={`${rotulo}, embalagem ${i + 1}`}
                        className="field"
                        inputMode={campo === "nome" ? "text" : "decimal"}
                        value={l[campo]}
                        onChange={(e) => mudarLinha(i, campo, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="pb-2">
                    <button
                      type="button"
                      className="min-h-11 px-2 underline disabled:opacity-40"
                      disabled={linhas.length === 1}
                      onClick={() =>
                        setLinhas((ls) => ls.filter((_, k) => k !== i))
                      }
                    >
                      Tirar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {linhas.length < 6 && (
          <button
            type="button"
            className="btn btn-ghost self-start px-4 text-sm"
            onClick={() => setLinhas((ls) => [...ls, { ...ls[ls.length - 1] }])}
          >
            Mais uma embalagem
          </button>
        )}
        <div className="flex flex-wrap gap-4">
          <div className="flex-[1_1_160px]">
            <label htmlFor="por-carta" className="label">
              Peso de cada carta (g)
            </label>
            <input
              id="por-carta"
              className="field"
              inputMode="decimal"
              value={porCarta}
              onChange={(e) => setPorCarta(e.target.value)}
            />
          </div>
          <div className="flex-[1_1_160px]">
            <label htmlFor="por-acessorio" className="label">
              Peso de cada acessório (g)
            </label>
            <input
              id="por-acessorio"
              className="field"
              inputMode="numeric"
              value={porAcessorio}
              onChange={(e) => setPorAcessorio(e.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
          Testar e escolher os serviços
        </h2>
        <p className="text-sm text-muted">
          Cote um pedido de exemplo com os dados acima (mesmo sem salvar).
          Marque os serviços que a cliente pode escolher; sem nenhum marcado,
          aparecem todos os que cotarem.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-[1_1_160px]">
            <label htmlFor="teste-cep" className="label">
              CEP de destino
            </label>
            <input
              id="teste-cep"
              className="field"
              inputMode="numeric"
              value={teste.cep}
              onChange={(e) => setTeste((t) => ({ ...t, cep: e.target.value }))}
            />
          </div>
          <div className="flex-[1_1_120px]">
            <label htmlFor="teste-cartas" className="label">
              Cartas
            </label>
            <input
              id="teste-cartas"
              className="field"
              inputMode="numeric"
              value={teste.cartas}
              onChange={(e) =>
                setTeste((t) => ({ ...t, cartas: e.target.value }))
              }
            />
          </div>
          <button
            type="button"
            className="btn btn-ghost px-5"
            disabled={testando || !ligado}
            onClick={testar}
          >
            {testando ? "Cotando…" : "Cotar"}
          </button>
        </div>
        {!ligado && (
          <p className="text-sm text-muted">
            O teste funciona depois que o token do Melhor Envio for cadastrado
            no Netlify.
          </p>
        )}
        {resultado?.erro && (
          <p className="text-sm font-semibold text-gold-soft">
            {resultado.erro}
          </p>
        )}
        {resultado?.pacote && (
          <p className="text-sm text-muted">
            Pacote: {resultado.pacote.length} × {resultado.pacote.width} ×{" "}
            {resultado.pacote.height} cm,{" "}
            {String(resultado.pacote.weight).replace(".", ",")} kg
          </p>
        )}
        {resultado?.opcoes && (
          <ul className="flex flex-col gap-2">
            {resultado.opcoes.map((o) => (
              <li key={o.id}>
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={servicos.includes(o.id)}
                    onChange={(e) =>
                      setServicos((s) =>
                        e.target.checked
                          ? [...s, o.id]
                          : s.filter((x) => x !== o.id),
                      )
                    }
                  />
                  <span className="flex-1">
                    {o.nome}
                    {o.prazoDias
                      ? ` · até ${o.prazoDias} dias úteis (com a produção)`
                      : ""}
                  </span>
                  <span className="font-bold">{brl(o.centavos)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {servicos.length > 0 && (
          <p className="text-sm text-muted">
            {servicos.length} serviço(s) marcado(s). Salve para valer.
          </p>
        )}
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Remetente da etiqueta</h2>
        <p className="text-sm text-muted">
          Vai como remetente quando você manda um pedido para o carrinho do Melhor Envio. O CEP é o de origem, lá em cima.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              ["nome", "Nome ou razão social", "name"],
              ["documento", "CPF ou CNPJ", "off"],
              ["telefone", "Telefone com DDD", "tel"],
              ["email", "E-mail", "email"],
              ["rua", "Rua", "address-line1"],
              ["numero", "Número", "off"],
              ["complemento", "Complemento", "address-line2"],
              ["bairro", "Bairro", "off"],
              ["cidade", "Cidade", "address-level2"],
            ] as Array<[keyof Remetente, string, string]>
          ).map(([campo, rotulo, auto]) => (
            <div key={campo}>
              <label htmlFor={`rem-${campo}`} className="label">
                {rotulo}
              </label>
              <input
                id={`rem-${campo}`}
                className="field"
                autoComplete={auto}
                value={remetente[campo]}
                onChange={(e) => mudarRemetente(campo, e.target.value)}
              />
            </div>
          ))}
          <div>
            <label htmlFor="rem-uf" className="label">
              Estado
            </label>
            <select id="rem-uf" className="field" value={remetente.uf} onChange={(e) => mudarRemetente("uf", e.target.value)}>
              <option value="">Escolha</option>
              {UFS.map((uf) => (
                <option key={uf}>{uf}</option>
              ))}
            </select>
          </div>
        </div>
        <p className={`text-sm ${faltas.length ? "text-gold-soft" : "text-muted"}`}>
          {faltas.length ? `Para mandar pedidos ao Melhor Envio, falta: ${faltas.join(", ")}.` : "Remetente completo."}
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          className="btn min-h-12 bg-cream px-6 text-ink"
          disabled={!podeSalvar || gravando}
        >
          {gravando ? "Salvando…" : "Salvar frete"}
        </button>
        {salvoEm && (
          <span className="text-sm text-muted">Salvo em {salvoEm}</span>
        )}
        <span
          role="status"
          className={`text-sm font-semibold ${status?.ok ? "text-cream" : "text-gold-soft"}`}
        >
          {status?.texto}
        </span>
      </div>
    </form>
  );
}
