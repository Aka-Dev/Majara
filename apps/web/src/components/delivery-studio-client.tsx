"use client";

import {
  saveChannelsAction,
  saveEmailDesignAction,
  saveScheduleAction,
} from "@/app/actions";
import { renderNewsletterHtml } from "@newsletter/core/email";
import { renderJobDigestHtml } from "@newsletter/core/jobs";
import { formatScheduleSummary } from "@newsletter/core/schedule";
import {
  isJobDigest,
  validateTelegramChatId,
  type ChannelsConfig,
  type EmailDesignConfig,
  type ScheduleConfig,
  type ScheduleFrequency,
  type StoredDigest,
} from "@newsletter/core/schemas";
import {
  CheckCircle2,
  Loader2,
  Mail,
  Monitor,
  Send,
  Smartphone,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

const DAYS = [
  { value: 0, short: "Sun", label: "Sunday" },
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
] as const;

const TIMEZONES = [
  "Africa/Casablanca",
  "UTC",
  "Europe/Paris",
  "Europe/London",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Tokyo",
];

const MINUTE_OPTIONS = [0, 15, 30, 45] as const;

const ACCENT_PRESETS = ["#4f46e5", "#059669", "#0f172a", "#2563eb", "#e11d48", "#d97706"];

interface DeliveryStudioClientProps {
  initialChannels: ChannelsConfig;
  initialSchedule: ScheduleConfig;
  initialDesign: EmailDesignConfig;
  previewDigest: StoredDigest;
  usingSampleDigest: boolean;
  envStatus: {
    resendConfigured: boolean;
    resendFromConfigured: boolean;
    gmailConfigured: boolean;
    telegramConfigured: boolean;
    slackConfigured: boolean;
    slackWebhookPreview: string | null;
  };
}

export function DeliveryStudioClient({
  initialChannels,
  initialSchedule,
  initialDesign,
  previewDigest,
  usingSampleDigest,
  envStatus,
}: DeliveryStudioClientProps) {
  const router = useRouter();
  const [channels, setChannels] = useState<ChannelsConfig>(initialChannels);
  const [schedule, setSchedule] = useState<ScheduleConfig>(() => ({
    ...initialSchedule,
    minute: Math.floor((initialSchedule.minute ?? 0) / 15) * 15,
  }));
  const [design, setDesign] = useState<EmailDesignConfig>(initialDesign);
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");

  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [testingResend, setTestingResend] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const [newSlackWebhook, setNewSlackWebhook] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const previewHtml = useMemo(
    () =>
      isJobDigest(previewDigest)
        ? renderJobDigestHtml(previewDigest, design)
        : renderNewsletterHtml(previewDigest, design),
    [previewDigest, design],
  );

  const telegramChatIdError = useMemo(
    () => validateTelegramChatId(channels.telegram.chatId),
    [channels.telegram.chatId],
  );

  const schedulePreviewLabel = useMemo(() => formatScheduleSummary(schedule), [schedule]);

  const saveChannels = async () => {
    if (telegramChatIdError) {
      setFeedback({ ok: false, text: telegramChatIdError });
      return;
    }
    setSavingSection("channels");
    setFeedback(null);
    const res = await saveChannelsAction(
      channels,
      undefined,
      newSlackWebhook.trim() ? newSlackWebhook.trim() : undefined,
    );
    setSavingSection(null);
    if (res.ok) {
      setNewSlackWebhook("");
    }
    setFeedback(
      res.ok
        ? { ok: true, text: "Delivery channels saved." }
        : { ok: false, text: res.error || "Failed to save channels." },
    );
    if (res.ok) router.refresh();
  };

  const saveSchedule = async () => {
    setSavingSection("schedule");
    setFeedback(null);
    const res = await saveScheduleAction(schedule);
    setSavingSection(null);
    setFeedback(
      res.ok
        ? { ok: true, text: "Schedule saved. Automated runs check every 15 minutes via Vercel Schedules." }
        : { ok: false, text: res.error || "Failed to save schedule." },
    );
    if (res.ok) router.refresh();
  };

  const saveDesign = async () => {
    setSavingSection("design");
    setFeedback(null);
    const res = await saveEmailDesignAction(design);
    setSavingSection(null);
    setFeedback(
      res.ok
        ? { ok: true, text: "Email design saved." }
        : { ok: false, text: res.error || "Failed to save email design." },
    );
    if (res.ok) router.refresh();
  };

  const handleTestResend = async () => {
    setTestingResend(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/channels/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientEmail: channels.resend.recipientEmail || undefined,
          fromEmail: channels.resend.fromEmail || undefined,
          fromName: channels.resend.fromName || design.newsletterTitle,
        }),
      });
      const data = await res.json();
      setFeedback({
        ok: Boolean(res.ok && data.ok),
        text: data.ok ? data.message : data.error || "Resend test failed.",
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Network error." });
    } finally {
      setTestingResend(false);
    }
  };

  const handleTestSlack = async () => {
    setTestingSlack(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/channels/test-slack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webhookUrl: newSlackWebhook.trim() || undefined,
        }),
      });
      const data = await res.json();
      setFeedback({
        ok: Boolean(res.ok && data.ok),
        text: data.ok ? data.message : data.error || "Slack test failed.",
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Network error." });
    } finally {
      setTestingSlack(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/channels/test-telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: channels.telegram.chatId || undefined }),
      });
      const data = await res.json();
      setFeedback({
        ok: Boolean(res.ok && data.ok),
        text: data.ok ? data.message : data.error || "Telegram test failed.",
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Network error." });
    } finally {
      setTestingTelegram(false);
    }
  };

  const toggleCustomDay = (dayVal: number) => {
    setSchedule((prev) => {
      const exists = prev.daysOfWeek.includes(dayVal);
      if (exists && prev.daysOfWeek.length === 1) {
        return prev; // Always keep at least one active day
      }
      const nextDays = exists
        ? prev.daysOfWeek.filter((d) => d !== dayVal)
        : [...prev.daysOfWeek, dayVal].sort((a, b) => a - b);
      return {
        ...prev,
        daysOfWeek: nextDays,
        dayOfWeek: nextDays[0] ?? prev.dayOfWeek,
      };
    });
  };

  const handleFrequencyChange = (nextFrequency: ScheduleFrequency) => {
    setSchedule((prev) => ({
      ...prev,
      frequency: nextFrequency,
      daysOfWeek:
        nextFrequency === "weekly"
          ? [prev.dayOfWeek]
          : prev.daysOfWeek.length > 0
            ? prev.daysOfWeek
            : [1, 3, 5],
    }));
  };

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Delivery Channels */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Delivery Channels</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Resend is recommended for reliable delivery; enabled channels run concurrently.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Resend Email Card (Primary) */}
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/20 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium text-sm text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.resend.enabled}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      resend: { ...p.resend, enabled: e.target.checked },
                    }))
                  }
                />
                Resend Email
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  envStatus.resendConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {envStatus.resendConfigured ? "Env Connected" : "Missing API Key"}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Recipient Email (defaults to NEWSLETTER_TO)
              </label>
              <input
                type="email"
                placeholder="you@example.com"
                value={channels.resend.recipientEmail}
                onChange={(e) =>
                  setChannels((p) => ({
                    ...p,
                    resend: { ...p.resend, recipientEmail: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Sender Email (optional, defaults to{" "}
                  {envStatus.resendFromConfigured ? "env sender" : "onboarding@resend.dev"})
                </label>
                <input
                  type="email"
                  placeholder="onboarding@resend.dev"
                  value={channels.resend.fromEmail}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      resend: { ...p.resend, fromEmail: e.target.value },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1">Sender Display Name</label>
                <input
                  placeholder="Majara"
                  value={channels.resend.fromName}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      resend: { ...p.resend, fromName: e.target.value },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={testingResend || !envStatus.resendConfigured}
                onClick={handleTestResend}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                {testingResend ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mail className="h-3.5 w-3.5" />
                )}
                Send Test Email
              </button>
            </div>
          </div>

          {/* Telegram Card */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium text-sm text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.telegram.enabled}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      telegram: { ...p.telegram, enabled: e.target.checked },
                    }))
                  }
                />
                Telegram Bot
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  envStatus.telegramConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {envStatus.telegramConfigured ? "Env Connected" : "Missing Env"}
              </span>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Telegram Chat ID (defaults to TELEGRAM_CHAT_ID)
              </label>
              <input
                placeholder="123456789"
                value={channels.telegram.chatId}
                onChange={(e) =>
                  setChannels((p) => ({
                    ...p,
                    telegram: { ...p.telegram, chatId: e.target.value },
                  }))
                }
                className={`w-full rounded-lg border px-3 py-2 text-sm ${
                  telegramChatIdError
                    ? "border-rose-400 focus:outline-rose-500"
                    : "border-slate-300"
                }`}
              />
              {telegramChatIdError && (
                <p className="mt-1 text-xs text-rose-600">{telegramChatIdError}</p>
              )}
            </div>
            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.telegram.includeKeyTakeaways}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      telegram: { ...p.telegram, includeKeyTakeaways: e.target.checked },
                    }))
                  }
                />
                Include takeaways
              </label>
              <button
                type="button"
                disabled={
                  testingTelegram || !envStatus.telegramConfigured || Boolean(telegramChatIdError)
                }
                onClick={handleTestTelegram}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                {testingTelegram ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send Test
              </button>
            </div>
          </div>

          {/* Team Slack Webhook Card */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium text-sm text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.slack.enabled}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      slack: { ...p.slack, enabled: e.target.checked },
                    }))
                  }
                />
                Team Slack Channel
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  envStatus.slackConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {envStatus.slackConfigured ? "Webhook Connected" : "Optional"}
              </span>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Incoming Webhook URL (stored server-side, masked on read)
              </label>
              <input
                type="password"
                placeholder={
                  envStatus.slackWebhookPreview ?? "https://hooks.slack.com/services/T.../B.../..."
                }
                value={newSlackWebhook}
                onChange={(e) => setNewSlackWebhook(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {envStatus.slackWebhookPreview && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Saved: {envStatus.slackWebhookPreview} (leave blank to keep existing)
                </p>
              )}
            </div>
            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.slack.includeArabic}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      slack: { ...p.slack, includeArabic: e.target.checked },
                    }))
                  }
                />
                Include Arabic breakdown
              </label>
              <button
                type="button"
                disabled={testingSlack || (!envStatus.slackConfigured && !newSlackWebhook.trim())}
                onClick={handleTestSlack}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                {testingSlack ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send Test
              </button>
            </div>
          </div>

          {/* Gmail SMTP Fallback Card */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium text-sm text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={channels.gmail.enabled}
                  onChange={(e) =>
                    setChannels((p) => ({
                      ...p,
                      gmail: { ...p.gmail, enabled: e.target.checked },
                    }))
                  }
                />
                Gmail SMTP (Fallback)
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  envStatus.gmailConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {envStatus.gmailConfigured ? "Env Connected" : "Optional"}
              </span>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Recipient Email (defaults to NEWSLETTER_TO)
              </label>
              <input
                type="email"
                placeholder="you@gmail.com"
                value={channels.gmail.recipientEmail}
                onChange={(e) =>
                  setChannels((p) => ({
                    ...p,
                    gmail: { ...p.gmail, recipientEmail: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={saveChannels}
            disabled={savingSection === "channels"}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {savingSection === "channels" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Channels
          </button>
        </div>
      </section>

      {/* Flexible Delivery Schedule */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Delivery Schedule</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Active pattern: <span className="font-medium text-slate-700">{schedulePreviewLabel}</span>
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={schedule.enabled}
              onChange={(e) => setSchedule((p) => ({ ...p, enabled: e.target.checked }))}
            />
            Active
          </label>
        </div>

        {/* Frequency Mode Selector */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "daily", label: "Daily" },
              { id: "weekly", label: "Weekly" },
              { id: "custom_days", label: "Selected Days" },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => handleFrequencyChange(option.id)}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                schedule.frequency === option.id
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {schedule.frequency === "weekly" && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Day of Week</label>
              <select
                value={schedule.dayOfWeek}
                onChange={(e) => {
                  const day = Number(e.target.value);
                  setSchedule((p) => ({ ...p, dayOfWeek: day, daysOfWeek: [day] }));
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {DAYS.map((day) => (
                  <option key={day.value} value={day.value}>
                    {day.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {schedule.frequency === "daily" && (
            <div className="flex items-end">
              <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800">
                Runs every day at the selected local time (ideal for Job Alerts).
              </div>
            </div>
          )}

          {schedule.frequency === "custom_days" && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Active Days
              </label>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((day) => {
                  const selected = schedule.daysOfWeek.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleCustomDay(day.value)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                        selected
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="schedule-hour" className="block text-xs font-medium text-slate-600 mb-1">
                Hour (0–23)
              </label>
              <select
                id="schedule-hour"
                value={schedule.hour}
                onChange={(e) => setSchedule((p) => ({ ...p, hour: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="schedule-minute" className="block text-xs font-medium text-slate-600 mb-1">
                Minute (15-min)
              </label>
              <select
                id="schedule-minute"
                value={schedule.minute}
                onChange={(e) => setSchedule((p) => ({ ...p, minute: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {MINUTE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, "0")}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Timezone</label>
            <select
              value={schedule.timezone}
              onChange={(e) => setSchedule((p) => ({ ...p, timezone: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <p className="text-xs text-slate-500">
            {schedule.lastScheduledRunAt
              ? `Last scheduled send: ${new Date(schedule.lastScheduledRunAt).toLocaleString()}`
              : "No scheduled send recorded yet."}
          </p>
          <button
            onClick={saveSchedule}
            disabled={savingSection === "schedule"}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {savingSection === "schedule" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Schedule
          </button>
        </div>
      </section>

      {/* Live Email Preview Studio */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Live Email Preview Studio</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {usingSampleDigest
                ? "Previewing built-in sample digest (run a Dry Preview to load your latest real curation)."
                : "Previewing your latest curated digest from Neon Postgres."}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-1 bg-slate-50">
            <button
              type="button"
              onClick={() => setPreviewViewport("desktop")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                previewViewport === "desktop"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" /> Desktop
            </button>
            <button
              type="button"
              onClick={() => setPreviewViewport("mobile")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                previewViewport === "mobile"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" /> Mobile
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Newsletter Title
              </label>
              <input
                value={design.newsletterTitle}
                onChange={(e) => setDesign((p) => ({ ...p, newsletterTitle: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Header Subtitle
              </label>
              <input
                value={design.subtitlePrefix}
                onChange={(e) => setDesign((p) => ({ ...p, subtitlePrefix: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Accent Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={design.accentColor}
                  onChange={(e) => setDesign((p) => ({ ...p, accentColor: e.target.value }))}
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <div className="flex gap-1.5">
                  {ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setDesign((p) => ({ ...p, accentColor: hex }))}
                      className="h-6 w-6 rounded-full border border-slate-200 cursor-pointer"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.showScores}
                  onChange={(e) => setDesign((p) => ({ ...p, showScores: e.target.checked }))}
                />
                Show AI score badges
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.showReadTime}
                  onChange={(e) => setDesign((p) => ({ ...p, showReadTime: e.target.checked }))}
                />
                Show estimated read/listen time
              </label>
            </div>

            <button
              onClick={saveDesign}
              disabled={savingSection === "design"}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
            >
              {savingSection === "design" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Save Design
            </button>
          </div>

          <div className="xl:col-span-8 flex justify-center rounded-xl bg-slate-100 border border-slate-200 p-4 overflow-hidden">
            <iframe
              title="Live Email Preview"
              srcDoc={previewHtml}
              className={`bg-white rounded-lg shadow-sm border border-slate-200 h-[620px] transition-all ${
                previewViewport === "mobile" ? "w-[375px]" : "w-full max-w-[680px]"
              }`}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
