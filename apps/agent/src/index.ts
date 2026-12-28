import { DEFAULT_STREAM_ID } from "@newsletter/core";
import dotenv from "dotenv";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { runNewsletterPipeline } from "./pipeline.js";
import { runScheduledChecks } from "./scheduler.js";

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
    const summary = await runScheduledChecks({ triggeredBy: "schedule" });
    if (summary.failedCount > 0) {
      throw new Error(`${summary.failedCount} scheduled stream(s) failed.`);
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
