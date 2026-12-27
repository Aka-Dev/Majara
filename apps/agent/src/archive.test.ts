import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Archive, Resource } from "@newsletter/core";
import { deduplicateResources } from "./archive.js";

describe("deduplicateResources", () => {
  const baseDate = "2026-12-24T12:00:00.000Z";

  it("filters out archived URLs even when tracking params differ", () => {
    const archive: Archive = {
      version: 1,
      entries: [
        {
          normalizedUrl: "https://react.dev/blog/2026/compiler",
          originalUrl: "https://react.dev/blog/2026/compiler",
          title: "React Compiler",
          sourceName: "React Official Blog",
          sentAt: baseDate,
        },
      ],
    };

    const incoming: Resource[] = [
      {
        id: "hn-1",
        title: "React Compiler",
        url: "https://www.react.dev/blog/2026/compiler/?utm_source=hn",
        sourceName: "Hacker News",
        sourceType: "hackernews",
        publishedAt: baseDate,
        communityScore: 450,
      },
      {
        id: "rss-1",
        title: "Fresh Article",
        url: "https://vercel.com/blog/fresh",
        sourceName: "Vercel Blog",
        sourceType: "article",
        publishedAt: baseDate,
      },
    ];

    const result = deduplicateResources(incoming, archive);
    assert.equal(result.removedArchivedCount, 1);
    assert.equal(result.fresh.length, 1);
    assert.equal(result.fresh[0]?.id, "rss-1");
  });

  it("merges intra-run duplicates so RSS snippet and HN score are both preserved", () => {
    const archive: Archive = { version: 1, entries: [] };
    const incoming: Resource[] = [
      {
        id: "rss-vercel-1",
        title: "Next.js 16 Architecture",
        url: "https://vercel.com/blog/nextjs-16/",
        sourceName: "Vercel Blog",
        sourceType: "article",
        publishedAt: baseDate,
        snippet: "Deep dive into the new caching model.",
      },
      {
        id: "hn-99",
        title: "Next.js 16 Architecture",
        url: "https://www.vercel.com/blog/nextjs-16?ref=hn",
        sourceName: "Hacker News",
        sourceType: "hackernews",
        publishedAt: baseDate,
        communityScore: 620,
        commentsCount: 210,
      },
    ];

    const result = deduplicateResources(incoming, archive);
    assert.equal(result.mergedIntraRunCount, 1);
    assert.equal(result.fresh.length, 1);
    assert.equal(result.fresh[0]?.snippet, "Deep dive into the new caching model.");
    assert.equal(result.fresh[0]?.communityScore, 620);
    assert.equal(result.fresh[0]?.commentsCount, 210);
  });
});
