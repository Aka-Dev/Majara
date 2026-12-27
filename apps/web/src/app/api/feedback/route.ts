import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { CACHE_TAGS } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";
import {
  assertStreamOwnership,
  getMajaraStreamRow,
  getPipelineRunDetail,
  recordPickFeedback,
} from "@newsletter/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

const FeedbackBodySchema = z.object({
  runId: z.string().min(1),
  resourceUrl: z.url(),
  resourceTitle: z.string().min(1).max(300),
  vote: z.enum(["up", "down"]),
  note: z.string().max(180).optional(),
  streamId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireOwnerApiSession();
    const body = await request.json().catch(() => ({}));
    const parsed = FeedbackBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid feedback payload." }, { status: 400 });
    }

    const { activeStream, streams } = await getActiveStreamContext(session);
    const targetStreamId = parsed.data.streamId ?? activeStream.id;
    const ownsStream = await assertStreamOwnership(
      targetStreamId,
      session.user.id,
      session.isOwnerAdmin,
    );
    if (!ownsStream) {
      return NextResponse.json({ ok: false, error: "Forbidden stream access." }, { status: 403 });
    }

    // Resolve the target stream's own avatarId (never trust the cookie's activeStream.avatarId
    // when an explicit streamId override was passed from another tab).
    const targetStream =
      streams.find((s) => s.id === targetStreamId) ?? (await getMajaraStreamRow(targetStreamId));
    if (!targetStream) {
      return NextResponse.json({ ok: false, error: "Target stream not found." }, { status: 404 });
    }

    const run = await getPipelineRunDetail(parsed.data.runId);
    if (run && run.streamId !== targetStreamId) {
      return NextResponse.json(
        { ok: false, error: "Run does not belong to the specified Majara stream." },
        { status: 400 },
      );
    }

    await recordPickFeedback({
      userId: session.user.id,
      streamId: targetStreamId,
      avatarId: targetStream.avatarId,
      runId: parsed.data.runId,
      resourceUrl: parsed.data.resourceUrl,
      resourceTitle: parsed.data.resourceTitle,
      vote: parsed.data.vote,
      note: parsed.data.note,
    });

    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/avatar");

    return NextResponse.json({
      ok: true,
      message:
        parsed.data.vote === "up"
          ? "Saved 👍 — your Avatar will boost similar items."
          : "Saved 👎 — your Avatar will down-rank similar items.",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to save feedback.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
