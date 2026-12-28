import { z } from "zod";

export const JobMarketCodeSchema = z.enum(["MA", "FR", "REMOTE_EU", "GCC", "GLOBAL"]);
export type JobMarketCode = z.infer<typeof JobMarketCodeSchema>;

export const JobPostingMetaSchema = z.object({
  market: JobMarketCodeSchema.default("MA"),
  companyName: z.string().optional(),
  city: z.string().optional(),
  workMode: z.enum(["remote", "hybrid", "onsite", "unspecified"]).default("unspecified"),
  contractType: z.string().optional(),
  experienceLevel: z.string().optional(),
  employerType: z.enum(["final_client", "esn_ssii", "startup", "unknown"]).default("unknown"),
  salaryHint: z.string().optional(),
});

export type JobPostingMeta = z.infer<typeof JobPostingMetaSchema>;

export const ResourceMetadataSchema = z.object({
  videoId: z.string().optional(),
  durationSec: z.number().optional(),
  releaseTag: z.string().optional(),
  repoFullName: z.string().optional(),
  isPrerelease: z.boolean().optional(),
});

export type ResourceMetadata = z.infer<typeof ResourceMetadataSchema>;

/**
 * Unified data contract for every item entering our pipeline,
 * whether it came from Hacker News, RSS, Podcasts, YouTube, GitHub Releases, or Job Boards.
 * Normalizing at the boundary keeps every downstream stage source-agnostic.
 */
export const ResourceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  url: z.url(),
  sourceName: z.string().min(1),
  sourceType: z.enum(["hackernews", "article", "podcast", "youtube", "release", "job"]),
  publishedAt: z.string(), // ISO-8601 timestamp
  snippet: z.string().optional(),
  communityScore: z.number().optional(),
  commentsCount: z.number().optional(),
  jobMeta: JobPostingMetaSchema.optional(),
  metadata: ResourceMetadataSchema.optional(),
});

export type Resource = z.infer<typeof ResourceSchema>;

/**
 * Runtime-validated shape of a configured stream feed (RSS, Podcast, YouTube, GitHub Release, Job RSS).
 */
export const RssFeedConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.url(),
  type: z.enum(["article", "podcast", "youtube", "release", "job_rss"]),
  enabled: z.boolean(),
});

export type RssFeedConfig = z.infer<typeof RssFeedConfigSchema>;

/**
 * Hacker News source settings with server-side spend/safety caps.
 */
export const HackerNewsConfigSchema = z.object({
  enabled: z.boolean(),
  endpoint: z.enum(["topstories", "beststories", "newstories"]),
  maxItems: z.number().int().min(1).max(100),
  minScore: z.number().int().min(0).max(1000),
});

export type HackerNewsConfig = z.infer<typeof HackerNewsConfigSchema>;

/**
 * V2 split sources metadata stored in app_config ("sources_meta").
 */
export const SourcesMetaSchema = z.object({
  lookbackDays: z.number().int().min(1).max(30),
  topics: z.array(z.string().min(1)).min(1).max(30),
  excludedTopics: z.array(z.string().min(1)).max(30),
  hackerNews: HackerNewsConfigSchema,
});

export type SourcesMeta = z.infer<typeof SourcesMetaSchema>;

/**
 * Combined shape of V1 config/sources.json (and effective runtime sources config).
 */
export const SourcesConfigSchema = z.object({
  version: z.number().int().positive(),
  lookbackDays: z.number().int().min(1).max(30),
  topics: z.array(z.string().min(1)).min(1).max(30),
  excludedTopics: z.array(z.string().min(1)).max(30),
  hackerNews: HackerNewsConfigSchema,
  rssFeeds: z.array(RssFeedConfigSchema).max(50),
});

export type SourcesConfig = z.infer<typeof SourcesConfigSchema>;

/**
 * Runtime-validated shape of config/rubric.json with server-side bounds
 * and invariant check that criteria weights sum to 100.
 */
export const RubricCriterionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  weight: z.number().positive().max(100),
  description: z.string().min(1),
});

export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;

export const RubricConfigSchema = z
  .object({
    version: z.number().int().positive(),
    triageTopN: z.number().int().min(3).max(25),
    finalTopCount: z.number().int().min(1).max(10),
    minScoreToInclude: z.number().min(0).max(100),
    criteria: z.array(RubricCriterionSchema).min(1).max(10),
  })
  .refine(
    (rubric) => rubric.criteria.reduce((sum, c) => sum + c.weight, 0) === 100,
    { message: "Rubric criteria weights must sum to 100" },
  );

export type RubricConfig = z.infer<typeof RubricConfigSchema>;

export const DEFAULT_STREAM_ID = "default-stream";
export const DEFAULT_AVATAR_ID = "default-avatar";

export const StreamTypeSchema = z.enum(["knowledge", "jobs"]);
export type StreamType = z.infer<typeof StreamTypeSchema>;

export const ScheduleFrequencySchema = z.enum(["daily", "weekly", "custom_days"]);
export type ScheduleFrequency = z.infer<typeof ScheduleFrequencySchema>;

/**
 * V3 flexible schedule configuration supporting daily, weekly, and custom-day runs.
 * Backward-compatible with V2 objects that only provide dayOfWeek.
 */
export const SCHEDULE_MINUTE_STEPS = [0, 15, 30, 45] as const;

export const ScheduleConfigSchema = z
  .object({
    enabled: z.boolean(),
    frequency: ScheduleFrequencySchema.default("weekly"),
    dayOfWeek: z.number().int().min(0).max(6).default(5), // 0 = Sunday ... 5 = Friday ... 6 = Saturday
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59).default(0),
    timezone: z.string().min(1),
    lastScheduledRunAt: z.string().nullable().optional(),
  })
  .transform((val) => {
    const normalizedDays =
      val.daysOfWeek && val.daysOfWeek.length > 0
        ? Array.from(new Set(val.daysOfWeek)).sort((a, b) => a - b)
        : [val.dayOfWeek];
    const primaryDay = normalizedDays[0] ?? val.dayOfWeek;
    const normalizedMinute = Math.floor(val.minute / 15) * 15;
    return {
      ...val,
      minute: normalizedMinute,
      dayOfWeek: primaryDay,
      daysOfWeek: normalizedDays,
    };
  });

export type ScheduleConfig = z.output<typeof ScheduleConfigSchema>;
export type ScheduleConfigInput = z.input<typeof ScheduleConfigSchema>;

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  enabled: true,
  frequency: "weekly",
  dayOfWeek: 5, // Friday
  daysOfWeek: [5],
  hour: 18,
  minute: 0,
  timezone: "UTC",
  lastScheduledRunAt: null,
};

export const MajaraStreamSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  streamType: StreamTypeSchema,
  enabled: z.boolean(),
  avatarId: z.string().min(1),
  schedule: ScheduleConfigSchema,
});

export type MajaraStreamSummary = z.output<typeof MajaraStreamSummarySchema>;

export const CreateMajaraStreamInputSchema = z.object({
  name: z.string().trim().min(2, "Stream name must be at least 2 characters").max(60),
  streamType: StreamTypeSchema,
});

export type CreateMajaraStreamInput = z.infer<typeof CreateMajaraStreamInputSchema>;

/**
 * Validates a Telegram chat_id for Bot API sendMessage calls.
 * Returns an actionable error message if invalid, or null if valid.
 */
export function validateTelegramChatId(chatId: string, botToken?: string): string | null {
  const trimmed = chatId.trim();
  if (!trimmed) {
    return null;
  }

  const isNumericId = /^-?\d+$/.test(trimmed);
  const isChannelUsername = /^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(trimmed);

  if (trimmed.startsWith("@") && /bot$/i.test(trimmed)) {
    return `Telegram Chat ID "${trimmed}" looks like a bot username. Bots cannot message themselves — send /start to your bot and run "npm run agent:telegram-id" to get your numeric chat ID.`;
  }

  if (botToken) {
    const botId = botToken.trim().split(":")[0];
    if (botId && /^\d+$/.test(botId) && trimmed === botId) {
      return `Telegram Chat ID "${trimmed}" matches your bot's own ID. Send /start to your bot and run "npm run agent:telegram-id" to get your personal numeric chat ID.`;
    }
  }

  if (!isNumericId && !isChannelUsername) {
    return 'Invalid Telegram Chat ID. Use a numeric ID (e.g. 123456789 or -1001234567890) from "npm run agent:telegram-id", or a public channel @username.';
  }

  return null;
}

/**
 * V3 delivery channels configuration supporting Resend Email, Gmail SMTP, and Telegram Bot.
 * Resend defaults safely when parsing legacy V2 config objects.
 */
export const ResendChannelConfigSchema = z.object({
  enabled: z.boolean(),
  recipientEmail: z.email().or(z.literal("")),
  fromEmail: z.email().or(z.literal("")),
  fromName: z.string().max(60),
});

export const DEFAULT_RESEND_CHANNEL_CONFIG: z.infer<typeof ResendChannelConfigSchema> = {
  enabled: false,
  recipientEmail: "",
  fromEmail: "",
  fromName: "Majara",
};

export const SlackChannelConfigSchema = z.object({
  enabled: z.boolean(),
  includeArabic: z.boolean(),
});

export const DEFAULT_SLACK_CHANNEL_CONFIG: z.infer<typeof SlackChannelConfigSchema> = {
  enabled: false,
  includeArabic: false,
};

export const ChannelsConfigSchema = z.object({
  resend: ResendChannelConfigSchema.default(DEFAULT_RESEND_CHANNEL_CONFIG),
  gmail: z.object({
    enabled: z.boolean(),
    recipientEmail: z.email().or(z.literal("")),
  }),
  telegram: z.object({
    enabled: z.boolean(),
    chatId: z.string().superRefine((val, ctx) => {
      const error = validateTelegramChatId(val);
      if (error) {
        ctx.addIssue({
          code: "custom",
          message: error,
        });
      }
    }),
    includeKeyTakeaways: z.boolean(),
  }),
  slack: SlackChannelConfigSchema.default(DEFAULT_SLACK_CHANNEL_CONFIG),
});

export type ChannelsConfig = z.output<typeof ChannelsConfigSchema>;
export type ChannelsConfigInput = z.input<typeof ChannelsConfigSchema>;

export const DEFAULT_CHANNELS_CONFIG: ChannelsConfig = {
  resend: {
    enabled: true,
    recipientEmail: "",
    fromEmail: "",
    fromName: "Majara",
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
  slack: DEFAULT_SLACK_CHANNEL_CONFIG,
};

/**
 * V2 email template visual customization stored in app_config ("email_design").
 */
export const EmailDesignConfigSchema = z.object({
  newsletterTitle: z.string().min(1).max(80),
  subtitlePrefix: z.string().min(1).max(60),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color"),
  showScores: z.boolean(),
  showReadTime: z.boolean(),
});

export type EmailDesignConfig = z.infer<typeof EmailDesignConfigSchema>;

export const DEFAULT_EMAIL_DESIGN: EmailDesignConfig = {
  newsletterTitle: "Majara · ماجَرى",
  subtitlePrefix: "Curated Digest",
  accentColor: "#4f46e5",
  showScores: true,
  showReadTime: true,
};

/**
 * Runtime-validated shape of data/archive.json.
 * Stores normalized URLs of previously sent newsletter items to prevent duplicates.
 */
export const ArchiveEntrySchema = z.object({
  normalizedUrl: z.string().min(1),
  originalUrl: z.url(),
  title: z.string().min(1),
  sourceName: z.string().min(1),
  sentAt: z.string(), // ISO-8601 timestamp
});

export type ArchiveEntry = z.infer<typeof ArchiveEntrySchema>;

export const ArchiveSchema = z.object({
  version: z.number().int().positive(),
  entries: z.array(ArchiveEntrySchema),
});

export type Archive = z.infer<typeof ArchiveSchema>;

/**
 * Compact Structured Output schema returned by Gemini during Stage 1 Triage.
 * Optimizations:
 *  - Uses short integer batch index `i` instead of echoing long URL-based IDs.
 *  - Uses positional score array `s` matching rubric.criteria order instead of repeating criterionId keys.
 *  - Omits verbose free-text reasons for rejected items (Stage 2 writes the full summaries).
 * TypeScript maps `i` back to the real Resource and clamps/sums `s` deterministically.
 */
export function buildTriageResponseSchema(criteriaCount: number) {
  return z.object({
    e: z.array(
      z.object({
        i: z.number().int().describe("Exact integer index of the candidate in the batch"),
        s: z
          .array(z.number())
          .min(criteriaCount)
          .max(criteriaCount)
          .describe("Integer scores in exact rubric criteria order, each from 0 to its max weight"),
      }),
    ),
  });
}

export interface TriagedResource {
  resource: Resource;
  totalScore: number;
  criteriaScores: Record<string, number>;
  reason?: string;
}

export interface EnrichedCandidate extends TriagedResource {
  extractedText: string;
  extractionStatus: "full_text" | "fallback_snippet";
}

export const LocalizationConfigSchema = z.object({
  mode: z.enum(["original_only", "bilingual_bridge", "target_first"]).default("bilingual_bridge"),
  targetLanguage: z.enum(["ar", "fr", "en"]).default("ar"),
  preserveTechnicalTerms: z.boolean().default(true),
  telegramExpandableBlock: z.boolean().default(true),
});

export type LocalizationConfig = z.output<typeof LocalizationConfigSchema>;

export const DEFAULT_LOCALIZATION_CONFIG: LocalizationConfig = {
  mode: "bilingual_bridge",
  targetLanguage: "ar",
  preserveTechnicalTerms: true,
  telegramExpandableBlock: true,
};

export const AvatarProfileSchema = z.object({
  id: z.string().min(1).default(DEFAULT_AVATAR_ID),
  name: z.string().min(1).max(60),
  roleAndBackground: z.string().max(600).default(""),
  currentFocus: z.string().max(400).default(""),
  greenFlags: z.array(z.string().min(1)).max(15).default([]),
  redFlags: z.array(z.string().min(1)).max(15).default([]),
  voiceMode: z.enum(["scout", "owner_ghostwriter"]).default("scout"),
  localization: LocalizationConfigSchema.default(DEFAULT_LOCALIZATION_CONFIG),
  learnedPreferences: z.array(z.string().min(1)).max(20).default([]),
});

export type AvatarProfile = z.output<typeof AvatarProfileSchema>;

export const DEFAULT_AVATAR_PROFILE: AvatarProfile = {
  id: DEFAULT_AVATAR_ID,
  name: "Owner Scout",
  roleAndBackground:
    "Software & AI engineer curating high-signal technical reads, releases, and Moroccan/remote opportunities.",
  currentFocus:
    "AI agents, full-stack TypeScript/Next.js architecture, Postgres performance, and career growth.",
  greenFlags: [
    "Architecture deep dives",
    "Concrete benchmarks & post-mortems",
    "Production AI engineering",
  ],
  redFlags: ["Corporate PR fluff", "Generic top-10 AI lists", "Crypto hype"],
  voiceMode: "scout",
  localization: DEFAULT_LOCALIZATION_CONFIG,
  learnedPreferences: [],
};

export const LocalizedGlossaryItemSchema = z.object({
  term: z.string().describe("Original English/French technical term preserved intact"),
  explanation: z.string().describe("Clear plain-language explanation in target language"),
});

export const LocalizedPickBreakdownSchema = z.object({
  mentalModel: z
    .string()
    .describe(
      "Deep, natural explanation in target language unpacking how it works while keeping technical terms in English",
    ),
  scoutNote: z
    .string()
    .describe("One concise sentence connecting this pick to the Owner Avatar's role and current focus"),
  glossary: z
    .array(LocalizedGlossaryItemSchema)
    .max(3)
    .describe("0 to 3 challenging technical terms unpacked; empty array if none needed"),
});

export type LocalizedPickBreakdown = z.infer<typeof LocalizedPickBreakdownSchema>;

export const VideoTimestampSchema = z.object({
  label: z.string().describe("Short topic label for the moment in the video"),
  timeSec: z.number().int().min(0).describe("Timestamp offset in seconds"),
});

export type VideoTimestamp = z.infer<typeof VideoTimestampSchema>;

/**
 * Structured Output schema returned by Gemini during Stage 2 Deep Read & Summarization.
 */
export const NewsletterPickSchema = z.object({
  id: z.string().describe("Exact resource id copied verbatim from the input candidates"),
  finalScore: z
    .number()
    .describe("Refined integer score from 0 to 100 after reading the full article/notes"),
  category: z
    .string()
    .describe("Short 1-2 word topic badge, e.g. 'AI Agents', 'YouTube', 'Release', 'Web Infra'"),
  tldr: z
    .string()
    .describe("2-3 crisp, concrete sentences summarizing what the resource actually covers"),
  keyTakeaways: z
    .array(z.string())
    .min(2)
    .max(3)
    .describe("2 to 3 specific, actionable engineering takeaways grounded in the text"),
  whyItMatters: z
    .string()
    .describe("One sharp sentence explaining why a developer should care this week"),
  estimatedReadTime: z
    .string()
    .describe("Short estimate like '5 min read', '14 min watch', or 'Release notes'"),
  timestamps: z
    .array(VideoTimestampSchema)
    .max(4)
    .optional()
    .describe("For YouTube videos with transcript anchors only: up to 4 clickable key timestamps"),
  localized: LocalizedPickBreakdownSchema.optional(),
});

export const NewsletterDigestSchema = z.object({
  intro: z
    .string()
    .describe("2-sentence editor's intro highlighting the main theme across this week's picks"),
  picks: z
    .array(NewsletterPickSchema)
    .min(1)
    .describe("The final selected top picks, ordered from highest to lowest value"),
});

export type NewsletterPickOutput = z.infer<typeof NewsletterPickSchema>;
export type NewsletterDigestOutput = z.infer<typeof NewsletterDigestSchema>;

export interface FinalNewsletterPick extends NewsletterPickOutput {
  resource: Resource;
  triageScore: number;
}

export interface FinalNewsletterDigest {
  kind?: "knowledge";
  generatedAt: string;
  intro: string;
  picks: FinalNewsletterPick[];
}

// =========================================================================
// Phase 2: Moroccan Market Job Alerts & Career Profile Schemas
// =========================================================================

export const CareerProfileSchema = z.object({
  targetRoles: z.array(z.string().min(1)).max(15),
  coreSkills: z.array(z.string().min(1)).max(25),
  niceToHaveSkills: z.array(z.string().min(1)).max(20),
  seniorityLevels: z.array(z.string().min(1)).max(8),
  preferredCities: z.array(z.string().min(1)).max(15),
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).min(1),
  contractTypes: z.array(z.string().min(1)).max(8),
  employerPreference: z.enum(["any", "prefer_final_client", "prefer_startup"]),
  dealbreakers: z.array(z.string().min(1)).max(15),
});

export type CareerProfile = z.infer<typeof CareerProfileSchema>;

export const DEFAULT_CAREER_PROFILE: CareerProfile = {
  targetRoles: ["Full-Stack Engineer", "Senior Software Engineer", "AI Engineer"],
  coreSkills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL"],
  niceToHaveSkills: ["AI Agents / LLMs", "Python", "Docker", "Cloud (AWS/GCP/Vercel)"],
  seniorityLevels: ["Mid-Level", "Senior", "Tech Lead"],
  preferredCities: ["Casablanca", "Rabat", "Tanger", "Télétravail / Remote"],
  workModes: ["remote", "hybrid"],
  contractTypes: ["CDI", "Freelance"],
  employerPreference: "prefer_final_client",
  dealbreakers: ["Unpaid internship", "Non-technical sales or telemarketing"],
};

export const AtsBoardEntrySchema = z.object({
  provider: z.enum(["smartrecruiters", "greenhouse", "lever", "ashby"]),
  companyToken: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  enabled: z.boolean(),
});

export type AtsBoardEntry = z.infer<typeof AtsBoardEntrySchema>;

export const JobSourcesConfigSchema = z.object({
  market: JobMarketCodeSchema.default("MA"),
  keywords: z.array(z.string().min(1)).max(20),
  cities: z.array(z.string().min(1)).max(15),
  portals: z.object({
    rekruteMa: z.boolean(),
    emploiMa: z.boolean(),
    hnWhoIsHiring: z.boolean(),
  }),
  atsBoards: z.array(AtsBoardEntrySchema).max(30),
  maxPagesPerPortal: z.number().int().min(1).max(3).default(2),
});

export type JobSourcesConfig = z.output<typeof JobSourcesConfigSchema>;

export const DEFAULT_JOB_SOURCES_CONFIG: JobSourcesConfig = {
  market: "MA",
  keywords: ["Fullstack", "React", "Next.js", "TypeScript", "Node.js", "AI", "Développeur"],
  cities: ["Casablanca", "Rabat", "Tanger", "Remote"],
  portals: {
    rekruteMa: true,
    emploiMa: true,
    hnWhoIsHiring: false,
  },
  atsBoards: [
    { provider: "smartrecruiters", companyToken: "SQLI", label: "SQLI Morocco", enabled: true },
    { provider: "smartrecruiters", companyToken: "Devoteam", label: "Devoteam Morocco", enabled: true },
  ],
  maxPagesPerPortal: 2,
};

export const LocalizedJobFitSchema = z.object({
  summaryAr: z
    .string()
    .describe("Clear Arabic summary of the role and responsibilities keeping tech terms in English"),
  fitAndAdviceAr: z
    .string()
    .describe("1-2 sentences in Arabic explaining why it fits the owner and what to verify in interview"),
});

export type LocalizedJobFit = z.infer<typeof LocalizedJobFitSchema>;

export const JobDigestPickSchema = z.object({
  id: z.string().describe("Exact resource id copied verbatim from the input job candidates"),
  matchScore: z.number().describe("Refined integer match score from 0 to 100"),
  roleTitle: z.string().describe("Clean job title (original FR or EN)"),
  companyName: z.string().describe("Hiring company name or 'Confidential / Cabinet' if unspecified"),
  cityAndWorkMode: z.string().describe("e.g. 'Casablanca · Hybride' or 'Remote (Morocco)'"),
  contractType: z.string().describe("e.g. 'CDI', 'Freelance', or 'Not specified'"),
  employerTypeBadge: z
    .enum(["Client Final", "ESN / SSII", "Startup", "Recruiter / Unknown"])
    .describe("Best factual classification from the posting"),
  compensationHint: z
    .string()
    .describe("Explicit salary/rate from posting, or 'Not disclosed' — never invent figures"),
  matchedSkills: z.array(z.string()).max(6).describe("Candidate's matching skills explicitly mentioned"),
  watchouts: z.array(z.string()).max(4).describe("Potential gaps, missing details, or red flags"),
  whyItFitsYou: z.string().describe("1-2 concise sentences explaining why this role fits the owner"),
  localized: LocalizedJobFitSchema.optional(),
});

export const JobDigestSchema = z.object({
  intro: z.string().describe("2-sentence scout intro summarizing today's job market matches"),
  picks: z.array(JobDigestPickSchema).min(1).describe("Top matched job offers ordered best first"),
});

export type JobDigestPickOutput = z.infer<typeof JobDigestPickSchema>;
export type JobDigestOutput = z.infer<typeof JobDigestSchema>;

export interface FinalJobPick extends JobDigestPickOutput {
  resource: Resource;
  triageScore: number;
}

export interface FinalJobDigest {
  kind: "jobs";
  market: JobMarketCode;
  generatedAt: string;
  intro: string;
  picks: FinalJobPick[];
}

export type StoredDigest = FinalNewsletterDigest | FinalJobDigest;

export function isJobDigest(digest: StoredDigest): digest is FinalJobDigest {
  return digest.kind === "jobs";
}
