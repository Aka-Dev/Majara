import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderNewsletterHtml, SAMPLE_DIGEST } from "../render/email.js";
import { escapeTelegramHtml, renderTelegramMessages } from "../render/telegram.js";
import type { FinalNewsletterDigest } from "../schemas.js";

describe("renderNewsletterHtml", () => {
  it("applies custom design settings and escapes untrusted HTML", () => {
    const xssDigest: FinalNewsletterDigest = {
      ...SAMPLE_DIGEST,
      intro: '<script>alert("xss")</script> Safe intro',
    };

    const html = renderNewsletterHtml(xssDigest, {
      newsletterTitle: "My Custom Digest",
      subtitlePrefix: "Weekly Radar",
      accentColor: "#e11d48",
      showScores: false,
      showReadTime: false,
    });

    assert.equal(html.includes("My Custom Digest"), true);
    assert.equal(html.includes("Weekly Radar"), true);
    assert.equal(html.includes("#e11d48"), true);
    assert.equal(html.includes("<script>"), false);
    assert.equal(html.includes("&lt;script&gt;"), true);
    assert.equal(html.includes("Score 95/100"), false);
  });
});

describe("renderTelegramMessages", () => {
  it("escapes HTML special chars required by Telegram parse_mode", () => {
    assert.equal(escapeTelegramHtml("A < B & C > D"), "A &lt; B &amp; C &gt; D");
  });

  it("splits long digests into multiple messages below maxChunkLength", () => {
    const messages = renderTelegramMessages(SAMPLE_DIGEST, {
      newsletterTitle: "AI & Dev Weekly",
      includeKeyTakeaways: true,
      maxChunkLength: 900,
    });
    assert.ok(messages.length >= 2);
    for (const msg of messages) {
      assert.ok(msg.length <= 900, `Chunk exceeded 900 chars: ${msg.length}`);
    }
  });
});
