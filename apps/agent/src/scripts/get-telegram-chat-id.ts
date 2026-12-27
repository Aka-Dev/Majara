import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN in .env");
  }

  const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Telegram getUpdates HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    ok: boolean;
    result: Array<{
      message?: { chat?: { id: number; type: string; username?: string; first_name?: string } };
    }>;
  };

  const chats = new Map<number, string>();
  for (const update of data.result ?? []) {
    const chat = update.message?.chat;
    if (chat) {
      chats.set(
        chat.id,
        `${chat.type}${chat.username ? ` (@${chat.username})` : ""}${chat.first_name ? ` — ${chat.first_name}` : ""}`,
      );
    }
  }

  if (chats.size === 0) {
    console.log("No recent messages found. Send /start to your bot in Telegram, then re-run this script.");
    return;
  }

  console.log("Found Telegram chat IDs:");
  for (const [id, label] of chats.entries()) {
    console.log(`  TELEGRAM_CHAT_ID=${id}   (${label})`);
  }
}

main().catch((error) => {
  console.error("Failed to fetch Telegram chat IDs:", error);
  process.exitCode = 1;
});
