import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatScheduleSummary, getLocalDateParts, isScheduleDue } from "../schedule.js";
import type { ScheduleConfig } from "../schemas.js";

describe("getLocalDateParts", () => {
  it("normalizes midnight hour 24 to 0", () => {
    // 2026-12-26T00:15:00Z is Saturday midnight in UTC
    const parts = getLocalDateParts(new Date("2026-12-26T00:15:00Z"), "UTC");
    assert.equal(parts.dateKey, "2026-12-26");
    assert.equal(parts.dayOfWeek, 6);
    assert.equal(parts.hour, 0);
  });
});

describe("isScheduleDue", () => {
  const fridayUtcSchedule: ScheduleConfig = {
    enabled: true,
    frequency: "weekly",
    dayOfWeek: 5, // Friday
    daysOfWeek: [5],
    hour: 18,
    timezone: "UTC",
    lastScheduledRunAt: null,
  };

  it("returns due=true when timezone, day, and hour match", () => {
    const result = isScheduleDue(fridayUtcSchedule, new Date("2026-12-25T18:10:00Z"));
    assert.equal(result.due, true);
  });

  it("respects non-UTC timezones", () => {
    const nySchedule: ScheduleConfig = {
      enabled: true,
      frequency: "weekly",
      dayOfWeek: 5,
      daysOfWeek: [5],
      hour: 13, // 13:00 EST === 18:00 UTC in December
      timezone: "America/New_York",
      lastScheduledRunAt: null,
    };
    const result = isScheduleDue(nySchedule, new Date("2026-12-25T18:05:00Z"));
    assert.equal(result.due, true);
  });

  it("supports daily schedules on any day of the week at the configured hour", () => {
    const dailyParis: ScheduleConfig = {
      enabled: true,
      frequency: "daily",
      dayOfWeek: 1,
      daysOfWeek: [1],
      hour: 8,
      timezone: "Europe/Paris", // UTC+1 in December
      lastScheduledRunAt: null,
    };
    // Saturday Dec 26 2026 07:10 UTC === 08:10 Europe/Paris
    assert.equal(isScheduleDue(dailyParis, new Date("2026-12-26T07:10:00Z")).due, true);
    // Sunday Dec 27 2026 07:10 UTC === 08:10 Europe/Paris
    assert.equal(isScheduleDue(dailyParis, new Date("2026-12-27T07:10:00Z")).due, true);
    // Wrong hour
    assert.equal(isScheduleDue(dailyParis, new Date("2026-12-26T09:10:00Z")).due, false);
  });

  it("supports custom_days schedules across multiple selected weekdays", () => {
    const mwfSchedule: ScheduleConfig = {
      enabled: true,
      frequency: "custom_days",
      dayOfWeek: 1,
      daysOfWeek: [1, 3, 5], // Mon, Wed, Fri
      hour: 9,
      timezone: "UTC",
      lastScheduledRunAt: null,
    };
    // Friday Dec 25 2026 09:05 UTC
    assert.equal(isScheduleDue(mwfSchedule, new Date("2026-12-25T09:05:00Z")).due, true);
    // Saturday Dec 26 2026 09:05 UTC (not selected)
    assert.equal(isScheduleDue(mwfSchedule, new Date("2026-12-26T09:05:00Z")).due, false);
  });

  it("returns due=false when disabled or wrong hour", () => {
    assert.equal(
      isScheduleDue({ ...fridayUtcSchedule, enabled: false }, new Date("2026-12-25T18:10:00Z")).due,
      false,
    );
    assert.equal(isScheduleDue(fridayUtcSchedule, new Date("2026-12-25T17:59:00Z")).due, false);
  });

  it("prevents duplicate runs on the same local calendar day", () => {
    const alreadyRan: ScheduleConfig = {
      ...fridayUtcSchedule,
      lastScheduledRunAt: "2026-12-25T18:01:00Z",
    };
    const result = isScheduleDue(alreadyRan, new Date("2026-12-25T18:45:00Z"));
    assert.equal(result.due, false);
  });

  it("formats schedule summaries clearly for daily, weekly, custom_days, and paused", () => {
    assert.equal(formatScheduleSummary(fridayUtcSchedule), "Fri · 18:00 UTC");
    assert.equal(
      formatScheduleSummary({ ...fridayUtcSchedule, frequency: "daily", hour: 8, timezone: "Africa/Casablanca" }),
      "Daily · 08:00 Africa/Casablanca",
    );
    assert.equal(
      formatScheduleSummary({ ...fridayUtcSchedule, frequency: "custom_days", daysOfWeek: [1, 3, 5], hour: 9 }),
      "Mon, Wed, Fri · 09:00 UTC",
    );
    assert.equal(formatScheduleSummary({ ...fridayUtcSchedule, enabled: false }), "Paused");
  });
});
