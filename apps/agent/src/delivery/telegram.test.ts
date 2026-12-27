import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ChannelsConfigSchema, validateTelegramChatId } from "@newsletter/core";
import { loadTelegramConfigFromEnv } from "./telegram.js";

describe("validateTelegramChatId", () => {
  it("accepts empty string, numeric IDs, and public channel usernames", () => {
    assert.equal(validateTelegramChatId(""), null);
    assert.equal(validateTelegramChatId("123456789"), null);
    assert.equal(validateTelegramChatId("-1001234567890"), null);
    assert.equal(validateTelegramChatId("@ai_weekly_channel"), null);
  });

  it("rejects bot usernames ending in bot", () => {
    const err = validateTelegramChatId("@haboobAka03_bot");
    assert.ok(err);
    assert.match(err, /bot username/i);
    assert.match(err, /agent:telegram-id/);
  });

  it("rejects chatId matching the bot's own ID from botToken", () => {
    const err = validateTelegramChatId("9000717343", "9000717343:AAFakeTokenValue");
    assert.ok(err);
    assert.match(err, /bot's own ID/i);
  });

  it("rejects malformed chat IDs", () => {
    assert.ok(validateTelegramChatId("not a valid id"));
    assert.ok(validateTelegramChatId("@ab"));
  });

  it("enforces validation in ChannelsConfigSchema", () => {
    const invalid = ChannelsConfigSchema.safeParse({
      gmail: { enabled: true, recipientEmail: "" },
      telegram: { enabled: true, chatId: "@my_newsletter_bot", includeKeyTakeaways: true },
    });
    assert.equal(invalid.success, false);

    const valid = ChannelsConfigSchema.safeParse({
      gmail: { enabled: true, recipientEmail: "" },
      telegram: { enabled: true, chatId: "123456789", includeKeyTakeaways: true },
    });
    assert.equal(valid.success, true);
  });
});

describe("loadTelegramConfigFromEnv", () => {
  const originalToken = process.env.TELEGRAM_BOT_TOKEN;
  const originalChatId = process.env.TELEGRAM_CHAT_ID;

  afterEach(() => {
    if (originalToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = originalToken;

    if (originalChatId === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = originalChatId;
  });

  it("throws an actionable error when TELEGRAM_CHAT_ID is a bot username", () => {
    process.env.TELEGRAM_BOT_TOKEN = "9000717343:AAFakeTokenValue";
    process.env.TELEGRAM_CHAT_ID = "@haboobAka03_bot";
    assert.throws(() => loadTelegramConfigFromEnv(), /bot username/i);
  });

  it("throws when chatIdOverride matches the bot's own numeric ID", () => {
    process.env.TELEGRAM_BOT_TOKEN = "9000717343:AAFakeTokenValue";
    process.env.TELEGRAM_CHAT_ID = "123456789";
    assert.throws(() => loadTelegramConfigFromEnv("9000717343"), /bot's own ID/i);
  });

  it("returns valid config when token and numeric chat ID are set", () => {
    process.env.TELEGRAM_BOT_TOKEN = "9000717343:AAFakeTokenValue";
    process.env.TELEGRAM_CHAT_ID = "123456789";
    const config = loadTelegramConfigFromEnv();
    assert.deepEqual(config, {
      botToken: "9000717343:AAFakeTokenValue",
      chatId: "123456789",
    });
  });
});
