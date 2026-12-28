import { isScheduleDue, type MajaraStreamSummary } from "@newsletter/core";
import {
  acquireActionCooldownLease,
  listEnabledStreamsForScheduler,
  markScheduledRun,
  type CooldownLeaseResult,
} from "@newsletter/db";
import { runNewsletterPipeline, type PipelineOptions, type PipelineResult } from "./pipeline.js";

/**
 * 10-minute per-stream lease: longer than Vercel's 300s Fluid Compute maxDuration
 * (prevents overlapping ticks/duplicate dispatches from double-sending), yet shorter
 * than the 15-minute schedule cadence (allows failed runs to retry on the next tick).
 */
export const DEFAULT_SCHEDULE_LEASE_MS = 10 * 60 * 1000;

export interface ScheduledStreamOutcome {
  streamId: string;
  due: boolean;
  reason: string;
  action: "skipped_not_due" | "skipped_locked" | "success" | "skipped_empty" | "error";
  runId?: string;
  error?: string;
}

export interface ScheduledCheckSummary {
  checkedAt: string;
  totalEnabled: number;
  dueCount: number;
  succeededCount: number;
  skippedEmptyCount: number;
  lockedCount: number;
  failedCount: number;
  outcomes: ScheduledStreamOutcome[];
}

export interface ScheduledCheckDependencies {
  listEnabledStreams?: () => Promise<MajaraStreamSummary[]>;
  acquireLease?: (leaseKey: string, cooldownMs: number) => Promise<CooldownLeaseResult>;
  runPipeline?: (options: PipelineOptions) => Promise<PipelineResult>;
  markRun?: (isoTimestamp: string, streamId: string) => Promise<void>;
}

export interface RunScheduledChecksOptions {
  now?: Date;
  triggeredBy?: string;
  leaseMs?: number;
  deps?: ScheduledCheckDependencies;
}

/**
 * Checks all enabled Majara streams against their configured schedule, acquires an atomic
 * per-stream DB lease to guarantee idempotency across overlapping ticks, runs due pipelines
 * with per-stream failure isolation, and records lastScheduledRunAt on success or skipped_empty.
 */
export async function runScheduledChecks(
  options: RunScheduledChecksOptions = {},
): Promise<ScheduledCheckSummary> {
  const now = options.now ?? new Date();
  const triggeredBy = options.triggeredBy ?? "schedule";
  const leaseMs = options.leaseMs ?? DEFAULT_SCHEDULE_LEASE_MS;

  const listEnabledStreams = options.deps?.listEnabledStreams ?? listEnabledStreamsForScheduler;
  const acquireLease = options.deps?.acquireLease ?? acquireActionCooldownLease;
  const runPipeline = options.deps?.runPipeline ?? runNewsletterPipeline;
  const markRun = options.deps?.markRun ?? markScheduledRun;

  const streams = await listEnabledStreams();
  console.log(`[Schedule] Checking ${streams.length} enabled Majara stream(s)...`);

  const summary: ScheduledCheckSummary = {
    checkedAt: now.toISOString(),
    totalEnabled: streams.length,
    dueCount: 0,
    succeededCount: 0,
    skippedEmptyCount: 0,
    lockedCount: 0,
    failedCount: 0,
    outcomes: [],
  };

  for (const stream of streams) {
    const check = isScheduleDue(stream.schedule, now);
    console.log(`[Schedule][${stream.id}] due=${check.due} — ${check.reason}`);

    if (!check.due) {
      summary.outcomes.push({
        streamId: stream.id,
        due: false,
        reason: check.reason,
        action: "skipped_not_due",
      });
      continue;
    }

    summary.dueCount += 1;

    const lease = await acquireLease(`schedule:${stream.id}`, leaseMs);
    if (!lease.acquired) {
      summary.lockedCount += 1;
      console.log(
        `[Schedule][${stream.id}] Lease already active (wait ${lease.waitSec}s) — skipping overlapping run.`,
      );
      summary.outcomes.push({
        streamId: stream.id,
        due: true,
        reason: `Skipped: active schedule lease (${lease.waitSec}s remaining).`,
        action: "skipped_locked",
      });
      continue;
    }

    try {
      const result = await runPipeline({
        dryRun: false,
        triggeredBy,
        streamId: stream.id,
      });

      const status = result.telemetry.status;
      if (status === "success" || status === "skipped_empty") {
        await markRun(new Date().toISOString(), stream.id);
        if (status === "success") {
          summary.succeededCount += 1;
        } else {
          summary.skippedEmptyCount += 1;
        }
        console.log(
          `[Schedule][${stream.id}] Completed (${status}) and updated lastScheduledRunAt in Neon Postgres.`,
        );
        summary.outcomes.push({
          streamId: stream.id,
          due: true,
          reason: check.reason,
          action: status,
          runId: result.telemetry.runId,
        });
      } else {
        summary.failedCount += 1;
        summary.outcomes.push({
          streamId: stream.id,
          due: true,
          reason: check.reason,
          action: "error",
          runId: result.telemetry.runId,
          error: result.telemetry.errorMessage ?? `Unexpected pipeline status: ${status}`,
        });
      }
    } catch (error) {
      summary.failedCount += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[Schedule][${stream.id}] Failed scheduled run:`, message);
      summary.outcomes.push({
        streamId: stream.id,
        due: true,
        reason: check.reason,
        action: "error",
        error: message,
      });
    }
  }

  return summary;
}
