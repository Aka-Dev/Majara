import {
  assertSafeSlackWebhookUrl,
  renderSlackDigestPayloads,
  type StoredDigest,
} from "@newsletter/core";
import type { DeliveryChannel } from "./channel.js";

export interface SlackDeliveryConfig {
  webhookUrl: string;
  newsletterTitle?: string;
  includeArabic?: boolean;
  checkDns?: boolean;
  fetchImpl?: typeof fetch;
}

async function postSlackWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
  options: { checkDns?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<void> {
  const safeUrl = await assertSafeSlackWebhookUrl(webhookUrl, {
    checkDns: options.checkDns ?? true,
  });
  const fetchImpl = options.fetchImpl ?? fetch;

  const response = await fetchImpl(safeUrl, {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`Slack webhook HTTP ${response.status}${body ? `: ${body}` : ""}`);
  }
}

export class SlackDeliveryChannel implements DeliveryChannel {
  readonly name = "Slack Webhook";
  private readonly config: SlackDeliveryConfig;

  constructor(config: SlackDeliveryConfig) {
    if (!config.webhookUrl.trim()) {
      throw new Error("Missing Slack webhook URL.");
    }
    this.config = config;
  }

  async send(digest: StoredDigest): Promise<void> {
    const payloads = renderSlackDigestPayloads(digest, {
      newsletterTitle: this.config.newsletterTitle,
      includeArabic: this.config.includeArabic ?? false,
    });

    for (const payload of payloads) {
      await postSlackWebhook(this.config.webhookUrl, payload as unknown as Record<string, unknown>, {
        checkDns: this.config.checkDns,
        fetchImpl: this.config.fetchImpl,
      });
    }

    console.log(`[${this.name}] Sent ${payloads.length} Block Kit message(s) to Slack channel.`);
  }
}

/**
 * Helper used by the Admin UI ("Send Test to Slack" button) to verify team Slack connectivity.
 */
export async function sendTestSlackMessage(
  webhookUrl: string,
  streamName = "Majara · ماجَرى",
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await postSlackWebhook(
    webhookUrl,
    {
      text: `${streamName} — Slack test notification`,
      blocks: [
        {
          type: "header",
          text: {
            type: "plain_text",
            text: `✨ ${streamName} — Connected!`.slice(0, 150),
            emoji: true,
          },
        },
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: "Your *Team Slack* channel is connected to Majara. Curated engineering updates, GitHub releases, and critical alerts will be shared right here.",
          },
        },
      ],
    },
    { checkDns: true, fetchImpl },
  );
}
