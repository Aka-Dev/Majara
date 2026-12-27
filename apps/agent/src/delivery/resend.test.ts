import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_DIGEST } from "@newsletter/core";
import { ResendDeliveryChannel, sendTestResendEmail } from "./resend.js";

describe("ResendDeliveryChannel", () => {
  it("posts formatted HTML and text email payload to Resend API", async () => {
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers?.Authorization ?? "";
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: "re_12345" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const channel = new ResendDeliveryChannel({
      config: {
        apiKey: "re_test_secret",
        to: "owner@example.com",
        fromEmail: "digest@majara.dev",
        fromName: 'Majara "Test"',
      },
      fetchImpl: mockFetch,
    });

    await channel.send(SAMPLE_DIGEST);

    assert.equal(capturedUrl, "https://api.resend.com/emails");
    assert.equal(capturedAuth, "Bearer re_test_secret");
    assert.equal(capturedBody.from, "Majara Test <digest@majara.dev>");
    assert.deepEqual(capturedBody.to, ["owner@example.com"]);
    assert.equal(typeof capturedBody.html, "string");
    assert.equal(typeof capturedBody.text, "string");
  });

  it("surfaces Resend API error message without leaking the API key", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ message: "Domain not verified" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });

    const channel = new ResendDeliveryChannel({
      config: {
        apiKey: "re_super_secret_token",
        to: "owner@example.com",
        fromEmail: "bad@unverified.dev",
        fromName: "Majara",
      },
      fetchImpl: mockFetch,
    });

    await assert.rejects(
      () => channel.send(SAMPLE_DIGEST),
      (err: Error) => {
        assert.match(err.message, /Resend API HTTP 403: Domain not verified/);
        assert.equal(err.message.includes("re_super_secret_token"), false);
        return true;
      },
    );
  });

  it("sends a bilingual test email via sendTestResendEmail", async () => {
    const prevKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "re_test_key";
    try {
      let sentSubject = "";
      const mockFetch: typeof fetch = async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { subject: string };
        sentSubject = body.subject;
        return new Response(JSON.stringify({ id: "re_test_99" }), { status: 200 });
      };

      const res = await sendTestResendEmail(
        { recipientEmail: "dev@example.com", fromEmail: "onboarding@resend.dev", fromName: "Majara" },
        mockFetch,
      );
      assert.equal(res.id, "re_test_99");
      assert.equal(res.to, "dev@example.com");
      assert.match(sentSubject, /Majara/);
    } finally {
      if (prevKey === undefined) {
        delete process.env.RESEND_API_KEY;
      } else {
        process.env.RESEND_API_KEY = prevKey;
      }
    }
  });
});
