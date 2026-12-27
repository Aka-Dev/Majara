import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TriagedResource } from "@newsletter/core";
import {
  extractArticles,
  fetchWithSafeRedirects,
  readResponseTextWithLimit,
} from "./scraper.js";

describe("fetchWithSafeRedirects", () => {
  it("blocks redirect hops targeting internal or private hosts", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      });

    await assert.rejects(
      () =>
        fetchWithSafeRedirects("https://example.com/article", {
          timeoutMs: 2_000,
          maxRedirects: 3,
          checkDns: false,
          fetchImpl: mockFetch,
        }),
      /Blocked URL protocol|Blocked private/i,
    );
  });

  it("blocks excessive redirect loops beyond maxRedirects", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://example.com/loop" },
      });

    await assert.rejects(
      () =>
        fetchWithSafeRedirects("https://example.com/start", {
          timeoutMs: 2_000,
          maxRedirects: 2,
          checkDns: false,
          fetchImpl: mockFetch,
        }),
      /Exceeded maximum redirects/i,
    );
  });

  it("follows safe https redirects and returns final response", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async (input) => {
      calls += 1;
      const url = String(input);
      if (url.includes("/old")) {
        return new Response(null, {
          status: 301,
          headers: { location: "/new" },
        });
      }
      return new Response("<html><body><p>ok</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    };

    const { response, finalUrl } = await fetchWithSafeRedirects("https://example.com/old", {
      timeoutMs: 2_000,
      maxRedirects: 3,
      checkDns: false,
      fetchImpl: mockFetch,
    });
    assert.equal(calls, 2);
    assert.equal(response.status, 200);
    assert.equal(finalUrl.toString(), "https://example.com/new");
  });
});

describe("readResponseTextWithLimit", () => {
  it("rejects responses exceeding maxBytes via content-length or streaming", async () => {
    const oversizedHeader = new Response("small", {
      headers: { "content-length": "5000" },
    });
    await assert.rejects(
      () => readResponseTextWithLimit(oversizedHeader, 1024),
      /Response too large/i,
    );

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("a".repeat(800)));
        controller.enqueue(new TextEncoder().encode("b".repeat(800)));
        controller.close();
      },
    });
    const oversizedStream = new Response(stream);
    await assert.rejects(
      () => readResponseTextWithLimit(oversizedStream, 1024),
      /exceeded 1024 bytes/i,
    );
  });

  it("falls back to snippet in extractArticles when body exceeds cap", async () => {
    const candidate: TriagedResource = {
      resource: {
        id: "r-1",
        title: "Huge Page",
        url: "https://example.com/huge",
        sourceName: "Example",
        sourceType: "article",
        publishedAt: "2026-12-26T00:00:00.000Z",
        snippet: "Fallback snippet content",
      },
      totalScore: 85,
      criteriaScores: { relevance: 30 },
    };

    const mockFetch: typeof fetch = async () =>
      new Response("x".repeat(2048), {
        status: 200,
        headers: { "content-type": "text/html" },
      });

    const [enriched] = await extractArticles([candidate], {
      checkDns: false,
      maxHtmlBytes: 512,
      fetchImpl: mockFetch,
    });
    assert.equal(enriched?.extractionStatus, "fallback_snippet");
    assert.equal(enriched?.extractedText, "Fallback snippet content");
  });
});
