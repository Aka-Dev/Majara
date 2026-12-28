import { CACHE_TAGS } from "@/lib/queries";
import { runScheduledChecks } from "@newsletter/agent/scheduler";
import { handleSchedule } from "@vercel/schedules";
import { revalidatePath, revalidateTag } from "next/cache";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Private Vercel Schedule function (no public URL; invokable only by Vercel Schedules
 * via the `schedule/v1beta` trigger in apps/web/vercel.json).
 */
export const POST = handleSchedule(async (metadata) => {
  console.log(
    `[Vercel Schedule] ${metadata.name} execution=${metadata.executionId} scheduledAt=${metadata.scheduledAt.toISOString()}`,
  );

  const summary = await runScheduledChecks({
    now: new Date(),
    triggeredBy: "vercel_schedule",
  });

  console.log(
    `[Vercel Schedule] Completed: enabled=${summary.totalEnabled}, due=${summary.dueCount}, succeeded=${summary.succeededCount}, skippedEmpty=${summary.skippedEmptyCount}, locked=${summary.lockedCount}, failed=${summary.failedCount}`,
  );

  if (summary.succeededCount > 0 || summary.skippedEmptyCount > 0) {
    try {
      revalidateTag(CACHE_TAGS.runs);
      revalidateTag(CACHE_TAGS.config);
      revalidateTag(CACHE_TAGS.streams);
      if (summary.succeededCount > 0) {
        revalidateTag(CACHE_TAGS.archive);
        revalidatePath("/archive");
      }
      revalidatePath("/");
      revalidatePath("/delivery");
    } catch (error) {
      console.warn(
        "[Vercel Schedule] Cache revalidation warning:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (summary.failedCount > 0) {
    throw new Error(`${summary.failedCount} scheduled stream(s) failed.`);
  }
});
