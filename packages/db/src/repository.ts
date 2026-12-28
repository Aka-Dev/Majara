import {
  AvatarProfileSchema,
  CareerProfileSchema,
  ChannelsConfigSchema,
  CreateMajaraStreamInputSchema,
  DEFAULT_AVATAR_ID,
  DEFAULT_AVATAR_PROFILE,
  DEFAULT_CAREER_PROFILE,
  DEFAULT_CHANNELS_CONFIG,
  DEFAULT_EMAIL_DESIGN,
  DEFAULT_JOB_SOURCES_CONFIG,
  DEFAULT_LOCALIZATION_CONFIG,
  DEFAULT_SCHEDULE_CONFIG,
  DEFAULT_STREAM_ID,
  EmailDesignConfigSchema,
  JobSourcesConfigSchema,
  LocalizationConfigSchema,
  normalizeUrl,
  RubricConfigSchema,
  ScheduleConfigSchema,
  SourcesMetaSchema,
  type Archive,
  type AvatarProfile,
  type CareerProfile,
  type ChannelsConfig,
  type ChannelsConfigInput,
  type CreateMajaraStreamInput,
  type EmailDesignConfig,
  type JobSourcesConfig,
  type MajaraStreamSummary,
  type Resource,
  type RssFeedConfig,
  type RubricConfig,
  type RunTelemetryRecord,
  type ScheduleConfig,
  type ScheduleConfigInput,
  type SourcesConfig,
  type SourcesMeta,
  type StoredDigest,
  type StreamType,
} from "@newsletter/core";
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  DEFAULT_RUBRIC_CONFIG,
  DEFAULT_SOURCES_META,
  ensureDefaultMajaraStream,
} from "./backfill-v3-majara.js";
import { getDb } from "./client.js";
import {
  appConfig,
  archiveEntries,
  avatars,
  invitedUsers,
  majaraStreams,
  pickFeedback,
  pipelineRuns,
  rssFeeds,
  telegramLinkTokens,
} from "./schema.js";

export { DEFAULT_RUBRIC_CONFIG, DEFAULT_SOURCES_META, ensureDefaultMajaraStream };

const DEFAULT_JOBS_SOURCES_META: SourcesMeta = {
  lookbackDays: 3,
  topics: [
    "Full-Stack TypeScript / React / Next.js",
    "Software & AI Engineering (Morocco & Remote)",
    "Backend & Cloud Architecture",
  ],
  excludedTopics: [
    "Unpaid internships",
    "Non-technical sales or telemarketing roles",
  ],
  hackerNews: {
    enabled: false,
    endpoint: "topstories",
    maxItems: 20,
    minScore: 50,
  },
};

const DEFAULT_JOBS_RUBRIC: RubricConfig = {
  version: 1,
  triageTopN: 12,
  finalTopCount: 6,
  minScoreToInclude: 60,
  criteria: [
    {
      id: "stackMatch",
      name: "Tech Stack Match",
      weight: 35,
      description: "Alignment with core technical stack, architecture, and engineering skills.",
    },
    {
      id: "roleSeniority",
      name: "Role & Contract Fit",
      weight: 25,
      description: "Matches target seniority, responsibilities, and preferred contract type (CDI/Freelance).",
    },
    {
      id: "locationWorkMode",
      name: "City & Remote/Hybrid Fit",
      weight: 25,
      description: "Matches preferred Moroccan cities (Casablanca, Rabat, Tangier) or remote/hybrid flexibility.",
    },
    {
      id: "companySignal",
      name: "Company & Offer Quality",
      weight: 15,
      description: "Clear role scope, strong engineering culture, final-client/startup quality, and transparent expectations.",
    },
  ],
};

function parseOrFallback<T>(raw: unknown, schema: z.ZodType<T>, fallback: T): T {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

function slugifyStreamName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "majara"}-${suffix}`;
}

// =========================================================================
// Invite-Only Multi-User Allowlist & Tenant Provisioning (Phase 5)
// =========================================================================

export async function isEmailInvited(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const db = getDb();
  const rows = await db
    .select({ email: invitedUsers.email })
    .from(invitedUsers)
    .where(eq(invitedUsers.email, normalized))
    .limit(1);
  return rows.length > 0;
}

export async function listInvitedUsers() {
  const db = getDb();
  return db.select().from(invitedUsers).orderBy(desc(invitedUsers.createdAt));
}

export async function upsertInvitedUser(input: {
  email: string;
  invitedBy: string;
  maxStreams?: number;
  note?: string;
}): Promise<void> {
  const normalized = input.email.trim().toLowerCase();
  if (!normalized) throw new Error("Email is required.");
  const db = getDb();
  await db
    .insert(invitedUsers)
    .values({
      email: normalized,
      role: "member",
      invitedBy: input.invitedBy.trim().toLowerCase(),
      maxStreams: Math.max(1, Math.min(10, input.maxStreams ?? 3)),
      note: input.note?.trim() || null,
      createdAt: new Date(),
    })
    .onConflictDoUpdate({
      target: invitedUsers.email,
      set: {
        maxStreams: Math.max(1, Math.min(10, input.maxStreams ?? 3)),
        note: input.note?.trim() || null,
      },
    });
}

export async function removeInvitedUser(email: string): Promise<void> {
  const db = getDb();
  await db.delete(invitedUsers).where(eq(invitedUsers.email, email.trim().toLowerCase()));
}

export async function ensureUserStarterWorkspace(
  userId: string,
  userName: string,
  userEmail: string,
): Promise<void> {
  const db = getDb();
  const existing = await db
    .select({ id: majaraStreams.id })
    .from(majaraStreams)
    .where(eq(majaraStreams.userId, userId))
    .limit(1);
  if (existing.length > 0) return;

  const now = new Date();
  const avatarId = `avatar-${userId.slice(0, 16)}`;
  const streamId = `stream-${userId.slice(0, 16)}-main`;

  await db
    .insert(avatars)
    .values({
      id: avatarId,
      userId,
      name: `${userName}'s Scout`.slice(0, 60),
      roleAndBackground: "Personal AI curator configured on Majara.",
      currentFocus: "High-signal engineering articles, YouTube talks, and Moroccan tech jobs.",
      greenFlags: ["Practical deep dives", "Clear engineering lessons"],
      redFlags: ["Hype fluff", "Spam"],
      voiceMode: "scout",
      localizationConfig: DEFAULT_LOCALIZATION_CONFIG,
      learnedPreferences: [],
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  await db
    .insert(majaraStreams)
    .values({
      id: streamId,
      userId,
      avatarId,
      name: "My Majara Digest",
      streamType: "knowledge",
      enabled: true,
      sourcesMeta: DEFAULT_SOURCES_META,
      jobSources: null,
      rubric: DEFAULT_RUBRIC_CONFIG,
      channels: {
        resend: {
          enabled: true,
          recipientEmail: userEmail,
          fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || "",
          fromName: "Majara",
        },
        gmail: { enabled: false, recipientEmail: "" },
        telegram: { enabled: false, chatId: "", includeKeyTakeaways: true },
        slack: { enabled: false, includeArabic: false },
      },
      schedule: {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 5,
        daysOfWeek: [5],
        hour: 18,
        minute: 0,
        timezone: "Africa/Casablanca",
        lastScheduledRunAt: null,
      },
      emailDesign: DEFAULT_EMAIL_DESIGN,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

export async function assertStreamOwnership(
  streamId: string,
  userId: string,
  isOwnerAdmin: boolean,
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ id: majaraStreams.id, userId: majaraStreams.userId })
    .from(majaraStreams)
    .where(eq(majaraStreams.id, streamId))
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  if (isOwnerAdmin && (row.userId === null || row.userId === userId)) return true;
  return row.userId === userId;
}

export async function recordPickFeedback(input: {
  userId: string;
  streamId: string;
  avatarId: string;
  runId: string;
  resourceUrl: string;
  resourceTitle: string;
  vote: "up" | "down";
  note?: string;
}): Promise<void> {
  const db = getDb();
  const id = `fb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await db.insert(pickFeedback).values({
    id,
    userId: input.userId,
    streamId: input.streamId,
    avatarId: input.avatarId,
    runId: input.runId,
    resourceUrl: input.resourceUrl,
    resourceTitle: input.resourceTitle,
    vote: input.vote,
    note: input.note?.trim() || null,
    createdAt: new Date(),
  });

  const shortTitle = input.resourceTitle.slice(0, 80);
  const rule =
    input.vote === "up"
      ? `Boost content similar to: "${shortTitle}"${input.note ? ` (${input.note.slice(0, 60)})` : ""}`
      : `Down-rank content similar to: "${shortTitle}"${input.note ? ` (${input.note.slice(0, 60)})` : ""}`;
  await appendLearnedPreference(input.avatarId, rule);
}

export async function createTelegramLinkToken(
  userId: string,
  streamId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = `mj_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await db.insert(telegramLinkTokens).values({
    token,
    userId,
    streamId,
    expiresAt,
    createdAt: new Date(),
  });
  return { token, expiresAt };
}

// =========================================================================
// Majara Streams CRUD
// =========================================================================

export async function listMajaraStreams(
  userScope?: { userId: string; isOwnerAdmin: boolean; userName?: string; userEmail?: string },
): Promise<MajaraStreamSummary[]> {
  await ensureDefaultMajaraStream();
  const db = getDb();

  if (userScope && !userScope.isOwnerAdmin) {
    await ensureUserStarterWorkspace(
      userScope.userId,
      userScope.userName ?? "Member",
      userScope.userEmail ?? "",
    );
  }

  const baseQuery = db
    .select({
      id: majaraStreams.id,
      name: majaraStreams.name,
      streamType: majaraStreams.streamType,
      enabled: majaraStreams.enabled,
      avatarId: majaraStreams.avatarId,
      schedule: majaraStreams.schedule,
    })
    .from(majaraStreams);

  const rows = userScope
    ? userScope.isOwnerAdmin
      ? await baseQuery
          .where(or(eq(majaraStreams.userId, userScope.userId), isNull(majaraStreams.userId)))
          .orderBy(asc(majaraStreams.createdAt))
      : await baseQuery
          .where(eq(majaraStreams.userId, userScope.userId))
          .orderBy(asc(majaraStreams.createdAt))
    : await baseQuery.orderBy(asc(majaraStreams.createdAt));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    streamType: row.streamType,
    enabled: row.enabled,
    avatarId: row.avatarId,
    schedule: parseOrFallback(row.schedule, ScheduleConfigSchema, DEFAULT_SCHEDULE_CONFIG),
  }));
}

export async function listEnabledStreamsForScheduler(): Promise<MajaraStreamSummary[]> {
  const streams = await listMajaraStreams();
  return streams.filter((s) => s.enabled && s.schedule.enabled);
}

export async function getMajaraStreamRow(streamId: string = DEFAULT_STREAM_ID) {
  await ensureDefaultMajaraStream();
  const db = getDb();
  const rows = await db
    .select()
    .from(majaraStreams)
    .where(eq(majaraStreams.id, streamId))
    .limit(1);
  if (rows[0]) return rows[0];

  // Fall back gracefully to the first available stream if requested ID was deleted
  const fallbackRows = await db
    .select()
    .from(majaraStreams)
    .orderBy(asc(majaraStreams.createdAt))
    .limit(1);
  return fallbackRows[0] ?? null;
}

export async function createMajaraStream(
  input: CreateMajaraStreamInput,
  owner?: { userId?: string; isOwnerAdmin?: boolean; userEmail?: string },
): Promise<MajaraStreamSummary> {
  await ensureDefaultMajaraStream();
  const validated = CreateMajaraStreamInputSchema.parse(input);
  const db = getDb();

  if (owner?.userId && !owner.isOwnerAdmin) {
    const existing = await listMajaraStreams({
      userId: owner.userId,
      isOwnerAdmin: false,
      userEmail: owner.userEmail,
    });
    const invitedRow = owner.userEmail
      ? (
          await db
            .select({ maxStreams: invitedUsers.maxStreams })
            .from(invitedUsers)
            .where(eq(invitedUsers.email, owner.userEmail.trim().toLowerCase()))
            .limit(1)
        )[0]
      : undefined;
    const limit = invitedRow?.maxStreams ?? 3;
    if (existing.length >= limit) {
      throw new Error(`Stream limit reached (${limit} streams max for your invite tier).`);
    }
  }

  const now = new Date();
  const id = slugifyStreamName(validated.name);
  const isJobs = validated.streamType === "jobs";
  const avatarId =
    owner?.userId && !owner.isOwnerAdmin
      ? `avatar-${owner.userId.slice(0, 16)}`
      : DEFAULT_AVATAR_ID;

  const schedule: ScheduleConfig = isJobs
    ? {
        enabled: true,
        frequency: "daily",
        dayOfWeek: 1,
        daysOfWeek: [1],
        hour: 8,
        minute: 0,
        timezone: "Africa/Casablanca",
        lastScheduledRunAt: null,
      }
    : {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 5,
        daysOfWeek: [5],
        hour: 18,
        minute: 0,
        timezone: "Africa/Casablanca",
        lastScheduledRunAt: null,
      };

  const emailDesign: EmailDesignConfig = {
    newsletterTitle: validated.name,
    subtitlePrefix: isJobs ? "Daily Job Radar" : "Curated Digest",
    accentColor: isJobs ? "#059669" : "#4f46e5",
    showScores: true,
    showReadTime: !isJobs,
  };

  const channels: ChannelsConfig = {
    resend: {
      enabled: true,
      recipientEmail: process.env.NEWSLETTER_TO?.trim() || "",
      fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || "",
      fromName: validated.name.slice(0, 60),
    },
    gmail: {
      enabled: false,
      recipientEmail: "",
    },
    telegram: {
      enabled: false,
      chatId: "",
      includeKeyTakeaways: true,
    },
    slack: {
      enabled: false,
      includeArabic: false,
    },
  };

  await db.insert(majaraStreams).values({
    id,
    userId: owner?.userId ?? null,
    avatarId,
    name: validated.name,
    streamType: validated.streamType,
    enabled: true,
    sourcesMeta: isJobs ? DEFAULT_JOBS_SOURCES_META : DEFAULT_SOURCES_META,
    jobSources: isJobs ? DEFAULT_JOB_SOURCES_CONFIG : null,
    rubric: isJobs ? DEFAULT_JOBS_RUBRIC : DEFAULT_RUBRIC_CONFIG,
    channels,
    schedule,
    emailDesign,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    name: validated.name,
    streamType: validated.streamType,
    enabled: true,
    avatarId,
    schedule,
  };
}

export async function deleteMajaraStream(
  streamId: string,
  userScope?: { userId: string; isOwnerAdmin: boolean },
): Promise<void> {
  const streams = await listMajaraStreams(userScope);
  if (streams.length <= 1) {
    throw new Error("Cannot delete your only remaining Majara stream.");
  }
  if (userScope) {
    const allowed = await assertStreamOwnership(streamId, userScope.userId, userScope.isOwnerAdmin);
    if (!allowed) {
      throw new Error("Forbidden: you do not own this Majara stream.");
    }
  }
  const db = getDb();
  await Promise.all([
    db.delete(rssFeeds).where(eq(rssFeeds.streamId, streamId)),
    db.delete(archiveEntries).where(eq(archiveEntries.streamId, streamId)),
    db.delete(pipelineRuns).where(eq(pipelineRuns.streamId, streamId)),
  ]);
  await db.delete(majaraStreams).where(eq(majaraStreams.id, streamId));
}

// =========================================================================
// RSS Feeds CRUD (Stream-Scoped)
// =========================================================================

export async function listRssFeeds(streamId: string = DEFAULT_STREAM_ID) {
  const db = getDb();
  return db
    .select()
    .from(rssFeeds)
    .where(eq(rssFeeds.streamId, streamId))
    .orderBy(rssFeeds.name);
}

export async function upsertRssFeed(
  feed: RssFeedConfig,
  streamId: string = DEFAULT_STREAM_ID,
) {
  const db = getDb();
  const now = new Date();
  await db
    .insert(rssFeeds)
    .values({
      id: feed.id,
      streamId,
      name: feed.name,
      url: feed.url,
      type: feed.type,
      enabled: feed.enabled,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: rssFeeds.id,
      set: {
        streamId,
        name: feed.name,
        url: feed.url,
        type: feed.type,
        enabled: feed.enabled,
        updatedAt: now,
      },
    });
}

export async function deleteRssFeed(id: string, streamId: string = DEFAULT_STREAM_ID) {
  const db = getDb();
  await db
    .delete(rssFeeds)
    .where(and(eq(rssFeeds.id, id), eq(rssFeeds.streamId, streamId)));
}

export async function updateRssFeedHealth(id: string, status: string) {
  const db = getDb();
  await db
    .update(rssFeeds)
    .set({
      lastCheckedAt: new Date(),
      lastStatus: status,
      updatedAt: new Date(),
    })
    .where(eq(rssFeeds.id, id));
}

// =========================================================================
// Legacy App Config KV Helpers (retained for backward compatibility)
// =========================================================================

export async function getConfigValue<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
): Promise<T> {
  const db = getDb();
  const rows = await db.select().from(appConfig).where(eq(appConfig.key, key)).limit(1);
  const row = rows[0];
  if (!row) return fallback;
  const parsed = schema.safeParse(row.value);
  return parsed.success ? parsed.data : fallback;
}

export async function setConfigValue(key: string, value: unknown): Promise<void> {
  const db = getDb();
  const now = new Date();
  await db
    .insert(appConfig)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: appConfig.key,
      set: { value, updatedAt: now },
    });
}

// =========================================================================
// Stream-Scoped Effective Configuration
// =========================================================================

export interface EffectiveConfig {
  streamId: string;
  streamName: string;
  streamType: StreamType;
  avatarId: string;
  avatar: AvatarProfile;
  sources: SourcesConfig;
  sourcesMeta: SourcesMeta;
  jobSources: JobSourcesConfig;
  careerProfile: CareerProfile;
  rubric: RubricConfig;
  channels: ChannelsConfig;
  slackWebhookUrl: string | null;
  schedule: ScheduleConfig;
  emailDesign: EmailDesignConfig;
}

export async function getEffectiveConfig(
  streamId: string = DEFAULT_STREAM_ID,
): Promise<EffectiveConfig> {
  const streamRow = await getMajaraStreamRow(streamId);
  const resolvedStreamId = streamRow?.id ?? DEFAULT_STREAM_ID;
  const resolvedAvatarId = streamRow?.avatarId ?? DEFAULT_AVATAR_ID;
  const db = getDb();

  const [feeds, avatarRows] = await Promise.all([
    listRssFeeds(resolvedStreamId),
    db.select().from(avatars).where(eq(avatars.id, resolvedAvatarId)).limit(1),
  ]);

  const avatarRow = avatarRows[0];
  const avatar: AvatarProfile = avatarRow
    ? AvatarProfileSchema.parse({
        id: avatarRow.id,
        name: avatarRow.name,
        roleAndBackground: avatarRow.roleAndBackground,
        currentFocus: avatarRow.currentFocus,
        greenFlags: avatarRow.greenFlags ?? [],
        redFlags: avatarRow.redFlags ?? [],
        voiceMode: avatarRow.voiceMode ?? "scout",
        localization: parseOrFallback(
          avatarRow.localizationConfig,
          LocalizationConfigSchema,
          DEFAULT_LOCALIZATION_CONFIG,
        ),
        learnedPreferences: avatarRow.learnedPreferences ?? [],
      })
    : DEFAULT_AVATAR_PROFILE;

  const sourcesMeta = parseOrFallback(
    streamRow?.sourcesMeta,
    SourcesMetaSchema,
    DEFAULT_SOURCES_META,
  );
  const jobSources = parseOrFallback(
    streamRow?.jobSources,
    JobSourcesConfigSchema,
    DEFAULT_JOB_SOURCES_CONFIG,
  );
  const careerProfile = parseOrFallback(
    avatarRow?.careerProfile,
    CareerProfileSchema,
    DEFAULT_CAREER_PROFILE,
  );
  const rubric = parseOrFallback(streamRow?.rubric, RubricConfigSchema, DEFAULT_RUBRIC_CONFIG);
  const channels = parseOrFallback(
    streamRow?.channels,
    ChannelsConfigSchema,
    DEFAULT_CHANNELS_CONFIG,
  );
  const schedule = parseOrFallback(
    streamRow?.schedule,
    ScheduleConfigSchema,
    DEFAULT_SCHEDULE_CONFIG,
  );
  const emailDesign = parseOrFallback(
    streamRow?.emailDesign,
    EmailDesignConfigSchema,
    DEFAULT_EMAIL_DESIGN,
  );

  const sources: SourcesConfig = {
    version: 1,
    ...sourcesMeta,
    rssFeeds: feeds.map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url,
      type: f.type,
      enabled: f.enabled,
    })),
  };

  return {
    streamId: resolvedStreamId,
    streamName: streamRow?.name ?? "AI & Dev Digest",
    streamType: streamRow?.streamType ?? "knowledge",
    avatarId: resolvedAvatarId,
    avatar,
    sources,
    sourcesMeta,
    jobSources,
    careerProfile,
    rubric,
    channels,
    slackWebhookUrl: streamRow?.slackWebhookUrl ?? null,
    schedule,
    emailDesign,
  };
}

export async function saveSlackWebhookUrl(
  webhookUrl: string | null,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ slackWebhookUrl: webhookUrl?.trim() || null, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function saveAvatarProfile(profile: AvatarProfile): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = AvatarProfileSchema.parse(profile);
  const db = getDb();
  const now = new Date();
  await db
    .insert(avatars)
    .values({
      id: validated.id,
      name: validated.name,
      roleAndBackground: validated.roleAndBackground,
      currentFocus: validated.currentFocus,
      greenFlags: validated.greenFlags,
      redFlags: validated.redFlags,
      voiceMode: validated.voiceMode,
      localizationConfig: validated.localization,
      learnedPreferences: validated.learnedPreferences,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: avatars.id,
      set: {
        name: validated.name,
        roleAndBackground: validated.roleAndBackground,
        currentFocus: validated.currentFocus,
        greenFlags: validated.greenFlags,
        redFlags: validated.redFlags,
        voiceMode: validated.voiceMode,
        localizationConfig: validated.localization,
        learnedPreferences: validated.learnedPreferences,
        updatedAt: now,
      },
    });
}

export async function appendLearnedPreference(
  avatarId: string,
  preferenceRule: string,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const db = getDb();
  const rows = await db.select().from(avatars).where(eq(avatars.id, avatarId)).limit(1);
  const current = rows[0]?.learnedPreferences ?? [];
  const trimmed = preferenceRule.trim().slice(0, 180);
  if (!trimmed) return;
  const next = Array.from(new Set([trimmed, ...current])).slice(0, 20);
  await db
    .update(avatars)
    .set({ learnedPreferences: next, updatedAt: new Date() })
    .where(eq(avatars.id, avatarId));
}

export async function saveJobSources(
  jobSources: JobSourcesConfig,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = JobSourcesConfigSchema.parse(jobSources);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ jobSources: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function saveCareerProfile(
  profile: CareerProfile,
  avatarId: string = DEFAULT_AVATAR_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = CareerProfileSchema.parse(profile);
  const db = getDb();
  await db
    .update(avatars)
    .set({ careerProfile: validated, updatedAt: new Date() })
    .where(eq(avatars.id, avatarId));
}

export async function saveSourcesMeta(
  meta: SourcesMeta,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = SourcesMetaSchema.parse(meta);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ sourcesMeta: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function saveRubric(
  rubric: RubricConfig,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = RubricConfigSchema.parse(rubric);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ rubric: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function saveChannels(
  channels: ChannelsConfigInput,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = ChannelsConfigSchema.parse(channels);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ channels: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function saveSchedule(
  schedule: ScheduleConfigInput,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = ScheduleConfigSchema.parse(schedule);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ schedule: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

export async function markScheduledRun(
  isoTimestamp: string,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  const { schedule } = await getEffectiveConfig(streamId);
  await saveSchedule({ ...schedule, lastScheduledRunAt: isoTimestamp }, streamId);
}

export async function saveEmailDesign(
  design: EmailDesignConfig,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  await ensureDefaultMajaraStream();
  const validated = EmailDesignConfigSchema.parse(design);
  const db = getDb();
  await db
    .update(majaraStreams)
    .set({ emailDesign: validated, updatedAt: new Date() })
    .where(eq(majaraStreams.id, streamId));
}

// =========================================================================
// Deduplication Archive (Stream-Scoped)
// =========================================================================

export async function listArchive(search?: string, streamId: string = DEFAULT_STREAM_ID) {
  const db = getDb();
  const q = search?.trim();
  if (q) {
    const pattern = `%${q}%`;
    return db
      .select()
      .from(archiveEntries)
      .where(
        and(
          eq(archiveEntries.streamId, streamId),
          or(
            ilike(archiveEntries.title, pattern),
            ilike(archiveEntries.sourceName, pattern),
            ilike(archiveEntries.originalUrl, pattern),
          ),
        ),
      )
      .orderBy(desc(archiveEntries.sentAt));
  }

  return db
    .select()
    .from(archiveEntries)
    .where(eq(archiveEntries.streamId, streamId))
    .orderBy(desc(archiveEntries.sentAt));
}

export async function countArchiveEntries(streamId: string = DEFAULT_STREAM_ID): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ value: count() })
    .from(archiveEntries)
    .where(eq(archiveEntries.streamId, streamId));
  return Number(rows[0]?.value ?? 0);
}

export async function loadArchiveModel(streamId: string = DEFAULT_STREAM_ID): Promise<Archive> {
  const rows = await listArchive(undefined, streamId);
  return {
    version: 1,
    entries: rows.map((row) => ({
      normalizedUrl: row.normalizedUrl,
      originalUrl: row.originalUrl,
      title: row.title,
      sourceName: row.sourceName,
      sentAt: row.sentAt.toISOString(),
    })),
  };
}

export async function appendArchiveEntries(
  sentResources: Resource[],
  streamId: string = DEFAULT_STREAM_ID,
): Promise<number> {
  if (sentResources.length === 0) return 0;
  const db = getDb();
  const now = new Date();

  let inserted = 0;
  for (const item of sentResources) {
    const normalizedUrl = normalizeUrl(item.url);
    const result = await db
      .insert(archiveEntries)
      .values({
        streamId,
        normalizedUrl,
        originalUrl: item.url,
        title: item.title,
        sourceName: item.sourceName,
        sentAt: now,
      })
      .onConflictDoNothing()
      .returning({ normalizedUrl: archiveEntries.normalizedUrl });
    if (result.length > 0) inserted += 1;
  }

  return inserted;
}

export async function deleteArchiveEntry(
  normalizedUrl: string,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  const db = getDb();
  await db
    .delete(archiveEntries)
    .where(
      and(
        eq(archiveEntries.streamId, streamId),
        eq(archiveEntries.normalizedUrl, normalizedUrl),
      ),
    );
}

// =========================================================================
// Pipeline Runs & Telemetry History (Stream-Scoped)
// =========================================================================

export async function recordPipelineRun(
  record: RunTelemetryRecord,
  digest?: StoredDigest | null,
  streamId: string = DEFAULT_STREAM_ID,
): Promise<void> {
  const db = getDb();
  await db
    .insert(pipelineRuns)
    .values({
      runId: record.runId,
      streamId,
      startedAt: new Date(record.startedAt),
      finishedAt: new Date(record.finishedAt),
      mode: record.mode,
      status: record.status,
      errorMessage: record.errorMessage ?? null,
      model: record.model,
      langfuseTraceId: record.langfuseTraceId ?? null,
      counts: record.counts,
      stagesMs: record.stagesMs,
      llmCalls: record.llmCalls,
      totals: record.totals,
      pickedUrls: record.pickedUrls,
      digest: digest ?? null,
    })
    .onConflictDoNothing();
}

export async function listPipelineRuns(limit = 25, streamId: string = DEFAULT_STREAM_ID) {
  const db = getDb();
  return db
    .select()
    .from(pipelineRuns)
    .where(eq(pipelineRuns.streamId, streamId))
    .orderBy(desc(pipelineRuns.startedAt))
    .limit(limit);
}

export async function listPipelineRunSummaries(
  limit = 20,
  streamId: string = DEFAULT_STREAM_ID,
) {
  const db = getDb();
  return db
    .select({
      runId: pipelineRuns.runId,
      streamId: pipelineRuns.streamId,
      startedAt: pipelineRuns.startedAt,
      mode: pipelineRuns.mode,
      status: pipelineRuns.status,
      model: pipelineRuns.model,
      langfuseTraceId: pipelineRuns.langfuseTraceId,
      counts: pipelineRuns.counts,
      stagesMs: pipelineRuns.stagesMs,
      totals: pipelineRuns.totals,
      errorMessage: pipelineRuns.errorMessage,
      hasDigest: sql<boolean>`${pipelineRuns.digest} is not null`,
    })
    .from(pipelineRuns)
    .where(eq(pipelineRuns.streamId, streamId))
    .orderBy(desc(pipelineRuns.startedAt))
    .limit(limit);
}

export async function getPipelineRunDetail(runId: string) {
  const db = getDb();
  const rows = await db
    .select({
      runId: pipelineRuns.runId,
      streamId: pipelineRuns.streamId,
      startedAt: pipelineRuns.startedAt,
      finishedAt: pipelineRuns.finishedAt,
      mode: pipelineRuns.mode,
      status: pipelineRuns.status,
      model: pipelineRuns.model,
      langfuseTraceId: pipelineRuns.langfuseTraceId,
      counts: pipelineRuns.counts,
      stagesMs: pipelineRuns.stagesMs,
      totals: pipelineRuns.totals,
      pickedUrls: pipelineRuns.pickedUrls,
      errorMessage: pipelineRuns.errorMessage,
      digest: pipelineRuns.digest,
    })
    .from(pipelineRuns)
    .where(eq(pipelineRuns.runId, runId))
    .limit(1);
  return rows[0] ?? null;
}

export async function getLatestDigest(
  streamId: string = DEFAULT_STREAM_ID,
): Promise<StoredDigest | null> {
  const db = getDb();
  const rows = await db
    .select({ digest: pipelineRuns.digest })
    .from(pipelineRuns)
    .where(and(eq(pipelineRuns.streamId, streamId), isNotNull(pipelineRuns.digest)))
    .orderBy(desc(pipelineRuns.startedAt))
    .limit(1);
  return rows[0]?.digest ?? null;
}

export interface CooldownLeaseResult {
  acquired: boolean;
  waitSec: number;
}

/**
 * Atomic, distributed cooldown lease backed by Neon Postgres (`app_config`).
 * Eliminates TOCTOU race conditions when concurrent serverless requests arrive simultaneously.
 */
export async function acquireActionCooldownLease(
  leaseKey: string,
  cooldownMs: number,
): Promise<CooldownLeaseResult> {
  const db = getDb();
  const key = `lease:${leaseKey}`;
  const cooldownSec = Math.max(1, Math.ceil(cooldownMs / 1000));

  const acquiredRows = await db
    .insert(appConfig)
    .values({
      key,
      value: { cooldownMs },
      updatedAt: sql`now()`,
    })
    .onConflictDoUpdate({
      target: appConfig.key,
      set: {
        value: { cooldownMs },
        updatedAt: sql`now()`,
      },
      setWhere: sql`${appConfig.updatedAt} <= now() - (${cooldownSec} * interval '1 second')`,
    })
    .returning({ updatedAt: appConfig.updatedAt });

  if (acquiredRows.length > 0) {
    return { acquired: true, waitSec: 0 };
  }

  const existing = await db
    .select({ updatedAt: appConfig.updatedAt })
    .from(appConfig)
    .where(eq(appConfig.key, key))
    .limit(1);
  const elapsedMs = existing[0] ? Math.max(0, Date.now() - existing[0].updatedAt.getTime()) : 0;
  const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
  return { acquired: false, waitSec };
}
