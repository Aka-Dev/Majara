import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { getCachedEffectiveConfig } from "@/lib/queries";
import { assertStreamOwnership, getPipelineRunDetail } from "@newsletter/db";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ runId: string }> },
) {
  try {
    const session = await requireOwnerApiSession();
    const { runId } = await context.params;
    const trimmedId = runId?.trim();
    if (!trimmedId) {
      return NextResponse.json({ ok: false, error: "Missing runId." }, { status: 400 });
    }

    const run = await getPipelineRunDetail(trimmedId);
    if (!run) {
      return NextResponse.json({ ok: false, error: "Pipeline run not found." }, { status: 404 });
    }

    const allowed = await assertStreamOwnership(
      run.streamId,
      session.user.id,
      session.isOwnerAdmin,
    );
    if (!allowed) {
      return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
    }

    const config = await getCachedEffectiveConfig(run.streamId);

    return NextResponse.json({
      ok: true,
      run: {
        ...run,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt.toISOString(),
      },
      emailDesign: config.emailDesign,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to load run details.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
