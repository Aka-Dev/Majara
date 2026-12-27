import {
  ArchiveSchema,
  DEFAULT_CHANNELS_CONFIG,
  DEFAULT_EMAIL_DESIGN,
  DEFAULT_SCHEDULE_CONFIG,
  RubricConfigSchema,
  SourcesConfigSchema,
  type RunTelemetryRecord,
} from "@newsletter/core";
import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDb } from "./client.js";
import { appConfig, archiveEntries, pipelineRuns, rssFeeds } from "./schema.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
dotenv.config({ path: path.resolve(REPO_ROOT, ".env") });

async function readJsonIfExists<T>(relativePath: string): Promise<T | null> {
  try {
    const raw = await readFile(path.resolve(REPO_ROOT, relativePath), "utf-8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function seed(): Promise<void> {
  const db = getDb();
  console.log("[Seed] Seeding Neon Postgres from V1 config & data files...");

  // 1. Seed sources_meta + rss_feeds
  const rawSources = await readJsonIfExists<unknown>("config/sources.json");
  if (rawSources) {
    const sources = SourcesConfigSchema.parse(rawSources);
    for (const feed of sources.rssFeeds) {
      await db
        .insert(rssFeeds)
        .values({
          id: feed.id,
          name: feed.name,
          url: feed.url,
          type: feed.type,
          enabled: feed.enabled,
        })
        .onConflictDoNothing();
    }

    await db
      .insert(appConfig)
      .values({
        key: "sources_meta",
        value: {
          lookbackDays: sources.lookbackDays,
          topics: sources.topics,
          excludedTopics: sources.excludedTopics,
          hackerNews: sources.hackerNews,
        },
      })
      .onConflictDoNothing();

    console.log(`[Seed] Ensured ${sources.rssFeeds.length} RSS feeds and sources_meta.`);
  }

  // 2. Seed rubric
  const rawRubric = await readJsonIfExists<unknown>("config/rubric.json");
  if (rawRubric) {
    const rubric = RubricConfigSchema.parse(rawRubric);
    await db
      .insert(appConfig)
      .values({ key: "rubric", value: rubric })
      .onConflictDoNothing();
    console.log("[Seed] Ensured rubric config.");
  }

  // 3. Seed channels, schedule, email_design defaults (prefill recipient/chatId from .env)
  await db
    .insert(appConfig)
    .values({
      key: "channels",
      value: {
        gmail: {
          enabled: true,
          recipientEmail: process.env.NEWSLETTER_TO?.trim() || process.env.GMAIL_USER?.trim() || "",
        },
        telegram: {
          enabled: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
          chatId: process.env.TELEGRAM_CHAT_ID?.trim() || "",
          includeKeyTakeaways: DEFAULT_CHANNELS_CONFIG.telegram.includeKeyTakeaways,
        },
      },
    })
    .onConflictDoNothing();

  await db
    .insert(appConfig)
    .values({ key: "schedule", value: DEFAULT_SCHEDULE_CONFIG })
    .onConflictDoNothing();

  await db
    .insert(appConfig)
    .values({ key: "email_design", value: DEFAULT_EMAIL_DESIGN })
    .onConflictDoNothing();

  console.log("[Seed] Ensured channels, schedule, and email_design defaults.");

  // 4. Seed archive_entries
  const rawArchive = await readJsonIfExists<unknown>("data/archive.json");
  if (rawArchive) {
    const archive = ArchiveSchema.parse(rawArchive);
    for (const entry of archive.entries) {
      await db
        .insert(archiveEntries)
        .values({
          normalizedUrl: entry.normalizedUrl,
          originalUrl: entry.originalUrl,
          title: entry.title,
          sourceName: entry.sourceName,
          sentAt: new Date(entry.sentAt),
        })
        .onConflictDoNothing();
    }
    console.log(`[Seed] Ensured ${archive.entries.length} archive entries.`);
  }

  // 5. Seed historical telemetry runs from data/runs.jsonl
  let runsCount = 0;
  try {
    const rawRuns = await readFile(path.resolve(REPO_ROOT, "data/runs.jsonl"), "utf-8");
    for (const line of rawRuns.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const run = JSON.parse(trimmed) as RunTelemetryRecord;
      await db
        .insert(pipelineRuns)
        .values({
          runId: run.runId,
          startedAt: new Date(run.startedAt),
          finishedAt: new Date(run.finishedAt),
          mode: run.mode,
          status: run.status,
          errorMessage: run.errorMessage ?? null,
          model: run.model,
          langfuseTraceId: run.langfuseTraceId ?? null,
          counts: run.counts,
          stagesMs: run.stagesMs,
          llmCalls: run.llmCalls,
          totals: run.totals,
          pickedUrls: run.pickedUrls,
          digest: null,
        })
        .onConflictDoNothing();
      runsCount += 1;
    }
    console.log(`[Seed] Ensured ${runsCount} historical pipeline runs.`);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      throw error;
    }
  }

  console.log("[Seed] Done.");
}

seed().catch((error) => {
  console.error("[Seed] Failed:", error);
  process.exitCode = 1;
});
