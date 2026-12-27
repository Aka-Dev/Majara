import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { getActiveStreamContext } from "@/lib/stream-context";
import { sendTestTelegramMessage } from "@newsletter/agent/telegram";
import { acquireActionCooldownLease, getEffectiveConfig } from "@newsletter/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const TEST_TELEGRAM_COOLDOWN_MS = 15_000;

const TestTelegramBodySchema = z.object({
  chatId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestTelegramBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid chatId." }, { status: 400 });
    }

    let targetChatId = parsed.data.chatId?.trim() || undefined;
    if (!session.isOwnerAdmin) {
      if (!targetChatId) {
        const { activeStream } = await getActiveStreamContext(session);
        const config = await getEffectiveConfig(activeStream.id);
        targetChatId = config.channels.telegram.chatId?.trim() || undefined;
      }
      if (!targetChatId) {
        return NextResponse.json(
          {
            ok: false,
            error: "Please enter your personal Telegram Chat ID first before sending a test.",
          },
          { status: 400 },
        );
      }
    }

    const lease = await acquireActionCooldownLease(
      `test_telegram:${session.user.id}`,
      TEST_TELEGRAM_COOLDOWN_MS,
    );
    if (!lease.acquired) {
      return NextResponse.json(
        {
          ok: false,
          error: `Please wait ${lease.waitSec}s before sending another Telegram test.`,
        },
        { status: 429 },
      );
    }

    await sendTestTelegramMessage(targetChatId);
    return NextResponse.json({ ok: true, message: "Test message sent to Telegram!" });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to send Telegram test.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
