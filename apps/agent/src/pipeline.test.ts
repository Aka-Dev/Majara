import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SAMPLE_DIGEST } from "@newsletter/core";
import type { DeliveryChannel } from "./delivery/channel.js";
import { deliverToChannels } from "./pipeline.js";

describe("deliverToChannels", () => {
  it("isolates channel failures so a failing Telegram send does not abort Gmail", async () => {
    const gmail: DeliveryChannel = {
      name: "Gmail SMTP",
      async send() {
        // succeeds
      },
    };
    const telegram: DeliveryChannel = {
      name: "Telegram Bot",
      async send() {
        throw new Error("Telegram API HTTP 403");
      },
    };

    const summary = await deliverToChannels([gmail, telegram], SAMPLE_DIGEST);
    assert.deepEqual(summary.succeededChannels, ["Gmail SMTP"]);
    assert.equal(summary.failedChannels.length, 1);
    assert.match(summary.failedChannels[0] ?? "", /Telegram Bot: Telegram API HTTP 403/);
  });

  it("preserves channel initialization failures alongside runtime deliveries", async () => {
    const gmail: DeliveryChannel = {
      name: "Gmail SMTP",
      async send() {},
    };

    const summary = await deliverToChannels([gmail], SAMPLE_DIGEST, [
      "Telegram Bot: Invalid TELEGRAM_CHAT_ID",
    ]);
    assert.deepEqual(summary.succeededChannels, ["Gmail SMTP"]);
    assert.deepEqual(summary.failedChannels, ["Telegram Bot: Invalid TELEGRAM_CHAT_ID"]);
  });

  it("reports zero succeeded channels when all enabled channels fail", async () => {
    const telegram: DeliveryChannel = {
      name: "Telegram Bot",
      async send() {
        throw new Error("Network timeout");
      },
    };

    const summary = await deliverToChannels([telegram], SAMPLE_DIGEST);
    assert.deepEqual(summary.succeededChannels, []);
    assert.equal(summary.failedChannels.length, 1);
  });
});
