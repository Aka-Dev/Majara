import {
  DEFAULT_STREAM_ID,
  type MajaraStreamSummary,
} from "@newsletter/core";
import {
  countArchiveEntries,
  getEffectiveConfig,
  getLatestDigest,
  listArchive,
  listMajaraStreams,
  listPipelineRunSummaries,
} from "@newsletter/db";
import { unstable_cache } from "next/cache";

export const CACHE_TAGS = {
  streams: "streams",
  config: "config",
  feeds: "feeds",
  runs: "runs",
  archive: "archive",
} as const;

export const getCachedStreams = unstable_cache(
  async (
    userId: string,
    isOwnerAdmin: boolean,
    userName?: string,
    userEmail?: string,
  ): Promise<MajaraStreamSummary[]> =>
    listMajaraStreams({ userId, isOwnerAdmin, userName, userEmail }),
  ["majara-streams"],
  {
    tags: [CACHE_TAGS.streams, CACHE_TAGS.config],
    revalidate: 300,
  },
);

export const getCachedEffectiveConfig = unstable_cache(
  async (streamId: string = DEFAULT_STREAM_ID) => getEffectiveConfig(streamId),
  ["effective-config"],
  {
    tags: [CACHE_TAGS.config, CACHE_TAGS.feeds, CACHE_TAGS.streams],
    revalidate: 300,
  },
);

export const getCachedArchiveEntries = unstable_cache(
  async (streamId: string = DEFAULT_STREAM_ID) => {
    const rows = await listArchive(undefined, streamId);
    return rows.map((row) => ({
      normalizedUrl: row.normalizedUrl,
      originalUrl: row.originalUrl,
      title: row.title,
      sourceName: row.sourceName,
      sentAt: row.sentAt.toISOString(),
    }));
  },
  ["archive-entries"],
  {
    tags: [CACHE_TAGS.archive],
    revalidate: 30,
  },
);

export const getCachedArchiveCount = unstable_cache(
  async (streamId: string = DEFAULT_STREAM_ID) => countArchiveEntries(streamId),
  ["archive-count"],
  {
    tags: [CACHE_TAGS.archive],
    revalidate: 30,
  },
);

export const getCachedPipelineRunSummaries = unstable_cache(
  async (limit = 20, streamId: string = DEFAULT_STREAM_ID) => {
    const rows = await listPipelineRunSummaries(limit, streamId);
    return rows.map((r) => ({
      runId: r.runId,
      startedAt: r.startedAt.toISOString(),
      mode: r.mode,
      status: r.status,
      model: r.model,
      langfuseTraceId: r.langfuseTraceId,
      totalTokens: r.totals.totalTokens,
      durationSec: (r.stagesMs.total ?? 0) / 1000,
      estimatedPaidTierUsd: r.totals.estimatedPaidTierUsd,
      finalPicks: r.counts.finalPicks,
      retryCount: r.totals.retryCount,
      errorMessage: r.errorMessage,
      hasDigest: Boolean(r.hasDigest),
    }));
  },
  ["pipeline-run-summaries"],
  {
    tags: [CACHE_TAGS.runs],
    revalidate: 30,
  },
);

export const getCachedLatestDigest = unstable_cache(
  async (streamId: string = DEFAULT_STREAM_ID) => getLatestDigest(streamId),
  ["latest-digest"],
  {
    tags: [CACHE_TAGS.runs],
    revalidate: 30,
  },
);
