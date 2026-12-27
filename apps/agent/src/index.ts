import { DEFAULT_STREAM_ID, isScheduleDue } from "@newsletter/core";
import { listEnabledStreamsForScheduler, markScheduledRun } from "@newsletter/db";
import dotenv from "dotenv";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { runNewsletterPipeline } from "./pipeline.js";

// Load repo-root .env regardless of cwd (root vs apps/agent)
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../.env") });

function isDryRunMode(): boolean {
  return process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";
}

function isCheckScheduleMode(): boolean {
  return process.argv.includes("--check-schedule");
}

function getStreamIdArg(): string | undefined {
  const arg = process.argv.find((item) => item.startsWith("--stream="));
  return arg ? arg.slice("--stream=".length).trim() || undefined : undefined;
}

async function main(): Promise<void> {
  if (isCheckScheduleMode()) {
    const now = new Date();
    const streams = await listEnabledStreamsForScheduler();
    console.log(`[Schedule] Checking ${streams.length} enabled Majara stream(s)...`);

    let failedStreams = 0;

    for (const stream of streams) {
      const check = isScheduleDue(stream.schedule, now);
      console.log(`[Schedule][${stream.id}] due=${check.due} — ${check.reason}`);

      if (!check.due) {
        continue;
      }

      try {
        const result = await runNewsletterPipeline({
          dryRun: false,
          triggeredBy: "schedule",
          streamId: stream.id,
        });

        if (result.telemetry.status === "success") {
          await markScheduledRun(new Date().toISOString(), stream.id);
          console.log(`[Schedule][${stream.id}] Updated lastScheduledRunAt in Neon Postgres.`);
        }
      } catch (error) {
        failedStreams += 1;
        console.error(
          `[Schedule][${stream.id}] Failed scheduled run:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    if (failedStreams > 0) {
      throw new Error(`${failedStreams} scheduled stream(s) failed.`);
    }
    return;
  }

  const dryRun = isDryRunMode();
  const streamId = getStreamIdArg() ?? DEFAULT_STREAM_ID;
  const result = await runNewsletterPipeline({
    dryRun,
    triggeredBy: "cli",
    streamId,
  });

  if (dryRun && result.html) {
    const previewPath = path.resolve(import.meta.dirname, "../../../preview.html");
    await writeFile(previewPath, result.html, "utf-8");
    console.log(`[Dry Run] Wrote HTML preview to ${previewPath}`);
  }
}

main().catch((error) => {
  console.error("Fatal pipeline error:", error);
  process.exitCode = 1;
});
