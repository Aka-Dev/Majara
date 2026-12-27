import {
  isJobDigest,
  renderJobTelegramMessages,
  renderTelegramMessages,
  validateTelegramChatId,
  type StoredDigest,
} from "@newsletter/core";
import type { DeliveryChannel } from "./channel.js";

const TELEGRAM_API_BASE = "https://api.telegram.org";

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  newsletterTitle?: string;
  includeKeyTakeaways?: boolean;
  expandableArabic?: boolean;
}

export function loadTelegramConfigFromEnv(chatIdOverride?: string): TelegramConfig {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = chatIdOverride?.trim() || process.env.TELEGRAM_CHAT_ID?.trim();

  if (!botToken || !chatId) {
    throw new Error(
      "Missing Telegram credentials. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.",
    );
  }

  const chatIdError = validateTelegramChatId(chatId, botToken);
  if (chatIdError) {
    throw new Error(chatIdError);
  }

  return { botToken, chatId };
}

async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<void> {
  const response = await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendMessage`, {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 403 && body.includes("bot can't send messages to the bot")) {
      throw new Error(
        `Telegram API HTTP 403: Bots cannot send messages to bots. Set TELEGRAM_CHAT_ID to your personal numeric chat ID (send /start to your bot, then run "npm run agent:telegram-id").`,
      );
    }
    throw new Error(`Telegram API HTTP ${response.status}: ${body.slice(0, 300)}`);
  }
}

export class TelegramDeliveryChannel implements DeliveryChannel {
  readonly name = "Telegram Bot";
  private readonly config: TelegramConfig;

  constructor(config?: TelegramConfig) {
    this.config = config ?? loadTelegramConfigFromEnv();
  }

  async send(digest: StoredDigest): Promise<void> {
    const chunks = isJobDigest(digest)
      ? renderJobTelegramMessages(digest, {
          newsletterTitle: this.config.newsletterTitle,
          includeKeyTakeaways: this.config.includeKeyTakeaways ?? true,
          expandableArabic: this.config.expandableArabic ?? true,
        })
      : renderTelegramMessages(digest, {
          newsletterTitle: this.config.newsletterTitle,
          includeKeyTakeaways: this.config.includeKeyTakeaways ?? true,
          expandableArabic: this.config.expandableArabic ?? true,
        });

    for (const chunk of chunks) {
      await sendTelegramMessage(this.config.botToken, this.config.chatId, chunk);
    }

    console.log(
      `[${this.name}] Sent ${chunks.length} message(s) to chat ${this.config.chatId}.`,
    );
  }
}

/**
 * Helper used by the Admin UI ("Send Test Telegram" button) and CLI verification.
 */
export async function sendTestTelegramMessage(chatIdOverride?: string): Promise<void> {
  const { botToken, chatId } = loadTelegramConfigFromEnv(chatIdOverride);
  const text = [
    "<b>AI &amp; Dev Weekly — Test Notification</b>",
    "",
    "Your Telegram Bot delivery channel is connected and working! You will receive your weekly digest here when Telegram delivery is enabled.",
  ].join("\n");

  await sendTelegramMessage(botToken, chatId, text);
}
