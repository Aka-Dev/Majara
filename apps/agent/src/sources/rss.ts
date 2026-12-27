import {
  ResourceSchema,
  type Resource,
  type RssFeedConfig,
} from "@newsletter/core";
import Parser from "rss-parser";
import { fetchWithSafeRedirects, readResponseTextWithLimit } from "../scraper.js";
import { extractYouTubeVideoId } from "./youtube.js";

const MAX_SNIPPET_LENGTH = 800;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

const parser = new Parser({
  customFields: {
    item: [
      ["media:group", "mediaGroup"],
      ["yt:videoId", "ytVideoId"],
    ],
  },
});

function cleanSnippet(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return undefined;
  return cleaned.length > MAX_SNIPPET_LENGTH
    ? `${cleaned.slice(0, MAX_SNIPPET_LENGTH - 3)}...`
    : cleaned;
}

function extractYouTubeMediaDescription(item: Record<string, unknown>): string | undefined {
  const mediaGroup = item.mediaGroup as
    | { "media:description"?: string[] | string }
    | undefined;
  const desc = mediaGroup?.["media:description"];
  if (Array.isArray(desc) && typeof desc[0] === "string") return desc[0];
  if (typeof desc === "string") return desc;
  return undefined;
}

function extractGitHubRepoFromUrl(rawUrl: string): string | undefined {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase().replace(/^www\./, "") !== "github.com") return undefined;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  } catch {
    return undefined;
  }
  return undefined;
}

async function fetchSingleFeed(feed: RssFeedConfig, cutoffMs: number): Promise<Resource[]> {
  // SSRF defense: validate HTTPS, DNS, and every redirect hop + response byte cap
  const { response } = await fetchWithSafeRedirects(feed.url, {
    timeoutMs: REQUEST_TIMEOUT_MS,
    maxRedirects: 3,
    checkDns: true,
    fetchImpl: fetch,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const xml = await readResponseTextWithLimit(response, MAX_FEED_BYTES);
  const parsedFeed = await parser.parseString(xml);
  const resources: Resource[] = [];

  for (const item of parsedFeed.items) {
    const rawDate = item.isoDate ?? item.pubDate;
    if (!item.title || !item.link || !rawDate) {
      continue;
    }

    const publishedDate = new Date(rawDate);
    if (Number.isNaN(publishedDate.getTime()) || publishedDate.getTime() < cutoffMs) {
      continue;
    }

    const itemRecord = item as unknown as Record<string, unknown>;
    const rawId =
      item.guid ?? (typeof itemRecord.id === "string" ? itemRecord.id : undefined) ?? item.link;
    const ytDescription =
      feed.type === "youtube" ? extractYouTubeMediaDescription(itemRecord) : undefined;
    const snippet = cleanSnippet(
      ytDescription ?? item.contentSnippet ?? item.summary ?? item.content,
    );

    const sourceType =
      feed.type === "youtube"
        ? "youtube"
        : feed.type === "release"
          ? "release"
          : feed.type === "podcast"
            ? "podcast"
            : "article";

    const videoId =
      sourceType === "youtube"
        ? (typeof itemRecord.ytVideoId === "string" ? itemRecord.ytVideoId : undefined) ??
          extractYouTubeVideoId(item.link) ??
          undefined
        : undefined;

    const repoFullName =
      sourceType === "release" ? extractGitHubRepoFromUrl(feed.url) : undefined;
    const isPrerelease =
      sourceType === "release" && /\b(alpha|beta|rc|canary|nightly|next)\b/i.test(item.title);

    // Skip noisy canary/nightly pre-releases on GitHub Release feeds
    if (isPrerelease) {
      continue;
    }

    const parsed = ResourceSchema.safeParse({
      id: `${sourceType}-${feed.id}-${rawId}`,
      title: item.title.trim(),
      url: item.link.trim(),
      sourceName: feed.name,
      sourceType,
      publishedAt: publishedDate.toISOString(),
      snippet,
      ...(videoId || repoFullName
        ? {
            metadata: {
              ...(videoId ? { videoId } : {}),
              ...(repoFullName ? { repoFullName, releaseTag: item.title.trim() } : {}),
            },
          }
        : {}),
    });

    if (parsed.success) {
      resources.push(parsed.data);
    }
  }

  return resources;
}

export async function fetchRssFeeds(
  feeds: RssFeedConfig[],
  lookbackDays: number,
): Promise<Resource[]> {
  const enabledFeeds = feeds.filter((feed) => feed.enabled && feed.type !== "job_rss");
  const cutoffMs = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;

  const settled = await Promise.allSettled(
    enabledFeeds.map((feed) => fetchSingleFeed(feed, cutoffMs)),
  );

  const allResources: Resource[] = [];

  settled.forEach((result, index) => {
    const feed = enabledFeeds[index];
    if (result.status === "fulfilled") {
      allResources.push(...result.value);
    } else {
      const reason =
        result.reason instanceof Error ? result.reason.message : String(result.reason);
      console.warn(`[RSS] Failed to fetch "${feed?.name ?? "unknown"}": ${reason}`);
    }
  });

  return allResources;
}
