import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import {
  fetchWithSafeRedirects,
  readResponseTextWithLimit,
  resolveGitHubReleasesFeedUrl,
  resolveYouTubeFeedUrl,
} from "@newsletter/agent/sources";
import { NextResponse } from "next/server";
import Parser from "rss-parser";
import { z } from "zod";

const MAX_FEED_BYTES = 2 * 1024 * 1024; // 2 MB cap to protect serverless memory

const TestFeedBodySchema = z.object({
  url: z.string().trim().min(2),
  type: z.enum(["article", "podcast", "youtube", "release", "job_rss"]).optional(),
});

const parser = new Parser();

export async function POST(request: Request) {
  try {
    await requireOwnerApiSession();

    const body = await request.json();
    const parsed = TestFeedBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Please enter a valid feed URL, YouTube @handle, or GitHub owner/repo." },
        { status: 400 },
      );
    }

    let resolvedUrl = parsed.data.url;
    let suggestedName: string | null = null;

    if (parsed.data.type === "youtube") {
      const yt = await resolveYouTubeFeedUrl(parsed.data.url);
      resolvedUrl = yt.feedUrl;
    } else if (parsed.data.type === "release") {
      const gh = resolveGitHubReleasesFeedUrl(parsed.data.url);
      resolvedUrl = gh.feedUrl;
      suggestedName = `${gh.repoFullName} Releases`;
    }

    // SSRF defense: validate HTTPS, DNS, every redirect hop (max 3), and 2 MB body cap
    const { response, finalUrl } = await fetchWithSafeRedirects(resolvedUrl, {
      timeoutMs: 10_000,
      maxRedirects: 3,
      checkDns: true,
      fetchImpl: fetch,
    });

    if (!response.ok) {
      return NextResponse.json(
        { ok: false, error: `Feed returned HTTP ${response.status}` },
        { status: 400 },
      );
    }

    const xml = await readResponseTextWithLimit(response, MAX_FEED_BYTES);
    const feed = await parser.parseString(xml);
    const firstItem = feed.items[0];

    return NextResponse.json({
      ok: true,
      resolvedUrl: finalUrl.toString(),
      feedTitle: suggestedName ?? feed.title ?? finalUrl.hostname,
      itemCount: feed.items.length,
      latestTitle: firstItem?.title ?? null,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to test feed.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
