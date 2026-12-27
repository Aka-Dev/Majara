import {
  buildJobDigestSubject,
  buildNewsletterSubject,
  DEFAULT_EMAIL_DESIGN,
  isJobDigest,
  renderJobDigestHtml,
  renderJobDigestText,
  renderNewsletterHtml,
  renderNewsletterText,
  type EmailDesignConfig,
  type StoredDigest,
} from "@newsletter/core";
import type { DeliveryChannel } from "./channel.js";

const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_SANDBOX_FROM = "onboarding@resend.dev";

export interface ResendConfig {
  apiKey: string;
  to: string;
  fromEmail: string;
  fromName: string;
}

export interface ResendOverrides {
  recipientEmail?: string;
  fromEmail?: string;
  fromName?: string;
}

function sanitizeDisplayName(raw: string): string {
  return raw.replace(/["\r\n<>]/g, "").trim();
}

export function loadResendConfigFromEnv(overrides?: ResendOverrides): ResendConfig {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = overrides?.recipientEmail?.trim() || process.env.NEWSLETTER_TO?.trim();
  const fromEmail =
    overrides?.fromEmail?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_SANDBOX_FROM;
  const fromName = sanitizeDisplayName(overrides?.fromName || "Majara");

  if (!apiKey) {
    throw new Error("Missing RESEND_API_KEY environment variable. Add it to .env to send via Resend.");
  }

  if (!to) {
    throw new Error(
      "Missing recipient email for Resend. Set a recipient email in Delivery settings or NEWSLETTER_TO in .env.",
    );
  }

  return {
    apiKey,
    to,
    fromEmail,
    fromName,
  };
}

function formatFromHeader(fromName: string, fromEmail: string): string {
  const cleanName = sanitizeDisplayName(fromName);
  return cleanName ? `${cleanName} <${fromEmail}>` : fromEmail;
}

async function postResendEmail(
  config: ResendConfig,
  payload: { subject: string; html: string; text: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ id?: string }> {
  const response = await fetchImpl(RESEND_API_URL, {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: formatFromHeader(config.fromName, config.fromEmail),
      to: [config.to],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    }),
  });

  if (!response.ok) {
    let detail = "";
    try {
      const errBody = (await response.json()) as { message?: string; name?: string };
      detail = errBody.message || errBody.name || "";
    } catch {
      detail = (await response.text().catch(() => "")).slice(0, 250);
    }
    throw new Error(`Resend API HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return data;
}

export class ResendDeliveryChannel implements DeliveryChannel {
  readonly name = "Resend Email";
  private readonly config: ResendConfig;
  private readonly design: EmailDesignConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: {
    config?: ResendConfig;
    recipientOverride?: string;
    fromEmailOverride?: string;
    fromNameOverride?: string;
    design?: EmailDesignConfig;
    fetchImpl?: typeof fetch;
  }) {
    this.design = options?.design ?? DEFAULT_EMAIL_DESIGN;
    this.config =
      options?.config ??
      loadResendConfigFromEnv({
        recipientEmail: options?.recipientOverride,
        fromEmail: options?.fromEmailOverride,
        fromName: options?.fromNameOverride || this.design.newsletterTitle,
      });
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async send(digest: StoredDigest): Promise<void> {
    const subject = isJobDigest(digest)
      ? buildJobDigestSubject(digest, this.design)
      : buildNewsletterSubject(digest, this.design);
    const html = isJobDigest(digest)
      ? renderJobDigestHtml(digest, this.design)
      : renderNewsletterHtml(digest, this.design);
    const text = isJobDigest(digest)
      ? renderJobDigestText(digest, this.design)
      : renderNewsletterText(digest, this.design);

    const data = await postResendEmail(
      this.config,
      { subject, html, text },
      this.fetchImpl,
    );

    console.log(
      `[${this.name}] Sent "${subject}" to ${this.config.to}${data.id ? ` (id: ${data.id})` : ""}`,
    );
  }
}

/**
 * Helper used by the Admin UI ("Send Test Email" button) to verify Resend credentials.
 */
export async function sendTestResendEmail(
  overrides?: ResendOverrides,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id?: string; to: string; from: string }> {
  const config = loadResendConfigFromEnv(overrides);
  const subject = "Majara · ماجَرى — Test Email Notification";
  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
    <h2 style="margin:0 0 10px 0;color:#0f172a;">Majara · ماجَرى</h2>
    <p style="margin:0 0 12px 0;color:#334155;font-size:15px;line-height:1.6;">
      Your <strong>Resend Email</strong> channel is connected and working! Scheduled digests and job alerts will be delivered to this inbox.
    </p>
    <p dir="rtl" style="margin:0;color:#475569;font-size:14px;line-height:1.7;text-align:right;background:#f8fafc;padding:12px 14px;border-radius:8px;">
      تم ربط خدمة البريد الإلكتروني بنجاح. ستصلك ملخصات <strong>ماجَرى</strong> وتنبيهات الوظائف هنا حسب جدولك المختار.
    </p>
  </div>
</body>
</html>`;
  const text =
    "Majara — Your Resend Email channel is connected and working! Scheduled digests and job alerts will be delivered here.";

  const result = await postResendEmail(config, { subject, html, text }, fetchImpl);
  return {
    id: result.id,
    to: config.to,
    from: formatFromHeader(config.fromName, config.fromEmail),
  };
}
