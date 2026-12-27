"use server";

import {
  requireOwnerApiSession,
  requireSuperAdminApiSession,
  type OwnerSession,
} from "@/lib/auth-guard";
import { CACHE_TAGS } from "@/lib/queries";
import { getActiveStreamContext, STREAM_COOKIE_NAME } from "@/lib/stream-context";
import {
  assertSafeExternalUrl,
  assertSafeSlackWebhookUrl,
  AvatarProfileSchema,
  CareerProfileSchema,
  ChannelsConfigSchema,
  CreateMajaraStreamInputSchema,
  EmailDesignConfigSchema,
  JobSourcesConfigSchema,
  RssFeedConfigSchema,
  RubricConfigSchema,
  ScheduleConfigSchema,
  SourcesMetaSchema,
  type AvatarProfile,
  type CareerProfile,
  type ChannelsConfigInput,
  type CreateMajaraStreamInput,
  type EmailDesignConfig,
  type JobSourcesConfig,
  type MajaraStreamSummary,
  type RssFeedConfig,
  type RubricConfig,
  type ScheduleConfigInput,
  type SourcesMeta,
} from "@newsletter/core";
import {
  assertStreamOwnership,
  createMajaraStream,
  deleteArchiveEntry,
  deleteMajaraStream,
  deleteRssFeed,
  listMajaraStreams,
  removeInvitedUser,
  saveAvatarProfile,
  saveCareerProfile,
  saveChannels,
  saveEmailDesign,
  saveJobSources,
  saveRubric,
  saveSchedule,
  saveSlackWebhookUrl,
  saveSourcesMeta,
  upsertInvitedUser,
  upsertRssFeed,
} from "@newsletter/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface CreateStreamActionResult extends ActionResult {
  stream?: MajaraStreamSummary;
}

async function resolveOwnedStreamId(
  session: OwnerSession,
  explicitStreamId?: string,
): Promise<string> {
  const { activeStream } = await getActiveStreamContext(session);
  const candidateId = explicitStreamId?.trim() || activeStream.id;
  const allowed = await assertStreamOwnership(
    candidateId,
    session.user.id,
    session.isOwnerAdmin,
  );
  if (!allowed) {
    throw new Error("Forbidden: you do not have access to this Majara stream.");
  }
  return candidateId;
}

export async function setActiveStreamAction(streamId: string): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const allowed = await assertStreamOwnership(streamId, session.user.id, session.isOwnerAdmin);
    if (!allowed) {
      return { ok: false, error: "Selected Majara stream does not exist or is not accessible." };
    }
    const cookieStore = await cookies();
    cookieStore.set(STREAM_COOKIE_NAME, streamId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to switch stream." };
  }
}

export async function createMajaraStreamAction(
  input: CreateMajaraStreamInput,
): Promise<CreateStreamActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = CreateMajaraStreamInputSchema.parse(input);
    const created = await createMajaraStream(parsed, {
      userId: session.user.id,
      isOwnerAdmin: session.isOwnerAdmin,
      userEmail: session.user.email,
    });

    const cookieStore = await cookies();
    cookieStore.set(STREAM_COOKIE_NAME, created.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    revalidateTag(CACHE_TAGS.streams);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/", "layout");
    return { ok: true, stream: created };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to create stream." };
  }
}

export async function deleteMajaraStreamAction(streamId: string): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    await deleteMajaraStream(streamId, {
      userId: session.user.id,
      isOwnerAdmin: session.isOwnerAdmin,
    });
    const remaining = await listMajaraStreams({
      userId: session.user.id,
      isOwnerAdmin: session.isOwnerAdmin,
      userName: session.user.name,
      userEmail: session.user.email,
    });
    const nextId = remaining[0]?.id;
    if (nextId) {
      const cookieStore = await cookies();
      cookieStore.set(STREAM_COOKIE_NAME, nextId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    revalidateTag(CACHE_TAGS.streams);
    revalidateTag(CACHE_TAGS.config);
    revalidateTag(CACHE_TAGS.feeds);
    revalidateTag(CACHE_TAGS.runs);
    revalidateTag(CACHE_TAGS.archive);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to delete stream." };
  }
}

export async function saveSourcesMetaAction(
  input: SourcesMeta,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = SourcesMetaSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await saveSourcesMeta(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/sources");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save sources." };
  }
}

export async function upsertRssFeedAction(
  input: RssFeedConfig,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = RssFeedConfigSchema.parse(input);
    await assertSafeExternalUrl(parsed.url, { checkDns: false });
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await upsertRssFeed(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.feeds);
    revalidatePath("/sources");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save feed." };
  }
}

export async function deleteRssFeedAction(id: string, streamId?: string): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await deleteRssFeed(id, targetStreamId);
    revalidateTag(CACHE_TAGS.feeds);
    revalidatePath("/sources");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to delete feed." };
  }
}

export async function saveRubricAction(
  input: RubricConfig,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = RubricConfigSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await saveRubric(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/rubric");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save rubric." };
  }
}

export async function saveChannelsAction(
  input: ChannelsConfigInput,
  streamId?: string,
  slackWebhookUrlUpdate?: string | null,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = ChannelsConfigSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);

    if (typeof slackWebhookUrlUpdate === "string" && slackWebhookUrlUpdate.trim()) {
      await assertSafeSlackWebhookUrl(slackWebhookUrlUpdate.trim(), { checkDns: false });
      await saveSlackWebhookUrl(slackWebhookUrlUpdate.trim(), targetStreamId);
    } else if (slackWebhookUrlUpdate === null) {
      await saveSlackWebhookUrl(null, targetStreamId);
    }

    await saveChannels(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/delivery");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save channels." };
  }
}

export async function saveScheduleAction(
  input: ScheduleConfigInput,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = ScheduleConfigSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await saveSchedule(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidateTag(CACHE_TAGS.streams);
    revalidatePath("/delivery");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save schedule." };
  }
}

export async function saveEmailDesignAction(
  input: EmailDesignConfig,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = EmailDesignConfigSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await saveEmailDesign(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/delivery");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to save email design." };
  }
}

export async function saveJobSourcesAction(
  input: JobSourcesConfig,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = JobSourcesConfigSchema.parse(input);
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await saveJobSources(parsed, targetStreamId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/sources");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to save job sources.",
    };
  }
}

export async function saveAvatarAction(input: AvatarProfile): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const { activeStream } = await getActiveStreamContext(session);
    const parsed = AvatarProfileSchema.parse({ ...input, id: activeStream.avatarId });
    await saveAvatarProfile(parsed);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/avatar");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to save Avatar profile.",
    };
  }
}

export async function saveCareerProfileAction(input: CareerProfile): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const parsed = CareerProfileSchema.parse(input);
    const { activeStream } = await getActiveStreamContext(session);
    await saveCareerProfile(parsed, activeStream.avatarId);
    revalidateTag(CACHE_TAGS.config);
    revalidatePath("/sources");
    revalidatePath("/avatar");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to save career profile.",
    };
  }
}

export async function deleteArchiveEntryAction(
  normalizedUrl: string,
  streamId?: string,
): Promise<ActionResult> {
  try {
    const session = await requireOwnerApiSession();
    const targetStreamId = await resolveOwnedStreamId(session, streamId);
    await deleteArchiveEntry(normalizedUrl, targetStreamId);
    revalidateTag(CACHE_TAGS.archive);
    revalidatePath("/archive");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to delete archive entry." };
  }
}

const InviteInputSchema = z.object({
  email: z.email(),
  maxStreams: z.number().int().min(1).max(10).default(3),
  note: z.string().max(120).optional(),
});

export async function inviteUserAction(input: {
  email: string;
  maxStreams?: number;
  note?: string;
}): Promise<ActionResult> {
  try {
    const session = await requireSuperAdminApiSession();
    const parsed = InviteInputSchema.parse(input);
    await upsertInvitedUser({
      email: parsed.email,
      invitedBy: session.user.email,
      maxStreams: parsed.maxStreams,
      note: parsed.note,
    });
    revalidatePath("/admin/invites");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to invite user." };
  }
}

export async function removeInviteAction(email: string): Promise<ActionResult> {
  try {
    await requireSuperAdminApiSession();
    await removeInvitedUser(email);
    revalidatePath("/admin/invites");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Failed to revoke invite." };
  }
}
