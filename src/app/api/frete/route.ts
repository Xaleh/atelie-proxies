import { NextResponse } from "next/server";
import { z } from "zod";
import { linhasDe, LIMITES_DE_ACESSORIOS } from "@/lib/acessorios";
import { tabelaDaLoja } from "@/lib/acessorios-servidor";
import { cepLimpo } from "@/lib/frete";
import { cotarPedido } from "@/lib/frete-servidor";
import { calcularPedido } from "@/lib/pricing";
import { LIMITES } from "@/lib/valores";

const body = z.object({
  cep: z.string().max(12),
  cartas: z.number().int().min(1).max(LIMITES.cartasPorPedido),
  fichas: z.number().int().min(0).max(LIMITES.cartasPorPedido).default(0),
  acessorios: z
    .array(
      z.object({
        id: z.number().int().positive(),
        qty: z.number().int().min(1).max(LIMITES_DE_ACESSORIOS.porProduto),
      }),
    )
    .max(LIMITES_DE_ACESSORIOS.produtos)
    .default([]),
});

/** Opções de frete do Melhor Envio para o CEP da cliente. `ligado: false` = vale o frete fixo. */
export async function POST(request: Request) {
  const lido = body.safeParse(await request.json().catch(() => null));
  if (!lido.success)
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const cep = cepLimpo(lido.data.cep);
  if (!cep)
    return NextResponse.json(
      { error: "Informe um CEP válido." },
      { status: 400 },
    );
  const tabela = await tabelaDaLoja();
  const linhas = linhasDe(lido.data.acessorios, tabela.produtos);
  const valor = calcularPedido(
    tabela,
    lido.data.cartas,
    "retirada",
    linhas,
  ).total;
  const nAcessorios = linhas.reduce((n, l) => n + l.qty, 0);
  return NextResponse.json(
    await cotarPedido(
      cep,
      lido.data.cartas,
      lido.data.fichas,
      nAcessorios,
      valor,
    ),
  );
}
