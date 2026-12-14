import { siteUrl } from "./site";

/**
 * Avisos opcionais para o ateliê pelo Telegram. Levam só o código, a
 * quantidade ou o valor e o link do painel, sem dados da cliente. Sem
 * TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID configurados, não fazem nada.
 */
export async function avisarPedidoNovo(
  code: string,
  quantidade: number,
  comAcessorios = false,
): Promise<void> {
  await peloTelegram(
    `Pedido novo ${code}: ${quantidade} cartas${comAcessorios ? " + acessórios" : ""}\n${siteUrl()}/admin/pedidos/${code}`,
  );
}

/** A cliente avisou pelo site que fez o Pix: é hora de conferir no banco e confirmar no painel. */
export async function avisarPixInformado(
  code: string,
  totalCentavos: number,
): Promise<void> {
  const valor = (totalCentavos / 100).toFixed(2).replace(".", ",");
  await peloTelegram(
    `Pix avisado ${code}: a cliente diz que pagou R$ ${valor}. Confira no banco e confirme no painel.\n${siteUrl()}/admin/pedidos/${code}`,
  );
}

async function peloTelegram(texto: string): Promise<void> {
  const bot = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!bot || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: texto }),
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
  } catch {
    // O aviso é um extra: se falhar, o pedido continua valendo e aparece no painel.
  }
}
