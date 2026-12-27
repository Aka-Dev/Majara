import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { resolveGitHubReleasesFeedUrl, resolveYouTubeFeedUrl } from "@newsletter/agent/sources";
import { assertSafeExternalUrl } from "@newsletter/core";
import { NextResponse } from "next/server";
import Parser from "rss-parser";
import { z } from "zod";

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

    // SSRF guard: enforce HTTPS & reject internal/private/metadata IPs (with DNS check)
    const safeUrl = await assertSafeExternalUrl(resolvedUrl, { checkDns: true });

    const response = await fetch(safeUrl, {
      signal: AbortSignal.timeout(10_000),
      redirect: "manual",
      headers: {
        "User-Agent": "majara-feed-tester/0.3",
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { ok: false, error: `Feed returned HTTP ${response.status}` },
        { status: 400 },
      );
    }

    const xml = await response.text();
    const feed = await parser.parseString(xml);
    const firstItem = feed.items[0];

    return NextResponse.json({
      ok: true,
      resolvedUrl,
      feedTitle: suggestedName ?? feed.title ?? safeUrl.hostname,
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
