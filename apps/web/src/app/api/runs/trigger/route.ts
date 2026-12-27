import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { CACHE_TAGS } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";
import { runNewsletterPipeline } from "@newsletter/agent";
import {
  acquireActionCooldownLease,
  assertStreamOwnership,
  listPipelineRuns,
} from "@newsletter/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

export const maxDuration = 60;

const COOLDOWN_MS = 60_000;

const TriggerBodySchema = z.object({
  dryRun: z.boolean().default(true),
  streamId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TriggerBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
    }

    const streamId =
      parsed.data.streamId ?? (await getActiveStreamContext(session)).activeStream.id;
    const ownsStream = await assertStreamOwnership(
      streamId,
      session.user.id,
      session.isOwnerAdmin,
    );
    if (!ownsStream) {
      return NextResponse.json({ ok: false, error: "Forbidden stream access." }, { status: 403 });
    }

    // Check recent finished runs (e.g. from CLI/GitHub Actions) before acquiring the atomic lease
    const recentRuns = await listPipelineRuns(1, streamId);
    const lastRun = recentRuns[0];
    if (lastRun) {
      const elapsed = Date.now() - lastRun.startedAt.getTime();
      if (elapsed < COOLDOWN_MS) {
        const waitSec = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
        return NextResponse.json(
          {
            ok: false,
            error: `Cooldown active. Please wait ${waitSec}s before triggering another run.`,
          },
          { status: 429 },
        );
      }
    }

    // Atomic distributed lease prevents concurrent requests from bypassing the 60s cooldown (TOCTOU)
    const lease = await acquireActionCooldownLease(`trigger:${streamId}`, COOLDOWN_MS);
    if (!lease.acquired) {
      return NextResponse.json(
        {
          ok: false,
          error: `Cooldown active. Please wait ${lease.waitSec}s before triggering another run.`,
        },
        { status: 429 },
      );
    }

    const result = await runNewsletterPipeline({
      dryRun: parsed.data.dryRun,
      triggeredBy: "web_ui",
      streamId,
    });

    revalidateTag(CACHE_TAGS.runs);
    if (!parsed.data.dryRun) {
      revalidateTag(CACHE_TAGS.archive);
      revalidatePath("/archive");
    }
    revalidatePath("/");
    revalidatePath("/delivery");

    return NextResponse.json({
      ok: true,
      streamId,
      runId: result.telemetry.runId,
      status: result.telemetry.status,
      picksCount: result.digest?.picks.length ?? 0,
      hasDigest: Boolean(result.digest),
      totalTokens: result.telemetry.totals.totalTokens,
      durationMs: result.telemetry.stagesMs.total ?? 0,
      estimatedPaidTierUsd: result.telemetry.totals.estimatedPaidTierUsd,
      deliveryWarnings: result.deliveryWarnings ?? [],
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Pipeline execution failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
