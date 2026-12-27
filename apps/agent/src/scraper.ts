import {
  assertSafeExternalUrl,
  type EnrichedCandidate,
  type TriagedResource,
} from "@newsletter/core";
import { Readability } from "@mozilla/readability";
import { JSDOM, VirtualConsole } from "jsdom";
import { extractYouTubeTranscript } from "./extractors/youtube-transcript.js";
import { cleanReleaseNotesText } from "./sources/github-releases.js";

const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap to protect serverless memory
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_CONCURRENCY = 5;
const MAX_ARTICLE_CHARS = 6_000;
const MIN_USEFUL_CHARS = 250;

export interface ExtractArticlesOptions {
  timeoutMs?: number;
  concurrency?: number;
  maxHtmlBytes?: number;
  maxRedirects?: number;
  checkDns?: boolean;
  fetchImpl?: typeof fetch;
}

function createQuietVirtualConsole(): VirtualConsole {
  const vc = new VirtualConsole();
  vc.on("jsdomError", () => {
    // Ignore stylesheet/script parse noise during Readability extraction
  });
  return vc;
}

function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function fetchWithSafeRedirects(
  rawUrl: string,
  options: {
    timeoutMs: number;
    maxRedirects: number;
    checkDns: boolean;
    fetchImpl: typeof fetch;
  },
): Promise<{ response: Response; finalUrl: URL }> {
  let currentUrl = await assertSafeExternalUrl(rawUrl, { checkDns: options.checkDns });

  for (let hop = 0; hop <= options.maxRedirects; hop++) {
    const response = await options.fetchImpl(currentUrl, {
      signal: AbortSignal.timeout(options.timeoutMs),
      redirect: "manual",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`HTTP ${response.status} redirect missing Location header`);
      }
      if (hop === options.maxRedirects) {
        throw new Error(`Exceeded maximum redirects (${options.maxRedirects})`);
      }
      const nextRawUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeExternalUrl(nextRawUrl, { checkDns: options.checkDns });
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error(`Exceeded maximum redirects (${options.maxRedirects})`);
}

export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isNaN(declaredLength) && declaredLength > maxBytes) {
      throw new Error(`Response too large (${declaredLength} bytes > ${maxBytes} limit)`);
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`Response body exceeded ${maxBytes} bytes limit`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response body exceeded ${maxBytes} bytes limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

async function extractSingleArticle(
  candidate: TriagedResource,
  options: Required<ExtractArticlesOptions>,
): Promise<EnrichedCandidate> {
  const fallbackText =
    candidate.resource.snippet ??
    `Title only (no snippet available): ${candidate.resource.title}`;

  // Route YouTube videos to timed transcript extractor (never Readability on YouTube SPA HTML)
  if (candidate.resource.sourceType === "youtube") {
    const transcript = await extractYouTubeTranscript(candidate.resource.url, {
      timeoutMs: options.timeoutMs,
      checkDns: options.checkDns,
      fetchImpl: options.fetchImpl,
    });
    if (transcript) {
      return {
        ...candidate,
        extractedText: transcript,
        extractionStatus: "full_text",
      };
    }
    return {
      ...candidate,
      extractedText: fallbackText,
      extractionStatus: "fallback_snippet",
    };
  }

  // Route GitHub Releases with rich Atom notes directly through release cleaner
  if (
    candidate.resource.sourceType === "release" &&
    candidate.resource.snippet &&
    candidate.resource.snippet.length >= MIN_USEFUL_CHARS
  ) {
    return {
      ...candidate,
      extractedText: cleanReleaseNotesText(candidate.resource.snippet, MAX_ARTICLE_CHARS),
      extractionStatus: "full_text",
    };
  }

  try {
    // SSRF guard: ensure HTTPS and block private/internal/metadata IPs on initial URL and every redirect hop
    const { response, finalUrl } = await fetchWithSafeRedirects(candidate.resource.url, {
      timeoutMs: options.timeoutMs,
      maxRedirects: options.maxRedirects,
      checkDns: options.checkDns,
      fetchImpl: options.fetchImpl,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      throw new Error(`Unsupported content-type: ${contentType || "unknown"}`);
    }

    const html = await readResponseTextWithLimit(response, options.maxHtmlBytes);
    const dom = new JSDOM(html, {
      url: finalUrl.toString(),
      virtualConsole: createQuietVirtualConsole(),
    });

    const reader = new Readability(dom.window.document);
    const parsed = reader.parse();
    const cleaned = parsed?.textContent ? cleanText(parsed.textContent) : "";

    dom.window.close();

    if (cleaned.length < MIN_USEFUL_CHARS) {
      throw new Error(`Extracted text too short (${cleaned.length} chars)`);
    }

    const truncated =
      cleaned.length > MAX_ARTICLE_CHARS
        ? `${cleaned.slice(0, MAX_ARTICLE_CHARS)}\n\n[Truncated for length]`
        : cleaned;

    return {
      ...candidate,
      extractedText: truncated,
      extractionStatus: "full_text",
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn(
      `[Scraper] Fallback to snippet for "${candidate.resource.title}" (${msg})`,
    );
    return {
      ...candidate,
      extractedText: fallbackText,
      extractionStatus: "fallback_snippet",
    };
  }
}

export async function extractArticles(
  candidates: TriagedResource[],
  options: ExtractArticlesOptions = {},
): Promise<EnrichedCandidate[]> {
  if (candidates.length === 0) {
    return [];
  }

  const resolved: Required<ExtractArticlesOptions> = {
    timeoutMs: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
    concurrency: Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY),
    maxHtmlBytes: options.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES,
    maxRedirects: options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    checkDns: options.checkDns ?? true,
    fetchImpl: options.fetchImpl ?? fetch,
  };

  const results: EnrichedCandidate[] = new Array(candidates.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < candidates.length) {
      const current = nextIndex++;
      const candidate = candidates[current];
      if (candidate) {
        results[current] = await extractSingleArticle(candidate, resolved);
      }
    }
  }

  const workerCount = Math.min(resolved.concurrency, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
