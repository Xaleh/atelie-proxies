import { NextResponse } from "next/server";
import { z } from "zod";
import { cepLimpo, configDeFreteSchema, pacoteDoPedido } from "@/lib/frete";
import {
  FreteIndisponivel,
  cotarNoMelhorEnvio,
  melhorEnvioLigado,
} from "@/lib/frete-servidor";
import { estaLogado } from "@/lib/session";

const body = z.object({
  cep: z.string(),
  cartas: z.number().int().min(1).max(5000),
  config: configDeFreteSchema,
});

/** Cota um pedido de teste com a configuração da tela (ainda sem salvar), sem os serviços filtrados. */
export async function POST(request: Request) {
  if (!(await estaLogado()))
    return NextResponse.json(
      { error: "Entre no painel de novo." },
      { status: 401 },
    );
  const lido = body.safeParse(await request.json().catch(() => null));
  if (!lido.success)
    return NextResponse.json(
      { error: lido.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 },
    );
  const cep = cepLimpo(lido.data.cep);
  if (!cep)
    return NextResponse.json(
      { error: "Informe um CEP de destino válido." },
      { status: 400 },
    );
  if (!melhorEnvioLigado())
    return NextResponse.json(
      {
        error:
          "O token do Melhor Envio ainda não foi cadastrado no Netlify (MELHOR_ENVIO_TOKEN).",
      },
      { status: 400 },
    );
  const pacote = pacoteDoPedido(lido.data.config, lido.data.cartas, 0);
  try {
    const opcoes = await cotarNoMelhorEnvio(
      { ...lido.data.config, servicos: [] },
      cep,
      pacote,
      lido.data.cartas * 100,
    );
    return NextResponse.json({ pacote, opcoes });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof FreteIndisponivel
            ? err.message
            : "Não consegui cotar.",
      },
      { status: 502 },
    );
  }
}
