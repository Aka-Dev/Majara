import { DEFAULT_STREAM_ID, type MajaraStreamSummary } from "@newsletter/core";
import { cookies } from "next/headers";
import { requireOwnerSession, type OwnerSession } from "./auth-guard";
import { getCachedStreams } from "./queries";

export const STREAM_COOKIE_NAME = "majara_stream_id";

export interface ActiveStreamContext {
  activeStream: MajaraStreamSummary;
  streams: MajaraStreamSummary[];
}

export async function getActiveStreamContext(
  providedSession?: OwnerSession,
): Promise<ActiveStreamContext> {
  const session = providedSession ?? (await requireOwnerSession());
  const [cookieStore, streams] = await Promise.all([
    cookies(),
    getCachedStreams(
      session.user.id,
      session.isOwnerAdmin,
      session.user.name,
      session.user.email,
    ),
  ]);
  const requestedId = cookieStore.get(STREAM_COOKIE_NAME)?.value?.trim();

  const matched =
    (requestedId ? streams.find((s) => s.id === requestedId) : undefined) ??
    streams.find((s) => s.id === DEFAULT_STREAM_ID) ??
    streams[0];

  if (!matched) {
    throw new Error("No Majara stream found for this account.");
  }

  return {
    activeStream: matched,
    streams,
  };
}
