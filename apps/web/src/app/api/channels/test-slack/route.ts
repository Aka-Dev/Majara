import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { getActiveStreamContext } from "@/lib/stream-context";
import { sendTestSlackMessage } from "@newsletter/agent/slack";
import { getEffectiveConfig } from "@newsletter/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const TestSlackBodySchema = z.object({
  webhookUrl: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestSlackBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid Slack payload." }, { status: 400 });
    }

    const { activeStream } = await getActiveStreamContext();
    const config = await getEffectiveConfig(activeStream.id);
    const targetWebhook =
      parsed.data.webhookUrl?.trim() ||
      config.slackWebhookUrl?.trim() ||
      process.env.SLACK_WEBHOOK_URL?.trim() ||
      "";

    if (!targetWebhook) {
      return NextResponse.json(
        { ok: false, error: "No Slack webhook URL configured yet. Paste a hooks.slack.com URL first." },
        { status: 400 },
      );
    }

    await sendTestSlackMessage(targetWebhook, config.streamName);
    return NextResponse.json({ ok: true, message: "Test Block Kit message sent to Slack channel!" });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to send Slack test.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
