import {
  DEFAULT_STREAM_ID,
  isJobDigest,
  printTelemetryReport,
  renderJobDigestHtml,
  renderNewsletterHtml,
  RunTracker,
  type RunTelemetryRecord,
  type StoredDigest,
} from "@newsletter/core";
import {
  appendArchiveEntries,
  getEffectiveConfig,
  loadArchiveModel,
  recordPipelineRun,
} from "@newsletter/db";
import { buildAvatarContextBlock } from "./agent/avatar-builder.js";
import { getGeminiModel } from "./agent/gemini.js";
import { summarizeTopJobs, triageJobResources } from "./agent/job-pipeline.js";
import { summarizeTopPicks } from "./agent/summarize.js";
import { triageResources } from "./agent/triage.js";
import { deduplicateResources } from "./archive.js";
import type { DeliveryChannel } from "./delivery/channel.js";
import { GmailDeliveryChannel } from "./delivery/gmail.js";
import { ResendDeliveryChannel } from "./delivery/resend.js";
import { SlackDeliveryChannel } from "./delivery/slack.js";
import {
  loadTelegramConfigFromEnv,
  TelegramDeliveryChannel,
} from "./delivery/telegram.js";
import { createLangfuseObservers } from "./observability/langfuse.js";
import { extractArticles } from "./scraper.js";
import { fetchHackerNews } from "./sources/hackernews.js";
import { fetchJobsForMarket } from "./sources/jobs/job-market-registry.js";
import { fetchRssFeeds } from "./sources/rss.js";

export interface PipelineOptions {
  dryRun?: boolean;
  triggeredBy?: string;
  streamId?: string;
}

export interface PipelineResult {
  digest: StoredDigest | null;
  telemetry: RunTelemetryRecord;
  html?: string;
  deliveryWarnings?: string[];
}

export interface ChannelDeliverySummary {
  succeededChannels: string[];
  failedChannels: string[];
}

export async function deliverToChannels(
  activeChannels: DeliveryChannel[],
  digest: StoredDigest,
  initialFailures: string[] = [],
): Promise<ChannelDeliverySummary> {
  const results = await Promise.allSettled(
    activeChannels.map(async (channel) => {
      await channel.send(digest);
      return channel.name;
    }),
  );

  const succeededChannels: string[] = [];
  const failedChannels: string[] = [...initialFailures];

  results.forEach((result, idx) => {
    const channelName = activeChannels[idx]?.name ?? `Channel #${idx + 1}`;
    if (result.status === "fulfilled") {
      succeededChannels.push(result.value);
    } else {
      const msg = result.reason instanceof Error ? result.reason.message : String(result.reason);
      failedChannels.push(`${channelName}: ${msg}`);
    }
  });

  return { succeededChannels, failedChannels };
}

export async function runNewsletterPipeline(
  options: PipelineOptions = {},
): Promise<PipelineResult> {
  const dryRun = options.dryRun ?? false;
  const isInteractive = options.triggeredBy === "web_ui";
  const isVercelSchedule = options.triggeredBy === "vercel_schedule";
  const maxGeminiRetries = isInteractive ? 1 : isVercelSchedule ? 2 : 4;
  const scrapeTimeoutMs = isInteractive ? 6_500 : isVercelSchedule ? 10_000 : 12_000;
  const mode = dryRun ? "dry_run" : "live";
  const model = getGeminiModel();
  const tracker = new RunTracker(mode, model, createLangfuseObservers(mode));

  const requestedStreamId = options.streamId ?? DEFAULT_STREAM_ID;
  let activeStreamId = requestedStreamId;

  console.log(
    `Starting Majara pipeline (stream: ${requestedStreamId}, ${dryRun ? "DRY RUN" : "LIVE"}, trigger: ${options.triggeredBy ?? "manual"})...`,
  );

  try {
    const config = await getEffectiveConfig(requestedStreamId);
    activeStreamId = config.streamId;
    const {
      avatar,
      sources,
      jobSources,
      careerProfile,
      rubric,
      channels,
      slackWebhookUrl,
      emailDesign,
      streamType,
    } = config;
    const archive = await loadArchiveModel(activeStreamId);
    const isJobsStream = streamType === "jobs";
    const includeArabicBridge = avatar.localization.mode !== "original_only";
    const avatarContextPrompt = buildAvatarContextBlock(avatar);

    console.log(
      `[Ingest] Fetching ${isJobsStream ? `jobs (${jobSources.market})` : "knowledge"} sources (lookback: ${sources.lookbackDays}d, feeds: ${sources.rssFeeds.filter((f) => f.enabled).length}, archive: ${archive.entries.length})...`,
    );

    const rawResources = await tracker.timeStage("ingest", async () => {
      if (isJobsStream) {
        return fetchJobsForMarket(jobSources, sources.rssFeeds, sources.lookbackDays, {
          timeoutMs: scrapeTimeoutMs,
        });
      }
      const [hnItems, rssItems] = await Promise.all([
        fetchHackerNews(sources.hackerNews, sources.lookbackDays),
        fetchRssFeeds(sources.rssFeeds, sources.lookbackDays),
      ]);
      return [...hnItems, ...rssItems];
    });

    const { fresh, removedArchivedCount, mergedIntraRunCount } = await tracker.timeStage(
      "dedupe",
      async () => deduplicateResources(rawResources, archive),
    );

    tracker.updateCounts({
      rawFetched: rawResources.length,
      freshAfterDedupe: fresh.length,
      removedArchived: removedArchivedCount,
      mergedIntraRun: mergedIntraRunCount,
    });

    console.log(
      `[Dedupe] ${rawResources.length} raw -> ${fresh.length} fresh (${removedArchivedCount} archived, ${mergedIntraRunCount} merged).`,
    );

    if (fresh.length === 0) {
      const record = tracker.finalize("skipped_empty");
      await tracker.notifyRunComplete(record);
      await recordPipelineRun(record, null, activeStreamId);
      printTelemetryReport(record);
      return { digest: null, telemetry: record };
    }

    const topCandidates = await tracker.timeStage("triage", () =>
      isJobsStream
        ? triageJobResources(fresh, careerProfile, rubric, jobSources.market, {
            tracker,
            maxRetries: maxGeminiRetries,
            avatarContextPrompt,
          })
        : triageResources(fresh, sources, rubric, {
            tracker,
            maxRetries: maxGeminiRetries,
            avatar,
          }),
    );
    tracker.updateCounts({ triagedCount: topCandidates.length });
    console.log(`[Triage] Selected ${topCandidates.length} candidates for deep reading.`);

    if (topCandidates.length === 0) {
      const record = tracker.finalize("skipped_empty");
      await tracker.notifyRunComplete(record);
      await recordPipelineRun(record, null, activeStreamId);
      printTelemetryReport(record);
      return { digest: null, telemetry: record };
    }

    console.log(`[Scraper] Extracting full text for ${topCandidates.length} candidates...`);
    const enriched = await tracker.timeStage("scrape", () =>
      extractArticles(topCandidates, { timeoutMs: scrapeTimeoutMs, concurrency: 5 }),
    );
    const fullTextCount = enriched.filter((e) => e.extractionStatus === "full_text").length;
    const fallbackCount = enriched.length - fullTextCount;
    tracker.updateCounts({
      scrapedFullText: fullTextCount,
      scrapedFallback: fallbackCount,
    });
    console.log(
      `[Scraper] Extracted full text for ${fullTextCount}/${enriched.length} candidates (${fallbackCount} snippet fallback).`,
    );

    const digest: StoredDigest = await tracker.timeStage<StoredDigest>("summarize", async () =>
      isJobsStream
        ? summarizeTopJobs(enriched, careerProfile, rubric, jobSources.market, {
            tracker,
            maxRetries: maxGeminiRetries,
            avatarContextPrompt,
            includeArabicBridge,
          })
        : summarizeTopPicks(enriched, sources, rubric, {
            tracker,
            maxRetries: maxGeminiRetries,
            avatar,
          }),
    );
    tracker.updateCounts({ finalPicks: digest.picks.length });
    tracker.setPickedUrls(digest.picks.map((p) => p.resource.url));

    if (digest.picks.length === 0) {
      const record = tracker.finalize("skipped_empty");
      await tracker.notifyRunComplete(record);
      await recordPipelineRun(record, null, activeStreamId);
      printTelemetryReport(record);
      return { digest: null, telemetry: record };
    }

    console.log(`\n[Digest] Curated ${digest.picks.length} picks:`);
    if (isJobDigest(digest)) {
      digest.picks.forEach((pick, idx) => {
        console.log(`  ${idx + 1}. [Match ${pick.matchScore}/100 | ${pick.cityAndWorkMode}] ${pick.roleTitle} — ${pick.companyName}`);
      });
    } else {
      digest.picks.forEach((pick, idx) => {
        console.log(`  ${idx + 1}. [${pick.category} | ${pick.finalScore}/100] ${pick.resource.title}`);
      });
    }

    const html = isJobDigest(digest)
      ? renderJobDigestHtml(digest, emailDesign)
      : renderNewsletterHtml(digest, emailDesign);

    if (dryRun) {
      const record = tracker.finalize("success");
      await tracker.notifyRunComplete(record);
      await recordPipelineRun(record, digest, activeStreamId);
      printTelemetryReport(record);
      return { digest, telemetry: record, html };
    }

    // Build list of enabled delivery channels, capturing configuration errors instead of silently dropping them
    const activeChannels: DeliveryChannel[] = [];
    const channelInitFailures: string[] = [];

    if (channels.resend.enabled) {
      try {
        activeChannels.push(
          new ResendDeliveryChannel({
            recipientOverride: channels.resend.recipientEmail || undefined,
            fromEmailOverride: channels.resend.fromEmail || undefined,
            fromNameOverride: channels.resend.fromName || undefined,
            design: emailDesign,
          }),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        channelInitFailures.push(`Resend Email: ${msg}`);
      }
    }

    if (channels.gmail.enabled) {
      try {
        activeChannels.push(
          new GmailDeliveryChannel({
            recipientOverride: channels.gmail.recipientEmail || undefined,
            design: emailDesign,
          }),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        channelInitFailures.push(`Gmail SMTP: ${msg}`);
      }
    }

    if (channels.telegram.enabled) {
      try {
        const tgConfig = loadTelegramConfigFromEnv(channels.telegram.chatId || undefined);
        activeChannels.push(
          new TelegramDeliveryChannel({
            ...tgConfig,
            newsletterTitle: emailDesign.newsletterTitle,
            includeKeyTakeaways: channels.telegram.includeKeyTakeaways,
            expandableArabic: avatar.localization.telegramExpandableBlock,
          }),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        channelInitFailures.push(`Telegram Bot: ${msg}`);
      }
    }

    if (channels.slack.enabled) {
      try {
        const resolvedSlackWebhook =
          slackWebhookUrl?.trim() || process.env.SLACK_WEBHOOK_URL?.trim() || "";
        activeChannels.push(
          new SlackDeliveryChannel({
            webhookUrl: resolvedSlackWebhook,
            newsletterTitle: emailDesign.newsletterTitle,
            includeArabic: channels.slack.includeArabic,
          }),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        channelInitFailures.push(`Slack Webhook: ${msg}`);
      }
    }

    let deliveryWarnings: string[] = [];

    if (activeChannels.length === 0 && channelInitFailures.length === 0) {
      console.warn("[Delivery] No delivery channels enabled.");
    } else {
      const deliverySummary = await tracker.timeStage("deliver", () =>
        deliverToChannels(activeChannels, digest, channelInitFailures),
      );

      if (deliverySummary.succeededChannels.length === 0) {
        throw new Error(
          `All enabled delivery channels failed: ${deliverySummary.failedChannels.join(" | ")}`,
        );
      }

      if (deliverySummary.failedChannels.length > 0) {
        deliveryWarnings = deliverySummary.failedChannels;
        console.warn(
          `[Delivery] Partial delivery — succeeded: [${deliverySummary.succeededChannels.join(", ")}], failed: [${deliverySummary.failedChannels.join(" | ")}]`,
        );
      }

      // Write-After-At-Least-One-Send Invariant: archive sent URLs so retries never duplicate already-delivered channels
      const sentResources = digest.picks.map((pick) => pick.resource);
      const inserted = await appendArchiveEntries(sentResources, activeStreamId);
      console.log(`[Archive] Saved ${inserted} newly sent URLs for stream "${activeStreamId}" to Neon Postgres.`);
    }

    const partialWarningText =
      deliveryWarnings.length > 0
        ? `Partial delivery warning: ${deliveryWarnings.join(" | ")}`
        : undefined;

    const record = tracker.finalize("success", partialWarningText);
    await tracker.notifyRunComplete(record);
    await recordPipelineRun(record, digest, activeStreamId);
    printTelemetryReport(record);

    return {
      digest,
      telemetry: record,
      html,
      ...(deliveryWarnings.length > 0 ? { deliveryWarnings } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      const record = tracker.finalize("error", message);
      await tracker.notifyRunComplete(record);
      await recordPipelineRun(record, null, activeStreamId);
      printTelemetryReport(record);
    } catch {
      // Never mask original pipeline error if telemetry persistence fails
    }
    throw error;
  }
}
