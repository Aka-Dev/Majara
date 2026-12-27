import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { sendTestTelegramMessage } from "@newsletter/agent/telegram";
import { NextResponse } from "next/server";
import { z } from "zod";

const TestTelegramBodySchema = z.object({
  chatId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestTelegramBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid chatId." }, { status: 400 });
    }

    await sendTestTelegramMessage(parsed.data.chatId);
    return NextResponse.json({ ok: true, message: "Test message sent to Telegram!" });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to send Telegram test.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
