import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { CACHE_TAGS } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";
import { generateAvatarAndRubricFromBio } from "@newsletter/agent/avatar";
import { saveRubric } from "@newsletter/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

export const maxDuration = 60;

const GenerateBodySchema = z.object({
  bioText: z.string().trim().min(10).max(1500),
  applyRubricToActiveStream: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = GenerateBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Please provide at least 10 characters describing your goals." },
        { status: 400 },
      );
    }

    const { activeStream } = await getActiveStreamContext();
    const generated = await generateAvatarAndRubricFromBio(
      parsed.data.bioText,
      activeStream.streamType,
    );

    if (parsed.data.applyRubricToActiveStream) {
      await saveRubric(generated.rubric, activeStream.id);
      revalidateTag(CACHE_TAGS.config);
      revalidatePath("/rubric");
    }

    return NextResponse.json({
      ok: true,
      avatarPatch: generated.avatarPatch,
      rubric: generated.rubric,
      rubricApplied: parsed.data.applyRubricToActiveStream,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to generate Avatar.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
