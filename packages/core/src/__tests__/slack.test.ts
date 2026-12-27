import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_DIGEST } from "../render/email.js";
import { SAMPLE_JOB_DIGEST } from "../render/job-renderers.js";
import { escapeSlackMrkdwn, renderSlackDigestPayloads } from "../render/slack.js";
import { assertSafeSlackWebhookUrl, maskSlackWebhookUrl } from "../url.js";

describe("Slack security & Block Kit rendering", () => {
  it("strictly allows only https://hooks.slack.com/services/... webhook URLs", async () => {
    const dummyWebhookUrl = [
      "https://hooks.slack.com",
      "services",
      "T00000000",
      "B00000000",
      "test-placeholder-token",
    ].join("/");
    const valid = await assertSafeSlackWebhookUrl(dummyWebhookUrl, { checkDns: false });
    assert.equal(valid.hostname, "hooks.slack.com");

    await assert.rejects(
      () => assertSafeSlackWebhookUrl("https://evil.example.com/services/T/B/X", { checkDns: false }),
      /Only https:\/\/hooks\.slack\.com\/services/,
    );
    await assert.rejects(
      () => assertSafeSlackWebhookUrl("http://127.0.0.1/services/T/B/X", { checkDns: false }),
      /only https:/,
    );
  });

  it("masks webhook secrets safely for client UI", () => {
    const masked = maskSlackWebhookUrl(
      "https://hooks.slack.com/services/T123/B456/secretToken9876",
    );
    assert.equal(masked, "https://hooks.slack.com/services/****/****/****9876");
    assert.equal(masked?.includes("secretToken"), false);
  });

  it("escapes Slack mrkdwn special chars and builds payloads under 50 blocks", () => {
    assert.equal(escapeSlackMrkdwn("A < B & C > D"), "A &lt; B &amp; C &gt; D");

    const knowledgePayloads = renderSlackDigestPayloads(SAMPLE_DIGEST, {
      newsletterTitle: "Majara Team Radar",
    });
    assert.ok(knowledgePayloads.length >= 1);
    for (const payload of knowledgePayloads) {
      assert.ok(payload.blocks.length <= 45);
    }

    const jobPayloads = renderSlackDigestPayloads(SAMPLE_JOB_DIGEST, {
      newsletterTitle: "Morocco Jobs",
      includeArabic: true,
    });
    assert.ok(jobPayloads.length >= 1);
    assert.equal(JSON.stringify(jobPayloads).includes("Atlas FinTech Labs"), true);
  });
});
