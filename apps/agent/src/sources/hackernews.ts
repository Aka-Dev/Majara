import { ResourceSchema, type Resource, type SourcesConfig } from "@newsletter/core";

const HN_API_BASE = "https://hacker-news.firebaseio.com/v0";
const REQUEST_TIMEOUT_MS = 10_000;

interface HackerNewsItem {
  id: number;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  time?: number; // Unix timestamp in seconds
  type?: string;
  dead?: boolean;
  deleted?: boolean;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  return (await response.json()) as T;
}

export async function fetchHackerNews(
  config: SourcesConfig["hackerNews"],
  lookbackDays: number,
): Promise<Resource[]> {
  if (!config.enabled) {
    return [];
  }

  const cutoffMs = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;

  let storyIds: number[];
  try {
    storyIds = await fetchJson<number[]>(`${HN_API_BASE}/${config.endpoint}.json`);
  } catch (error) {
    console.warn(`[Hacker News] Failed to fetch ${config.endpoint}:`, error);
    return [];
  }

  const targetIds = storyIds.slice(0, config.maxItems);

  const settled = await Promise.allSettled(
    targetIds.map((id) => fetchJson<HackerNewsItem | null>(`${HN_API_BASE}/item/${id}.json`)),
  );

  const resources: Resource[] = [];

  for (const result of settled) {
    if (result.status !== "fulfilled" || !result.value) {
      continue;
    }

    const item = result.value;

    if (item.dead || item.deleted || !item.title || !item.url || !item.time) {
      continue;
    }

    const score = item.score ?? 0;
    const publishedMs = item.time * 1000;

    if (score < config.minScore || publishedMs < cutoffMs) {
      continue;
    }

    const parsed = ResourceSchema.safeParse({
      id: `hn-${item.id}`,
      title: item.title.trim(),
      url: item.url,
      sourceName: "Hacker News",
      sourceType: "hackernews",
      publishedAt: new Date(publishedMs).toISOString(),
      communityScore: score,
      commentsCount: item.descendants ?? 0,
    });

    if (parsed.success) {
      resources.push(parsed.data);
    }
  }

  return resources;
}
