import type {
  CareerProfile,
  ChannelsConfig,
  EmailDesignConfig,
  JobSourcesConfig,
  LlmCallRecord,
  RssFeedConfig,
  RubricConfig,
  RunCounts,
  RunTelemetryRecord,
  ScheduleConfig,
  SourcesMeta,
  StoredDigest,
  StreamType,
} from "@newsletter/core";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const avatars = pgTable("avatars", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  roleAndBackground: text("role_and_background").notNull().default(""),
  currentFocus: text("current_focus").notNull().default(""),
  greenFlags: jsonb("green_flags").$type<string[]>().notNull().default([]),
  redFlags: jsonb("red_flags").$type<string[]>().notNull().default([]),
  careerProfile: jsonb("career_profile").$type<CareerProfile | null>(),
  voiceMode: text("voice_mode").$type<"scout" | "owner_ghostwriter">().notNull().default("scout"),
  localizationConfig: jsonb("localization_config").$type<Record<string, unknown>>().notNull().default({}),
  learnedPreferences: jsonb("learned_preferences").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const majaraStreams = pgTable("majara_streams", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  avatarId: text("avatar_id").notNull().default("default-avatar"),
  name: text("name").notNull(),
  streamType: text("stream_type").$type<StreamType>().notNull().default("knowledge"),
  enabled: boolean("enabled").notNull().default(true),
  sourcesMeta: jsonb("sources_meta").$type<SourcesMeta>().notNull(),
  jobSources: jsonb("job_sources").$type<JobSourcesConfig | null>(),
  rubric: jsonb("rubric").$type<RubricConfig>().notNull(),
  channels: jsonb("channels").$type<ChannelsConfig>().notNull(),
  slackWebhookUrl: text("slack_webhook_url"),
  schedule: jsonb("schedule").$type<ScheduleConfig>().notNull(),
  emailDesign: jsonb("email_design").$type<EmailDesignConfig>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const rssFeeds = pgTable(
  "rss_feeds",
  {
    id: text("id").primaryKey(),
    streamId: text("stream_id").notNull().default("default-stream"),
    name: text("name").notNull(),
    url: text("url").notNull(),
    type: text("type").$type<RssFeedConfig["type"]>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastStatus: text("last_status"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("rss_feeds_stream_url_unique").on(table.streamId, table.url)],
);

export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const archiveEntries = pgTable(
  "archive_entries",
  {
    streamId: text("stream_id").notNull().default("default-stream"),
    normalizedUrl: text("normalized_url").notNull(),
    originalUrl: text("original_url").notNull(),
    title: text("title").notNull(),
    sourceName: text("source_name").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.streamId, table.normalizedUrl] })],
);

export const pipelineRuns = pgTable(
  "pipeline_runs",
  {
    runId: text("run_id").primaryKey(),
    streamId: text("stream_id").notNull().default("default-stream"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    mode: text("mode").$type<RunTelemetryRecord["mode"]>().notNull(),
    status: text("status").$type<RunTelemetryRecord["status"]>().notNull(),
    errorMessage: text("error_message"),
    model: text("model").notNull(),
    langfuseTraceId: text("langfuse_trace_id"),
    counts: jsonb("counts").$type<RunCounts>().notNull(),
    stagesMs: jsonb("stages_ms").$type<Record<string, number>>().notNull(),
    llmCalls: jsonb("llm_calls").$type<LlmCallRecord[]>().notNull(),
    totals: jsonb("totals").$type<RunTelemetryRecord["totals"]>().notNull(),
    pickedUrls: jsonb("picked_urls").$type<string[]>().notNull(),
    digest: jsonb("digest").$type<StoredDigest | null>(),
  },
  (table) => [index("pipeline_runs_stream_started_idx").on(table.streamId, table.startedAt)],
);

export const invitedUsers = pgTable("invited_users", {
  email: text("email").primaryKey(),
  role: text("role").$type<"owner" | "member">().notNull().default("member"),
  invitedBy: text("invited_by").notNull(),
  maxStreams: integer("max_streams").notNull().default(3),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const telegramLinkTokens = pgTable("telegram_link_tokens", {
  token: text("token").primaryKey(),
  userId: text("user_id").notNull(),
  streamId: text("stream_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pickFeedback = pgTable(
  "pick_feedback",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    streamId: text("stream_id").notNull(),
    avatarId: text("avatar_id").notNull(),
    runId: text("run_id").notNull(),
    resourceUrl: text("resource_url").notNull(),
    resourceTitle: text("resource_title").notNull(),
    vote: text("vote").$type<"up" | "down">().notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("pick_feedback_user_created_idx").on(table.userId, table.createdAt)],
);

// =========================================================================
// Better Auth PostgreSQL tables
// =========================================================================

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().notNull(),
});
