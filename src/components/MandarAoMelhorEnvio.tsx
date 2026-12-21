"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Põe o pedido no carrinho do Melhor Envio, já com tudo preenchido. Não paga:
 * a ateliê confere e paga a etiqueta no próprio Melhor Envio.
 */
export function MandarAoMelhorEnvio({ code, enviadoEm }: { code: string; enviadoEm: string | null }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarDeNovo, setConfirmarDeNovo] = useState(false);

  async function mandar(deNovo: boolean) {
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/pedidos/${code}/melhor-envio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deNovo }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Não consegui mandar.");
      setConfirmarDeNovo(false);
      router.refresh();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {enviadoEm ? (
        <>
          <p className="text-sm">
            <strong>No carrinho do Melhor Envio</strong> desde {enviadoEm}. Abra o carrinho no Melhor Envio, confira e pague a
            etiqueta por lá.
          </p>
          <a href="https://melhorenvio.com.br" target="_blank" rel="noreferrer" className="btn btn-ghost w-full">
            Abrir o Melhor Envio
          </a>
          {confirmarDeNovo ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirmar envio repetido">
              <span className="text-sm">Mandar de novo cria outro envio no carrinho. Apague o antigo lá.</span>
              <button type="button" className="btn btn-gold min-h-11 px-4 text-sm" disabled={enviando} onClick={() => mandar(true)}>
                {enviando ? "Mandando…" : "Mandar de novo"}
              </button>
              <button type="button" className="min-h-11 px-2 text-sm underline" onClick={() => setConfirmarDeNovo(false)}>
                Não
              </button>
            </div>
          ) : (
            <button type="button" className="min-h-11 self-start px-1 text-sm text-muted underline hover:text-cream" onClick={() => setConfirmarDeNovo(true)}>
              Mandar de novo (corrigi algo)
            </button>
          )}
        </>
      ) : (
        <button type="button" className="btn btn-gold w-full" disabled={enviando} onClick={() => mandar(false)}>
          {enviando ? "Mandando ao Melhor Envio…" : "Mandar para o Melhor Envio"}
        </button>
      )}
      <p role="alert" className="text-sm font-semibold text-gold-soft">
        {erro}
      </p>
    </div>
  );
}
