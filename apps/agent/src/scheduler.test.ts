import type { MajaraStreamSummary, RunTelemetryRecord } from "@newsletter/core";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runScheduledChecks } from "./scheduler.js";

function makeStream(id: string, hour: number, minute: number): MajaraStreamSummary {
  return {
    id,
    name: id,
    streamType: "jobs",
    enabled: true,
    avatarId: "default-avatar",
    schedule: {
      enabled: true,
      frequency: "daily",
      dayOfWeek: 1,
      daysOfWeek: [1],
      hour,
      minute,
      timezone: "UTC",
      lastScheduledRunAt: null,
    },
  };
}

function makeTelemetry(status: RunTelemetryRecord["status"], runId: string): RunTelemetryRecord {
  return {
    runId,
    startedAt: "2026-12-28T09:45:00.000Z",
    finishedAt: "2026-12-28T09:45:10.000Z",
    mode: "live",
    status,
    model: "gemini-2.5-flash",
    counts: {
      rawFetched: 10,
      freshAfterDedupe: 5,
      removedArchived: 4,
      mergedIntraRun: 1,
      triagedCount: 3,
      scrapedFullText: 3,
      scrapedFallback: 0,
      finalPicks: status === "success" ? 3 : 0,
    },
    stagesMs: { total: 10000 },
    llmCalls: [],
    totals: {
      callCount: 1,
      retryCount: 0,
      promptTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      estimatedPaidTierUsd: 0,
    },
    pickedUrls: [],
  };
}

describe("runScheduledChecks", () => {
  const now = new Date("2026-12-28T09:45:00Z");

  it("marks lastScheduledRunAt on both success and skipped_empty, and skips non-due streams", async () => {
    const marked: string[] = [];
    const summary = await runScheduledChecks({
      now,
      triggeredBy: "vercel_schedule",
      deps: {
        listEnabledStreams: async () => [
          makeStream("due-success", 9, 37),
          makeStream("due-empty", 9, 30),
          makeStream("not-due-yet", 12, 0),
        ],
        acquireLease: async () => ({ acquired: true, waitSec: 0 }),
        runPipeline: async ({ streamId }) => ({
          digest: null,
          telemetry: makeTelemetry(
            streamId === "due-success" ? "success" : "skipped_empty",
            `run-${streamId}`,
          ),
        }),
        markRun: async (_iso, streamId) => {
          marked.push(streamId);
        },
      },
    });

    assert.equal(summary.totalEnabled, 3);
    assert.equal(summary.dueCount, 2);
    assert.equal(summary.succeededCount, 1);
    assert.equal(summary.skippedEmptyCount, 1);
    assert.equal(summary.failedCount, 0);
    assert.deepEqual(marked, ["due-success", "due-empty"]);
  });

  it("skips overlapping executions when the atomic DB lease is already held", async () => {
    let pipelineCalled = 0;
    const summary = await runScheduledChecks({
      now,
      deps: {
        listEnabledStreams: async () => [makeStream("already-running", 9, 30)],
        acquireLease: async () => ({ acquired: false, waitSec: 420 }),
        runPipeline: async () => {
          pipelineCalled += 1;
          return { digest: null, telemetry: makeTelemetry("success", "run-1") };
        },
        markRun: async () => {
          throw new Error("markRun should not be called when locked");
        },
      },
    });

    assert.equal(pipelineCalled, 0);
    assert.equal(summary.lockedCount, 1);
    assert.equal(summary.outcomes[0]?.action, "skipped_locked");
  });

  it("does not mark lastScheduledRunAt on failure and isolates errors across streams", async () => {
    const marked: string[] = [];
    const summary = await runScheduledChecks({
      now,
      deps: {
        listEnabledStreams: async () => [
          makeStream("failing-stream", 9, 30),
          makeStream("healthy-stream", 9, 30),
        ],
        acquireLease: async () => ({ acquired: true, waitSec: 0 }),
        runPipeline: async ({ streamId }) => {
          if (streamId === "failing-stream") {
            throw new Error("Gemini 503");
          }
          return { digest: null, telemetry: makeTelemetry("success", "run-ok") };
        },
        markRun: async (_iso, streamId) => {
          marked.push(streamId);
        },
      },
    });

    assert.equal(summary.failedCount, 1);
    assert.equal(summary.succeededCount, 1);
    assert.deepEqual(marked, ["healthy-stream"]);
    assert.equal(summary.outcomes[0]?.action, "error");
    assert.match(summary.outcomes[0]?.error ?? "", /Gemini 503/);
  });
});
