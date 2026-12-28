import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChannelsConfigSchema,
  EmailDesignConfigSchema,
  RubricConfigSchema,
  ScheduleConfigSchema,
  SourcesMetaSchema,
} from "../schemas.js";

describe("RubricConfigSchema", () => {
  it("accepts criteria weights that sum to 100", () => {
    const result = RubricConfigSchema.safeParse({
      version: 1,
      triageTopN: 10,
      finalTopCount: 5,
      minScoreToInclude: 65,
      criteria: [
        { id: "rel", name: "Relevance", weight: 50, description: "Relevant to topics" },
        { id: "depth", name: "Depth", weight: 50, description: "Technical depth" },
      ],
    });
    assert.equal(result.success, true);
  });

  it("rejects criteria weights that do not sum to 100", () => {
    const result = RubricConfigSchema.safeParse({
      version: 1,
      triageTopN: 10,
      finalTopCount: 5,
      minScoreToInclude: 65,
      criteria: [
        { id: "rel", name: "Relevance", weight: 50, description: "Relevant to topics" },
        { id: "depth", name: "Depth", weight: 40, description: "Technical depth" },
      ],
    });
    assert.equal(result.success, false);
  });

  it("enforces spend-cap bounds on triageTopN and finalTopCount", () => {
    const tooHigh = RubricConfigSchema.safeParse({
      version: 1,
      triageTopN: 50,
      finalTopCount: 5,
      minScoreToInclude: 65,
      criteria: [{ id: "rel", name: "Relevance", weight: 100, description: "Relevant" }],
    });
    assert.equal(tooHigh.success, false);
  });
});

describe("SourcesMetaSchema", () => {
  it("enforces server-side caps on lookbackDays and hackerNews.maxItems", () => {
    const valid = SourcesMetaSchema.safeParse({
      lookbackDays: 7,
      topics: ["AI Agents"],
      excludedTopics: [],
      hackerNews: { enabled: true, endpoint: "topstories", maxItems: 40, minScore: 80 },
    });
    assert.equal(valid.success, true);

    const invalid = SourcesMetaSchema.safeParse({
      lookbackDays: 60,
      topics: ["AI Agents"],
      excludedTopics: [],
      hackerNews: { enabled: true, endpoint: "topstories", maxItems: 500, minScore: 80 },
    });
    assert.equal(invalid.success, false);
  });
});

describe("EmailDesignConfigSchema", () => {
  it("validates hex accent colors", () => {
    assert.equal(
      EmailDesignConfigSchema.safeParse({
        newsletterTitle: "AI Weekly",
        subtitlePrefix: "Digest",
        accentColor: "#2563eb",
        showScores: true,
        showReadTime: true,
      }).success,
      true,
    );
    assert.equal(
      EmailDesignConfigSchema.safeParse({
        newsletterTitle: "AI Weekly",
        subtitlePrefix: "Digest",
        accentColor: "red",
        showScores: true,
        showReadTime: true,
      }).success,
      false,
    );
  });
});

describe("ScheduleConfigSchema & ChannelsConfigSchema V2->V3 compatibility", () => {
  it("normalizes legacy V2 weekly schedule objects without frequency/daysOfWeek/minute", () => {
    const parsed = ScheduleConfigSchema.parse({
      enabled: true,
      dayOfWeek: 3,
      hour: 9,
      timezone: "Africa/Casablanca",
    });
    assert.equal(parsed.frequency, "weekly");
    assert.equal(parsed.dayOfWeek, 3);
    assert.deepEqual(parsed.daysOfWeek, [3]);
    assert.equal(parsed.minute, 0);
  });

  it("validates minute bounds (0-59) and normalizes to 15-minute increments", () => {
    const valid = ScheduleConfigSchema.safeParse({
      enabled: true,
      frequency: "daily",
      hour: 10,
      minute: 45,
      timezone: "Africa/Casablanca",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.minute, 45);
    }

    const legacyMinute = ScheduleConfigSchema.safeParse({
      enabled: true,
      frequency: "daily",
      hour: 9,
      minute: 37,
      timezone: "UTC",
    });
    assert.equal(legacyMinute.success, true);
    if (legacyMinute.success) {
      assert.equal(legacyMinute.data.minute, 30);
    }

    const tooHigh = ScheduleConfigSchema.safeParse({
      enabled: true,
      frequency: "daily",
      hour: 10,
      minute: 60,
      timezone: "Africa/Casablanca",
    });
    assert.equal(tooHigh.success, false);

    const negative = ScheduleConfigSchema.safeParse({
      enabled: true,
      frequency: "daily",
      hour: 10,
      minute: -1,
      timezone: "Africa/Casablanca",
    });
    assert.equal(negative.success, false);
  });

  it("deduplicates and sorts custom_days daysOfWeek", () => {
    const parsed = ScheduleConfigSchema.parse({
      enabled: true,
      frequency: "custom_days",
      daysOfWeek: [5, 1, 3, 1],
      hour: 8,
      timezone: "Africa/Casablanca",
    });
    assert.deepEqual(parsed.daysOfWeek, [1, 3, 5]);
    assert.equal(parsed.dayOfWeek, 1);
  });

  it("provides safe Resend defaults when parsing legacy V2 channels JSON", () => {
    const parsed = ChannelsConfigSchema.parse({
      gmail: { enabled: true, recipientEmail: "owner@example.com" },
      telegram: { enabled: false, chatId: "", includeKeyTakeaways: true },
    });
    assert.equal(parsed.resend.enabled, false);
    assert.equal(parsed.resend.fromName, "Majara");
  });
});
