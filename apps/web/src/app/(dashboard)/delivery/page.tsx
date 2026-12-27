import { DeliveryStudioClient } from "@/components/delivery-studio-client";
import { getCachedEffectiveConfig, getCachedLatestDigest } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";
import { maskSlackWebhookUrl, SAMPLE_DIGEST, SAMPLE_JOB_DIGEST } from "@newsletter/core";

export default async function DeliveryPage() {
  const { activeStream } = await getActiveStreamContext();
  const [config, latestDigest] = await Promise.all([
    getCachedEffectiveConfig(activeStream.id),
    getCachedLatestDigest(activeStream.id),
  ]);

  const envStatus = {
    resendConfigured: Boolean(process.env.RESEND_API_KEY),
    resendFromConfigured: Boolean(process.env.RESEND_FROM_EMAIL),
    gmailConfigured: Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD),
    telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    slackConfigured: Boolean(config.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL),
    slackWebhookPreview: maskSlackWebhookUrl(config.slackWebhookUrl),
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Delivery, Schedule &amp; Studio — {activeStream.name}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Manage Resend, Gmail, and Telegram channels, set a daily/weekly/custom schedule, and preview email styling live.
        </p>
      </div>
      <DeliveryStudioClient
        key={activeStream.id}
        initialChannels={config.channels}
        initialSchedule={config.schedule}
        initialDesign={config.emailDesign}
        previewDigest={
          latestDigest ?? (activeStream.streamType === "jobs" ? SAMPLE_JOB_DIGEST : SAMPLE_DIGEST)
        }
        usingSampleDigest={!latestDigest}
        envStatus={envStatus}
      />
    </div>
  );
}
