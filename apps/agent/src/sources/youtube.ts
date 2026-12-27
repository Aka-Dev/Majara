import { fetchWithSafeRedirects, readResponseTextWithLimit } from "../scraper.js";

const YOUTUBE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const MAX_CHANNEL_HTML_BYTES = 2 * 1024 * 1024;

export interface ResolveYouTubeOptions {
  timeoutMs?: number;
  checkDns?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Extracts a canonical 11-char YouTube videoId from watch, short, embed, or youtu.be URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com") {
      const vParam = url.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts a YouTube UC... channel_id from channel page HTML metadata.
 */
export function extractChannelIdFromHtml(html: string): string | null {
  const patterns = [
    /"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/,
    /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/,
    /channel_id=(UC[A-Za-z0-9_-]{22})/,
    /https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/,
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1] && YOUTUBE_CHANNEL_ID_RE.test(match[1])) {
      return match[1];
    }
  }
  return null;
}

/**
 * Resolves a YouTube @handle, /channel/UC..., /feeds/videos.xml?channel_id=...,
 * or playlist URL into a canonical native YouTube Atom feed URL.
 */
export async function resolveYouTubeFeedUrl(
  rawInput: string,
  options: ResolveYouTubeOptions = {},
): Promise<{ feedUrl: string; channelId?: string }> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("YouTube channel URL or @handle is required.");
  }

  // Direct @handle shorthand -> https://www.youtube.com/@handle
  const normalizedUrl = trimmed.startsWith("@")
    ? `https://www.youtube.com/${trimmed}`
    : YOUTUBE_CHANNEL_ID_RE.test(trimmed)
      ? `https://www.youtube.com/channel/${trimmed}`
      : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    throw new Error(`Invalid YouTube channel reference: "${rawInput}"`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "youtube.com" && host !== "m.youtube.com") {
    throw new Error(`Expected a youtube.com URL or @handle, got "${parsed.hostname}"`);
  }

  // Already a native Atom feed URL
  if (parsed.pathname === "/feeds/videos.xml") {
    const cid = parsed.searchParams.get("channel_id");
    const pid = parsed.searchParams.get("playlist_id");
    if (cid && YOUTUBE_CHANNEL_ID_RE.test(cid)) {
      return {
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`,
        channelId: cid,
      };
    }
    if (pid) {
      return {
        feedUrl: `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(pid)}`,
      };
    }
  }

  // Direct /channel/UC... URL
  const channelMatch = parsed.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})/);
  if (channelMatch?.[1]) {
    return {
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelMatch[1]}`,
      channelId: channelMatch[1],
    };
  }

  // Playlist URL -> native playlist Atom feed
  const listId = parsed.searchParams.get("list");
  if (listId && /^[A-Za-z0-9_-]+$/.test(listId)) {
    return {
      feedUrl: `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(listId)}`,
    };
  }

  // Resolve @handle or /c/... by fetching channel page with SSRF guard
  const { response } = await fetchWithSafeRedirects(parsed.toString(), {
    timeoutMs: options.timeoutMs ?? 8_000,
    maxRedirects: 3,
    checkDns: options.checkDns ?? true,
    fetchImpl: options.fetchImpl ?? fetch,
  });

  if (!response.ok) {
    throw new Error(`YouTube channel lookup failed with HTTP ${response.status}`);
  }

  const html = await readResponseTextWithLimit(response, MAX_CHANNEL_HTML_BYTES);
  const channelId = extractChannelIdFromHtml(html);
  if (!channelId) {
    throw new Error(
      `Could not resolve YouTube channel_id from "${rawInput}". Try pasting the /channel/UC... URL or native feed URL.`,
    );
  }

  return {
    feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
    channelId,
  };
}
