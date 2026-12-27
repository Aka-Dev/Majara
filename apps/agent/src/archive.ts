import { normalizeUrl, type Archive, type Resource } from "@newsletter/core";

export interface DeduplicationResult {
  fresh: Resource[];
  removedArchivedCount: number;
  mergedIntraRunCount: number;
}

/**
 * Filters out resources already sent in previous newsletters AND merges duplicates
 * that appear in multiple sources during the same run.
 */
export function deduplicateResources(
  resources: Resource[],
  archive: Archive,
): DeduplicationResult {
  const archivedUrls = new Set(archive.entries.map((entry) => entry.normalizedUrl));
  const seenInRun = new Map<string, Resource>();

  let removedArchivedCount = 0;
  let mergedIntraRunCount = 0;

  for (const item of resources) {
    const key = normalizeUrl(item.url);

    if (archivedUrls.has(key)) {
      removedArchivedCount += 1;
      continue;
    }

    const existing = seenInRun.get(key);
    if (!existing) {
      seenInRun.set(key, item);
      continue;
    }

    mergedIntraRunCount += 1;
    seenInRun.set(key, {
      ...existing,
      snippet: existing.snippet ?? item.snippet,
      communityScore: Math.max(existing.communityScore ?? 0, item.communityScore ?? 0) || undefined,
      commentsCount: Math.max(existing.commentsCount ?? 0, item.commentsCount ?? 0) || undefined,
    });
  }

  return {
    fresh: Array.from(seenInRun.values()),
    removedArchivedCount,
    mergedIntraRunCount,
  };
}
