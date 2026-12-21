"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import { LinhasDeAcessorios } from "@/components/ContaDoPedido";
import { linhasDe, type Linha } from "@/lib/acessorios";
import { UFS } from "@/lib/cpf";
import { ENDERECO_INICIAL, comecarBusca, digitar, receberDoCep, type Endereco } from "@/lib/endereco";
import { cepLimpo, type OpcaoDeFrete } from "@/lib/frete";
import { calcularPedido, type Entrega, type Tabela } from "@/lib/pricing";
import { useSituacoes } from "@/lib/traducao/carrinho";
import { juntarIguais } from "@/lib/itens-do-pedido";

type Erros = Partial<Record<"nome" | "email" | "telefone" | "cep" | "endereco" | "cpf" | "rua" | "numero" | "bairro" | "cidade" | "uf" | "itens" | "pedido", string>>;

function Erro({ id, texto }: { id: string; texto?: string }) {
  if (!texto) return null;
  return (
    <p id={id} className="mt-1.5 text-[13px] font-semibold text-gold-soft">
      {texto}
    </p>
  );
}

export function Fechamento({ tabela: tabelaInicial }: { tabela: Tabela }) {
  const router = useRouter();
  const { itens, pronto, quantidade, acessorios, fichas, limpar } = useCart();
  const { situacao, emPortugues } = useSituacoes(itens);
  const verificando = itens.some((i) => i.lang === "pt" && situacao(i).carregando);
  const [entrega, setEntrega] = useState<Entrega>("envio");
  const [enviando, setEnviando] = useState(false);
  const [erros, setErros] = useState<Erros>({});
  const [falha, setFalha] = useState<string | null>(null);
  // Se o ateliê mudar os valores com esta página aberta, o site devolve os novos ao confirmar.
  const [tabela, setTabela] = useState(tabelaInicial);
  const linhas = linhasDe(acessorios, tabela.produtos);
  const frete = useFrete(
    entrega,
    quantidade,
    fichas.reduce((n, f) => n + f.qty, 0),
    linhas,
  );
  const totais = calcularPedido(
    tabela,
    quantidade,
    entrega,
    linhas,
    frete.escolhida?.centavos,
  );
  // com o Melhor Envio ligado, só dá para confirmar depois de escolher o frete
  const faltaFrete = entrega === "envio" && frete.ligado && !frete.escolhida;

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setEnviando(true);
    setErros({});
    setFalha(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: form.get("nome"),
          email: form.get("email") ?? "",
          telefone: form.get("telefone") ?? "",
          entrega,
          cep: form.get("cep") ?? "",
          cpf: form.get("cpf") ?? "",
          rua: form.get("rua") ?? "",
          numero: form.get("numero") ?? "",
          complemento: form.get("complemento") ?? "",
          bairro: form.get("bairro") ?? "",
          cidade: form.get("cidade") ?? "",
          uf: form.get("uf") ?? "",
          observacoes: form.get("observacoes") ?? "",
          site: form.get("site") ?? "",
          totalEsperado: totais.total,
          freteId: entrega === "envio" ? frete.escolhida?.id : undefined,
          acessorios: linhas.map((l) => ({ id: l.produto.id, qty: l.qty })),
          // cópias separadas no montador com a mesma arte voltam a ser uma linha só
          itens: juntarIguais(itens.map((item) => {
            const { print: p, modo, tr } = situacao(item);
            const traduzida = modo === "traduzida";
            return {
              printId: p.id,
              oracleId: item.oracleId,
              name: item.name,
              printedName: traduzida ? (tr?.nome ?? null) : p.printedName,
              set: p.set,
              collectorNumber: p.collectorNumber,
              lang: modo === "oficial" || traduzida ? "pt" : "en",
              traduzida,
              image: p.image,
              qty: item.qty,
              tipo: "carta" as "carta" | "ficha",
            };
          })).concat(
            // fichas de brinde: vão no pedido, mas o site não cobra por elas
            fichas.map((f) => ({
              printId: f.print.id,
              oracleId: f.oracleId,
              name: f.print.name,
              printedName: f.print.printedName,
              set: f.print.set,
              collectorNumber: f.print.collectorNumber,
              lang: f.print.lang === "pt" ? "pt" : "en",
              traduzida: false,
              image: f.print.image,
              qty: f.qty,
              tipo: "ficha" as "carta" | "ficha",
            })),
          ),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string; erros?: Erros; tabela?: Tabela };
      if (!res.ok || !data.token) {
        if (data.tabela) setTabela(data.tabela);
        setErros(data.erros ?? {});
        setFalha(data.error ?? "Não foi possível registrar o pedido. Tente de novo.");
        return;
      }
      limpar();
      router.push(`/pedido/${data.token}`);
    } catch {
      setFalha("Sem conexão com o site. Confira sua internet e tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  if (pronto && itens.length === 0) {
    return (
      <div className="panel flex flex-col items-start gap-4 p-8">
        <p className="text-muted">Seu pedido está vazio.</p>
        <Link href="/montar" className="btn btn-gold">
          Montar pedido
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-wrap items-start gap-7">
      <section className="panel flex min-w-0 flex-[999_1_480px] flex-col gap-5 p-7">
        <h2 className="font-display text-[28px] font-bold uppercase tracking-wide">Seus dados</h2>
        <div className="flex flex-wrap gap-4">
          <div className="min-w-0 flex-[1_1_240px]">
            <label htmlFor="nome" className="label">
              Nome
            </label>
            <input id="nome" name="nome" required autoComplete="name" className="field" aria-describedby="erro-nome" aria-invalid={Boolean(erros.nome)} />
            <Erro id="erro-nome" texto={erros.nome} />
          </div>
          <div className="min-w-0 flex-[1_1_240px]">
            <label htmlFor="email" className="label">
              E-mail
            </label>
            <input id="email" name="email" type="email" autoComplete="email" className="field" aria-describedby="erro-email" aria-invalid={Boolean(erros.email)} />
            <Erro id="erro-email" texto={erros.email} />
          </div>
          <div className="min-w-0 flex-[1_1_180px]">
            <label htmlFor="telefone" className="label">
              Telefone com DDD
            </label>
            <input id="telefone" name="telefone" type="tel" autoComplete="tel-national" placeholder="(00) 00000-0000" className="field" aria-describedby="erro-telefone" aria-invalid={Boolean(erros.telefone)} />
            <Erro id="erro-telefone" texto={erros.telefone} />
          </div>
          {entrega === "retirada" && <p className="w-full text-[13px] text-muted">Na retirada, basta o e-mail ou o telefone.</p>}
        </div>

        <fieldset>
          <legend className="label">Entrega</legend>
          <div className="flex flex-wrap gap-2.5">
            {(
              [
                ["envio", "Envio pelos Correios"],
                ["retirada", "Retirada no ateliê"],
              ] as const
            ).map(([valor, rotulo]) => (
              <label key={valor} className={`flex min-h-[46px] flex-[1_1_200px] cursor-pointer items-center gap-2.5 rounded-[10px] border-[1.5px] px-3.5 ${entrega === valor ? "border-gold" : "border-edge"}`}>
                <input type="radio" name="entrega" checked={entrega === valor} onChange={() => setEntrega(valor)} />
                {rotulo}
              </label>
            ))}
          </div>
        </fieldset>

        {entrega === "envio" && (
          <div className="flex flex-wrap gap-4">
            <div className="min-w-0 flex-[1_1_140px]">
              <label htmlFor="cep" className="label">
                CEP
              </label>
              <input id="cep" name="cep" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" className="field" aria-describedby="erro-cep" aria-invalid={Boolean(erros.cep)} value={frete.cep} onChange={(e) => frete.setCep(e.target.value)} />
              <Erro id="erro-cep" texto={erros.cep} />
            </div>
            <EnderecoSeparado cep={frete.cep} erros={erros} />
            <OpcoesDeFrete frete={frete} />
          </div>
        )}

        <div>
          <label htmlFor="observacoes" className="label">
            Observações para o ateliê (opcional)
          </label>
          <textarea id="observacoes" name="observacoes" rows={3} className="field py-3" />
        </div>

        {/* Campo-isca contra robôs: fica fora da tela e fora da navegação por teclado. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Não preencha este campo
            <input name="site" tabIndex={-1} autoComplete="off" />
          </label>
        </div>

        <p className="text-[13px] text-muted">Seus dados são usados só para produzir e entregar este pedido.</p>
      </section>

      <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4 rounded-2xl bg-cream p-7 text-ink">
        <h2 className="display text-3xl">Resumo</h2>
        <dl className="flex flex-col gap-2.5">
          <div className="flex justify-between gap-3">
            <dt>
              {quantidade} {quantidade === 1 ? "carta" : "cartas"} × {brl(totais.unitario)}
            </dt>
            <dd className="font-bold">{brl(totais.subtotal)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Em português</dt>
            <dd className="font-bold">{emPortugues}</dd>
          </div>
          {fichas.length > 0 && (
            <div className="flex justify-between gap-3">
              <dt>{fichas.reduce((n, f) => n + f.qty, 0)} fichas de brinde</dt>
              <dd className="font-bold">Grátis</dd>
            </div>
          )}
          <LinhasDeAcessorios linhas={linhas} totais={totais} />
          <div className="flex justify-between gap-3">
            <dt>Frete{entrega === "envio" && frete.escolhida ? ` · ${frete.escolhida.nome}` : ""}</dt>
            <dd className="font-bold">{faltaFrete ? "escolha ao lado" : totais.frete ? brl(totais.frete) : "sem frete"}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-paper-line pt-3 text-xl font-bold">
            <dt>Total</dt>
            <dd>{brl(totais.total)}</dd>
          </div>
        </dl>
        <button type="submit" className="btn btn-dark min-h-14 text-[17px]" disabled={enviando || !pronto || verificando || faltaFrete}>
          {enviando ? "Registrando…" : "Confirmar pedido"}
        </button>
        <div role="alert" className="min-h-5 text-sm font-semibold text-rust">
          {falha}
          {erros.itens && ` ${erros.itens}`}
        </div>
        <p className="text-[13px] text-paper-muted">
          O pagamento vem na próxima tela: Pix direto ou Mercado Pago.
        </p>
        <Link href="/montar" className="py-2 text-sm font-semibold underline">
          Voltar e ajustar o pedido
        </Link>
      </aside>
    </form>
  );
}

type EstadoDoFrete = ReturnType<typeof useFrete>;

/**
 * Cotação do Melhor Envio para o CEP digitado. Sem o Melhor Envio ligado (ou se
 * ele não responder), `ligado` fica falso e vale o frete fixo do ateliê.
 */
function useFrete(
  entrega: Entrega,
  cartas: number,
  fichas: number,
  linhas: Linha[],
) {
  const [cep, setCep] = useState("");
  const [opcoes, setOpcoes] = useState<OpcaoDeFrete[]>([]);
  const [ligado, setLigado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [cotando, setCotando] = useState(false);
  const [escolhidaId, setEscolhidaId] = useState<number | null>(null);
  const limpo = cepLimpo(cep);
  const acessorios = JSON.stringify(
    linhas.map((l) => ({ id: l.produto.id, qty: l.qty })),
  );

  useEffect(() => {
    if (entrega !== "envio" || !limpo || cartas < 1) return;
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      setCotando(true);
      setErro(null);
      try {
        const res = await fetch("/api/frete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cep: limpo,
            cartas,
            fichas,
            acessorios: JSON.parse(acessorios),
          }),
          signal: controle.signal,
        });
        const data = (await res.json()) as {
          ligado?: boolean;
          opcoes?: OpcaoDeFrete[];
          erro?: string;
          error?: string;
        };
        if (!res.ok)
          throw new Error(data.error ?? "Não consegui cotar o frete.");
        const lista = data.ligado ? (data.opcoes ?? []) : [];
        // Melhor Envio fora do ar: vale o frete fixo, como sem o Melhor Envio
        setLigado(Boolean(data.ligado) && lista.length > 0);
        setOpcoes(lista);
        setErro(data.erro ?? null);
        setEscolhidaId((atual) =>
          lista.some((o) => o.id === atual) ? atual : (lista[0]?.id ?? null),
        );
      } catch (e) {
        if (!controle.signal.aborted) {
          setErro((e as Error).message);
          setLigado(false);
          setOpcoes([]);
        }
      } finally {
        if (!controle.signal.aborted) setCotando(false);
      }
    }, 400);
    return () => {
      clearTimeout(espera);
      controle.abort();
    };
  }, [entrega, limpo, cartas, fichas, acessorios]);

  const visiveis = limpo ? opcoes : [];
  return {
    cep,
    setCep,
    cotando: Boolean(limpo) && cotando,
    ligado: Boolean(limpo) && ligado,
    erro: limpo ? erro : null,
    opcoes: visiveis,
    escolhida: visiveis.find((o) => o.id === escolhidaId) ?? null,
    escolher: setEscolhidaId,
  };
}

function OpcoesDeFrete({ frete }: { frete: EstadoDoFrete }) {
  if (!frete.cotando && !frete.opcoes.length && !frete.erro) return null;
  return (
    <fieldset className="w-full" aria-busy={frete.cotando}>
      <legend className="label">Frete</legend>
      {frete.cotando && (
        <p className="text-sm text-muted">Calculando o frete para o seu CEP…</p>
      )}
      {!frete.cotando && frete.erro && !frete.opcoes.length && (
        <p className="text-sm text-muted">
          Não consegui calcular o frete agora ({frete.erro}). Vale o frete
          padrão do ateliê.
        </p>
      )}
      {!frete.cotando && frete.opcoes.length > 0 && (
        <div className="flex flex-col gap-2">
          {frete.opcoes.map((o) => (
            <label
              key={o.id}
              className={`flex min-h-[46px] cursor-pointer items-center gap-3 rounded-[10px] border-[1.5px] px-3.5 py-2 ${frete.escolhida?.id === o.id ? "border-gold" : "border-edge"}`}
            >
              <input
                type="radio"
                name="frete"
                checked={frete.escolhida?.id === o.id}
                onChange={() => frete.escolher(o.id)}
              />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{o.nome}</span>
                {o.prazoDias && (
                  <span className="block text-[13px] text-muted">
                    Chega em até {o.prazoDias} dias úteis, contando a produção
                  </span>
                )}
              </span>
              <span className="font-bold">{brl(o.centavos)}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/**
 * Endereço em campos separados e CPF: o Melhor Envio precisa assim para a
 * etiqueta. Com o CEP completo, rua, bairro, cidade e estado vêm do ViaCEP
 * (a cliente só confere e põe o número). Trocar o CEP tira o que veio do anterior.
 */
function EnderecoSeparado({ cep, erros }: { cep: string; erros: Erros }) {
  const [end, setEnd] = useState(ENDERECO_INICIAL);
  const [buscando, setBuscando] = useState(false);
  const limpo = cepLimpo(cep);
  useEffect(() => {
    if (!limpo) return;
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      setEnd(comecarBusca);
      setBuscando(true);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${limpo}/json/`, { signal: controle.signal });
        const d = (await res.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
        if (d.erro) return;
        const achado = { rua: d.logradouro ?? "", bairro: d.bairro ?? "", cidade: d.localidade ?? "", uf: d.uf ?? "" };
        setEnd((atual) => receberDoCep(atual, achado));
      } catch {
        // sem o ViaCEP, a cliente preenche à mão
      } finally {
        if (!controle.signal.aborted) setBuscando(false);
      }
    }, 300);
    return () => {
      clearTimeout(espera);
      controle.abort();
    };
  }, [limpo]);
  const campo = (nome: keyof Endereco) => ({
    id: nome,
    name: nome,
    value: end.valores[nome],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const valor = e.target.value;
      setEnd((atual) => digitar(atual, nome, valor));
    },
    className: "field",
    "aria-describedby": `erro-${nome}`,
    "aria-invalid": Boolean(erros[nome]),
  });
  return (
    <>
      <div className="min-w-0 flex-[2_1_220px]">
        <label htmlFor="rua" className="label">
          Rua {buscando && <span className="font-normal text-muted">· buscando pelo CEP…</span>}
        </label>
        <input {...campo("rua")} autoComplete="address-line1" />
        <Erro id="erro-rua" texto={erros.rua} />
      </div>
      <div className="min-w-0 flex-[1_1_100px]">
        <label htmlFor="numero" className="label">
          Número
        </label>
        <input id="numero" name="numero" className="field" inputMode="numeric" aria-describedby="erro-numero" aria-invalid={Boolean(erros.numero)} />
        <Erro id="erro-numero" texto={erros.numero} />
      </div>
      <div className="min-w-0 flex-[1_1_160px]">
        <label htmlFor="complemento" className="label">
          Complemento <span className="font-normal text-muted">(opcional)</span>
        </label>
        <input id="complemento" name="complemento" className="field" autoComplete="address-line2" />
      </div>
      <div className="min-w-0 flex-[1_1_160px]">
        <label htmlFor="bairro" className="label">
          Bairro
        </label>
        <input {...campo("bairro")} />
        <Erro id="erro-bairro" texto={erros.bairro} />
      </div>
      <div className="min-w-0 flex-[2_1_180px]">
        <label htmlFor="cidade" className="label">
          Cidade
        </label>
        <input {...campo("cidade")} autoComplete="address-level2" />
        <Erro id="erro-cidade" texto={erros.cidade} />
      </div>
      <div className="min-w-0 flex-[1_1_100px]">
        <label htmlFor="uf" className="label">
          Estado
        </label>
        <select {...campo("uf")} autoComplete="address-level1">
          <option value="">UF</option>
          {UFS.map((uf) => (
            <option key={uf}>{uf}</option>
          ))}
        </select>
        <Erro id="erro-uf" texto={erros.uf} />
      </div>
      <div className="min-w-0 flex-[1_1_180px]">
        <label htmlFor="cpf" className="label">
          CPF <span className="font-normal text-muted">(vai na etiqueta do envio)</span>
        </label>
        <input id="cpf" name="cpf" className="field" inputMode="numeric" placeholder="000.000.000-00" aria-describedby="erro-cpf" aria-invalid={Boolean(erros.cpf)} />
        <Erro id="erro-cpf" texto={erros.cpf} />
      </div>
    </>
  );
}
