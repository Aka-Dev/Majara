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
import nodemailer from "nodemailer";
import type { DeliveryChannel } from "./channel.js";

export interface GmailConfig {
  user: string;
  appPassword: string;
  to: string;
}

export function loadGmailConfigFromEnv(recipientOverride?: string): GmailConfig {
  const user = process.env.GMAIL_USER?.trim();
  const appPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  const to = recipientOverride?.trim() || process.env.NEWSLETTER_TO?.trim() || user;

  if (!user || !appPassword || !to) {
    throw new Error(
      "Missing Gmail SMTP credentials. Set GMAIL_USER and GMAIL_APP_PASSWORD in .env.",
    );
  }

  return { user, appPassword, to };
}

export class GmailDeliveryChannel implements DeliveryChannel {
  readonly name = "Gmail SMTP";
  private readonly config: GmailConfig;
  private readonly design: EmailDesignConfig;

  constructor(options?: {
    config?: GmailConfig;
    recipientOverride?: string;
    design?: EmailDesignConfig;
  }) {
    this.config = options?.config ?? loadGmailConfigFromEnv(options?.recipientOverride);
    this.design = options?.design ?? DEFAULT_EMAIL_DESIGN;
  }

  async send(digest: StoredDigest): Promise<void> {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: this.config.user,
        pass: this.config.appPassword,
      },
    });

    const subject = isJobDigest(digest)
      ? buildJobDigestSubject(digest, this.design)
      : buildNewsletterSubject(digest, this.design);
    const html = isJobDigest(digest)
      ? renderJobDigestHtml(digest, this.design)
      : renderNewsletterHtml(digest, this.design);
    const text = isJobDigest(digest)
      ? renderJobDigestText(digest, this.design)
      : renderNewsletterText(digest, this.design);

    const info = await transporter.sendMail({
      from: `"${this.design.newsletterTitle}" <${this.config.user}>`,
      to: this.config.to,
      subject,
      text,
      html,
    });

    console.log(`[${this.name}] Sent "${subject}" to ${this.config.to} (id: ${info.messageId})`);
  }
}
