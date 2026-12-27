import {
  ChannelsConfigSchema,
  DEFAULT_AVATAR_ID,
  DEFAULT_CHANNELS_CONFIG,
  DEFAULT_EMAIL_DESIGN,
  DEFAULT_SCHEDULE_CONFIG,
  DEFAULT_STREAM_ID,
  EmailDesignConfigSchema,
  RubricConfigSchema,
  ScheduleConfigSchema,
  SourcesMetaSchema,
  type RubricConfig,
  type SourcesMeta,
} from "@newsletter/core";
import { count, eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "./client.js";
import { appConfig, avatars, majaraStreams } from "./schema.js";

export const DEFAULT_SOURCES_META: SourcesMeta = {
  lookbackDays: 7,
  topics: [
    "AI Agents & LLM Engineering",
    "React & Frontend Architecture",
    "Next.js, Vercel & Modern Web Infrastructure",
    "TypeScript & Developer Tooling",
    "Software Engineering Post-Mortems & Patterns",
  ],
  excludedTopics: [
    "Crypto / Web3 hype",
    "Generic corporate PR announcements",
    "Hiring posts / Show HN spam without technical substance",
  ],
  hackerNews: {
    enabled: true,
    endpoint: "topstories",
    maxItems: 40,
    minScore: 80,
  },
};

export const DEFAULT_RUBRIC_CONFIG: RubricConfig = {
  version: 1,
  triageTopN: 10,
  finalTopCount: 5,
  minScoreToInclude: 65,
  criteria: [
    {
      id: "relevance",
      name: "Topic Relevance",
      weight: 35,
      description:
        "Directly covers the target topics (AI Agents/LLMs, React, Next.js/Vercel, TypeScript, core engineering patterns).",
    },
    {
      id: "depth",
      name: "Depth & Actionability",
      weight: 35,
      description:
        "Provides concrete engineering patterns, architecture breakdowns, benchmarks, or post-mortems. Penalize shallow listicles, hype, or pure marketing fluff.",
    },
    {
      id: "novelty",
      name: "Novelty & Signal",
      weight: 20,
      description:
        "Introduces a notable release, new paradigm, or demonstrates strong community engagement (e.g., high Hacker News points/discussion).",
    },
    {
      id: "sourceQuality",
      name: "Source Quality",
      weight: 10,
      description:
        "Primary source (official engineering blog, original author deep-dive, or substantive podcast) over secondary news rewrites.",
    },
  ],
};

function parseConfigRow<T>(
  map: Map<string, unknown>,
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
): T {
  const raw = map.get(key);
  if (raw === undefined) return fallback;
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

/**
 * Idempotent V2 -> V3 Majara migration backfill.
 * Seeds the default Avatar and migrates existing `app_config` settings into `default-stream`
 * when `majara_streams` is empty, preserving 100% of existing V2 configuration.
 */
export async function ensureDefaultMajaraStream(): Promise<void> {
  const db = getDb();

  const existingCountRows = await db.select({ value: count() }).from(majaraStreams);
  if (Number(existingCountRows[0]?.value ?? 0) > 0) {
    return;
  }

  const now = new Date();

  // 1. Ensure default Avatar exists
  await db
    .insert(avatars)
    .values({
      id: DEFAULT_AVATAR_ID,
      name: "Owner Scout",
      roleAndBackground: "Software & AI engineer curating high-signal technical reads and opportunities.",
      currentFocus: "AI agents, full-stack TypeScript/Next.js architecture, and Moroccan/remote tech opportunities.",
      greenFlags: ["Architecture deep dives", "Real benchmarks & post-mortems", "Production AI engineering"],
      redFlags: ["Corporate PR fluff", "Generic top-10 tool lists", "Crypto hype"],
      voiceMode: "scout",
      localizationConfig: {
        mode: "bilingual_bridge",
        targetLanguage: "ar",
        preserveTechnicalTerms: true,
        telegramExpandableBlock: true,
      },
      learnedPreferences: [],
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  // 2. Read legacy V2 app_config rows (if any) and backfill into default-stream
  const legacyRows = await db.select().from(appConfig);
  const configMap = new Map(legacyRows.map((row) => [row.key, row.value]));

  const sourcesMeta = parseConfigRow(configMap, "sources_meta", SourcesMetaSchema, DEFAULT_SOURCES_META);
  const rubric = parseConfigRow(configMap, "rubric", RubricConfigSchema, DEFAULT_RUBRIC_CONFIG);
  const channels = parseConfigRow(configMap, "channels", ChannelsConfigSchema, DEFAULT_CHANNELS_CONFIG);
  const schedule = parseConfigRow(configMap, "schedule", ScheduleConfigSchema, DEFAULT_SCHEDULE_CONFIG);
  const emailDesign = parseConfigRow(configMap, "email_design", EmailDesignConfigSchema, DEFAULT_EMAIL_DESIGN);

  // Check again by ID with onConflictDoNothing for concurrency safety
  await db
    .insert(majaraStreams)
    .values({
      id: DEFAULT_STREAM_ID,
      avatarId: DEFAULT_AVATAR_ID,
      name: "AI & Dev Digest",
      streamType: "knowledge",
      enabled: true,
      sourcesMeta,
      rubric,
      channels,
      schedule,
      emailDesign,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

export async function ensureStreamExists(streamId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ id: majaraStreams.id })
    .from(majaraStreams)
    .where(eq(majaraStreams.id, streamId))
    .limit(1);
  return rows.length > 0;
}
