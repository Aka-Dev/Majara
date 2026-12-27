import { fetchWithSafeRedirects, readResponseTextWithLimit } from "../scraper.js";
import { extractYouTubeVideoId } from "../sources/youtube.js";

const MAX_WATCH_HTML_BYTES = 2 * 1024 * 1024;
const MAX_CAPTION_BYTES = 1.5 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 8_000;

export interface TranscriptSegment {
  startSec: number;
  text: string;
}

export interface ExtractTranscriptOptions {
  timeoutMs?: number;
  checkDns?: boolean;
  fetchImpl?: typeof fetch;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Parses YouTube timedtext XML (<text start="12.3" dur="4.1">...</text>) into timestamped segments.
 */
export function parseYouTubeCaptionXml(xml: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const regex = /<text\b[^>]*start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(xml)) !== null) {
    const startSec = Number.parseFloat(match[1] ?? "0");
    const rawText = decodeHtmlEntities(match[2] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\[(?:Music|Applause|Laughter)\]/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!rawText || Number.isNaN(startSec)) continue;
    segments.push({ startSec: Math.max(0, Math.floor(startSec)), text: rawText });
  }

  return segments;
}

/**
 * Formats timed transcript segments with periodic [MM:SS] anchors so Gemini Stage 2
 * can cite accurate clickable timestamps for both short news clips and 60+ min talks,
 * while staying strictly within MAX_TRANSCRIPT_CHARS.
 */
export function formatTimestampedTranscript(
  segments: TranscriptSegment[],
  maxChars = MAX_TRANSCRIPT_CHARS,
): string {
  if (segments.length === 0) return "";

  const lines: string[] = [];
  let lastAnchorSec = -60;

  for (const seg of segments) {
    if (seg.startSec - lastAnchorSec >= 45) {
      lines.push(`\n[${formatClock(seg.startSec)}] ${seg.text}`);
      lastAnchorSec = seg.startSec;
    } else {
      lines.push(seg.text);
    }
  }

  const fullText = lines.join(" ").replace(/[ \t]+/g, " ").trim();
  if (fullText.length <= maxChars) {
    return fullText;
  }

  // For long talks/podcasts: preserve intro + middle core + conclusion with timestamp anchors
  const headLen = Math.floor(maxChars * 0.4);
  const midLen = Math.floor(maxChars * 0.3);
  const tailLen = maxChars - headLen - midLen - 60;
  const midStart = Math.floor((fullText.length - midLen) / 2);

  return [
    fullText.slice(0, headLen).trim(),
    "\n[...middle section...]\n",
    fullText.slice(midStart, midStart + midLen).trim(),
    "\n[...closing section...]\n",
    fullText.slice(fullText.length - tailLen).trim(),
  ].join("");
}

/**
 * Extracts caption track URL from YouTube watch page JSON, preferring English tracks.
 */
function findBestCaptionTrackUrl(watchHtml: string): string | null {
  const marker = '"captionTracks":';
  const startIdx = watchHtml.indexOf(marker);
  if (startIdx === -1) return null;

  const arrayStart = watchHtml.indexOf("[", startIdx);
  if (arrayStart === -1) return null;

  let depth = 0;
  let endIdx = -1;
  for (let i = arrayStart; i < Math.min(watchHtml.length, arrayStart + 100_000); i++) {
    const ch = watchHtml[i];
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx === -1) return null;

  try {
    const tracks = JSON.parse(watchHtml.slice(arrayStart, endIdx + 1)) as Array<{
      baseUrl?: string;
      languageCode?: string;
      kind?: string;
    }>;
    if (!Array.isArray(tracks) || tracks.length === 0) return null;

    const preferred =
      tracks.find((t) => t.languageCode?.startsWith("en") && t.kind !== "asr") ??
      tracks.find((t) => t.languageCode?.startsWith("en")) ??
      tracks.find((t) => t.languageCode?.startsWith("fr")) ??
      tracks.find((t) => t.languageCode?.startsWith("ar")) ??
      tracks[0];

    return preferred?.baseUrl ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetches and formats timed captions for a YouTube video URL.
 * Returns null gracefully when captions are disabled or unreachable so caller falls back to description.
 */
export async function extractYouTubeTranscript(
  videoUrl: string,
  options: ExtractTranscriptOptions = {},
): Promise<string | null> {
  const videoId = extractYouTubeVideoId(videoUrl);
  if (!videoId) return null;

  const timeoutMs = options.timeoutMs ?? 8_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const canonicalWatchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const { response: watchRes } = await fetchWithSafeRedirects(canonicalWatchUrl, {
      timeoutMs,
      maxRedirects: 3,
      checkDns,
      fetchImpl,
    });
    if (!watchRes.ok) return null;

    const watchHtml = await readResponseTextWithLimit(watchRes, MAX_WATCH_HTML_BYTES);
    const captionUrl = findBestCaptionTrackUrl(watchHtml);
    if (!captionUrl) return null;

    const { response: capRes } = await fetchWithSafeRedirects(captionUrl, {
      timeoutMs,
      maxRedirects: 2,
      checkDns,
      fetchImpl,
    });
    if (!capRes.ok) return null;

    const captionXml = await readResponseTextWithLimit(capRes, MAX_CAPTION_BYTES);
    const segments = parseYouTubeCaptionXml(captionXml);
    const formatted = formatTimestampedTranscript(segments);

    return formatted.length >= 120 ? formatted : null;
  } catch (error) {
    console.warn(
      `[YouTube Transcript] Fallback to description for ${videoId}:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}
