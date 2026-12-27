import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { getActiveStreamContext } from "@/lib/stream-context";
import { sendTestSlackMessage } from "@newsletter/agent/slack";
import { acquireActionCooldownLease, getEffectiveConfig } from "@newsletter/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const TEST_SLACK_COOLDOWN_MS = 15_000;

const TestSlackBodySchema = z.object({
  webhookUrl: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestSlackBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid Slack payload." }, { status: 400 });
    }

    const { activeStream } = await getActiveStreamContext(session);
    const config = await getEffectiveConfig(activeStream.id);
    // Only the primary owner admin may fall back to the server-wide SLACK_WEBHOOK_URL env var.
    const targetWebhook =
      parsed.data.webhookUrl?.trim() ||
      config.slackWebhookUrl?.trim() ||
      (session.isOwnerAdmin ? process.env.SLACK_WEBHOOK_URL?.trim() : "") ||
      "";

    if (!targetWebhook) {
      return NextResponse.json(
        { ok: false, error: "No Slack webhook URL configured yet. Paste a hooks.slack.com URL first." },
        { status: 400 },
      );
    }

    const lease = await acquireActionCooldownLease(
      `test_slack:${session.user.id}`,
      TEST_SLACK_COOLDOWN_MS,
    );
    if (!lease.acquired) {
      return NextResponse.json(
        {
          ok: false,
          error: `Please wait ${lease.waitSec}s before sending another Slack test.`,
        },
        { status: 429 },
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
