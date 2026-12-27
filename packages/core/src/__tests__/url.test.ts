import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertSafeExternalUrl, isPrivateOrReservedIp, normalizeUrl } from "../url.js";

describe("normalizeUrl", () => {
  it("strips tracking params, www., fragments, and trailing slashes", () => {
    const a = normalizeUrl(
      "https://www.Vercel.com/blog/ai-sdk/?utm_source=hn&utm_medium=social#comments",
    );
    const b = normalizeUrl("https://vercel.com/blog/ai-sdk");
    assert.equal(a, b);
    assert.equal(a, "https://vercel.com/blog/ai-sdk");
  });

  it("preserves meaningful query params and normalizes their order", () => {
    const a = normalizeUrl("https://youtube.com/watch?t=42&v=abc123&si=trackme");
    const b = normalizeUrl("https://www.youtube.com/watch?v=abc123&t=42");
    assert.equal(a, b);
    assert.equal(a, "https://youtube.com/watch?t=42&v=abc123");
  });
});

describe("isPrivateOrReservedIp", () => {
  it("identifies loopback, private, metadata, and reserved IPs", () => {
    assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("10.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("172.16.0.5"), true);
    assert.equal(isPrivateOrReservedIp("192.168.1.1"), true);
    assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
    assert.equal(isPrivateOrReservedIp("::1"), true);
    assert.equal(isPrivateOrReservedIp("fc00::1"), true);
    assert.equal(isPrivateOrReservedIp("fe80::1"), true);
    assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
  });
});

describe("assertSafeExternalUrl", () => {
  it("allows valid https external URLs", async () => {
    const url = await assertSafeExternalUrl("https://react.dev/rss.xml");
    assert.equal(url.hostname, "react.dev");
  });

  it("blocks non-https schemes and internal hosts/IPs", async () => {
    const blocked = [
      "http://react.dev/rss.xml",
      "https://localhost/feed.xml",
      "https://127.0.0.1/feed.xml",
      "https://10.0.0.1/feed.xml",
      "https://172.16.0.5/feed.xml",
      "https://192.168.1.1/feed.xml",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/feed.xml",
      "https://internal.service.local/rss",
      "https://metadata.internal/rss",
    ];

    for (const target of blocked) {
      await assert.rejects(() => assertSafeExternalUrl(target), `Expected ${target} to be blocked`);
    }
  });
});
