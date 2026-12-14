import type { Metadata } from "next";
import { AdminShell } from "@/components/AdminShell";
import { dataHora } from "@/lib/format";
import { FRETE_PADRAO, type ConfigDeFrete } from "@/lib/frete";
import { configDeFrete, melhorEnvioLigado } from "@/lib/frete-servidor";
import { exigirAdmin } from "@/lib/session";
import { FormularioDeFrete } from "./FormularioDeFrete";

export const metadata: Metadata = {
  title: "Frete",
  robots: { index: false, follow: false },
};

export default async function FretePage() {
  await exigirAdmin();
  let atual: { config: ConfigDeFrete; salvoEm: string | null } = {
    config: FRETE_PADRAO,
    salvoEm: null,
  };
  let bancoOk = true;
  try {
    atual = await configDeFrete();
  } catch (err) {
    console.error("[admin/frete]", err);
    bancoOk = false;
  }
  const ligado = melhorEnvioLigado();
  return (
    <AdminShell>
      <h1 className="display text-[40px]">Frete</h1>
      <p className="max-w-3xl text-base text-muted">
        Com o Melhor Envio ligado, a cliente digita o CEP no fechamento e
        escolhe entre os fretes cotados na conta do ateliê, com os mesmos preços
        e descontos do aplicativo. Aqui ficam as medidas e o peso do pacote já
        embalado, que o Melhor Envio usa para cotar.
      </p>
      <p className={`panel max-w-3xl p-4 ${ligado ? "" : "border-gold"}`}>
        {ligado
          ? "Melhor Envio ligado: o fechamento mostra as opções cotadas. Se ele não responder, vale o frete fixo de Valores."
          : "Melhor Envio ainda não ligado: falta cadastrar o token no Netlify (MELHOR_ENVIO_TOKEN). Até lá, vale o frete fixo de Valores."}
      </p>
      {!bancoOk && (
        <p className="panel border-gold p-4">
          O banco não respondeu. Recarregue a página antes de salvar.
        </p>
      )}
      <FormularioDeFrete
        iniciais={atual.config}
        salvoEm={atual.salvoEm ? dataHora(atual.salvoEm + "Z") : null}
        podeSalvar={bancoOk}
        ligado={ligado}
      />
    </AdminShell>
  );
}
