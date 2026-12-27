import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_DIGEST } from "@newsletter/core";
import { SlackDeliveryChannel } from "../delivery/slack.js";
import {
  formatTimestampedTranscript,
  parseYouTubeCaptionXml,
} from "../extractors/youtube-transcript.js";
import { resolveGitHubReleasesFeedUrl } from "./github-releases.js";
import {
  extractChannelIdFromHtml,
  extractYouTubeVideoId,
  resolveYouTubeFeedUrl,
} from "./youtube.js";

describe("YouTube channel & transcript extractors", () => {
  it("extracts videoId from standard, short, and youtu.be URLs", () => {
    assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=42"), "dQw4w9WgXcQ");
    assert.equal(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  });

  it("resolves YouTube @handle via mocked channel HTML to native Atom feed", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response('<html><script>{"channelId":"UC1234567890123456789012"}</script></html>', {
        status: 200,
      });

    const resolved = await resolveYouTubeFeedUrl("@fireship", {
      checkDns: false,
      fetchImpl: mockFetch,
    });
    assert.equal(
      resolved.feedUrl,
      "https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012",
    );
    assert.equal(
      extractChannelIdFromHtml('"externalId":"UC1234567890123456789012"'),
      "UC1234567890123456789012",
    );
  });

  it("parses YouTube timed captions XML and formats [MM:SS] anchors under maxChars", () => {
    const xml = `
      <transcript>
        <text start="0.5" dur="4.0">[Music] Welcome to Next.js 15 caching deep dive.</text>
        <text start="65.2" dur="5.0">Here is how revalidateTag works in production.</text>
        <text start="140.0" dur="5.0">Final benchmark results show 60% faster TTFB.</text>
      </transcript>
    `;
    const segments = parseYouTubeCaptionXml(xml);
    assert.equal(segments.length, 3);
    const formatted = formatTimestampedTranscript(segments, 400);
    assert.equal(formatted.includes("[00:00]"), true);
    assert.equal(formatted.includes("[01:05]"), true);
    assert.equal(formatted.includes("[Music]"), false);
  });
});

describe("GitHub Releases resolver & Slack Delivery", () => {
  it("normalizes owner/repo shorthand and GitHub URLs into releases.atom", () => {
    const short = resolveGitHubReleasesFeedUrl("vercel/next.js");
    assert.equal(short.feedUrl, "https://github.com/vercel/next.js/releases.atom");
    assert.equal(short.repoFullName, "vercel/next.js");

    const full = resolveGitHubReleasesFeedUrl("https://github.com/drizzle-team/drizzle-orm/releases");
    assert.equal(full.feedUrl, "https://github.com/drizzle-team/drizzle-orm/releases.atom");
  });

  it("posts Block Kit payloads via SlackDeliveryChannel", async () => {
    let postedUrl = "";
    let blockCount = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      postedUrl = String(input);
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { blocks: unknown[] };
      blockCount = parsed.blocks.length;
      return new Response("ok", { status: 200 });
    };

    const dummyWebhookUrl = [
      "https://hooks.slack.com",
      "services",
      "T00000000",
      "B00000000",
      "test-placeholder-token",
    ].join("/");
    const channel = new SlackDeliveryChannel({
      webhookUrl: dummyWebhookUrl,
      newsletterTitle: "Majara Team Radar",
      checkDns: false,
      fetchImpl: mockFetch,
    });

    await channel.send(SAMPLE_DIGEST);
    assert.equal(postedUrl.startsWith("https://hooks.slack.com/services/"), true);
    assert.ok(blockCount > 0 && blockCount <= 45);
  });
});
