"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { excluir } from "@/app/admin/actions";

function Confirmar() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn min-h-11 bg-rust px-4 text-sm text-cream"
    >
      {pending ? "Excluindo…" : "Sim, excluir de vez"}
    </button>
  );
}

/** Excluir em dois passos: o primeiro clique só pergunta; não dá para desfazer. */
export function ExcluirPedido({
  code,
  compacto = false,
}: {
  code: string;
  compacto?: boolean;
}) {
  const [perguntando, setPerguntando] = useState(false);
  if (!perguntando)
    return (
      <button
        type="button"
        className={
          compacto
            ? "min-h-11 px-2 text-sm text-muted underline hover:text-cream"
            : "btn btn-ghost w-full"
        }
        onClick={() => setPerguntando(true)}
      >
        Excluir{compacto ? "" : " pedido"}
      </button>
    );
  return (
    <form
      action={excluir}
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={`Confirmar exclusão de ${code}`}
    >
      <input type="hidden" name="code" value={code} />
      {!compacto && (
        <span className="text-sm">
          Excluir {code} de vez? Não dá para desfazer.
        </span>
      )}
      <Confirmar />
      <button
        type="button"
        className="min-h-11 px-2 text-sm underline"
        onClick={() => setPerguntando(false)}
      >
        Não
      </button>
    </form>
  );
}
