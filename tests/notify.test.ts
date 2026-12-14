import { afterEach, describe, expect, it, vi } from "vitest";
import { avisarPedidoNovo, avisarPixInformado } from "@/lib/notify";

describe("avisos pelo Telegram", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("pedido novo e Pix avisado, sem dados da cliente", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "bot");
    vi.stubEnv("TELEGRAM_CHAT_ID", "42");
    vi.stubEnv("SITE_URL", "https://loja.exemplo");
    const textos: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.telegram.org/botbot/sendMessage");
      textos.push(JSON.parse(String(init.body)).text);
      return new Response("ok");
    });
    await avisarPedidoNovo("PX-ABCD", 12, true);
    await avisarPixInformado("PX-ABCD", 29700);
    expect(textos).toEqual([
      "Pedido novo PX-ABCD: 12 cartas + acessórios\nhttps://loja.exemplo/admin/pedidos/PX-ABCD",
      "Pix avisado PX-ABCD: a cliente diz que pagou R$ 297,00. Confira no banco e confirme no painel.\nhttps://loja.exemplo/admin/pedidos/PX-ABCD",
    ]);
  });

  it("sem as variáveis não manda nada; Telegram fora do ar não atrapalha o pedido", async () => {
    const espiao = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", espiao);
    await avisarPedidoNovo("PX-1", 1);
    expect(espiao).not.toHaveBeenCalled();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "bot");
    vi.stubEnv("TELEGRAM_CHAT_ID", "42");
    vi.stubGlobal("fetch", async () => {
      throw new Error("fora do ar");
    });
    await expect(avisarPixInformado("PX-2", 100)).resolves.toBeUndefined();
  });
});
