import {
  ResourceSchema,
  type AtsBoardEntry,
  type JobMarketCode,
  type JobSourcesConfig,
  type Resource,
} from "@newsletter/core";
import { fetchWithSafeRedirects, readResponseTextWithLimit } from "../../scraper.js";
import type { PortalFetchOptions } from "./morocco-portals.js";

const MAX_JSON_BYTES = 3 * 1024 * 1024;
const MAX_SNIPPET_LENGTH = 700;

function cleanSnippet(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const text = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > MAX_SNIPPET_LENGTH ? `${text.slice(0, MAX_SNIPPET_LENGTH - 3)}...` : text;
}

const MARKET_LOCATION_PATTERNS: Record<JobMarketCode, RegExp> = {
  MA: /\b(morocco|maroc|casablanca|rabat|tanger|tangier|marrakech|f[eè]s|agadir|k[eé]nitra|oujda|mohammedia|technopolis|nearshore|remote[\s,\-/]*(emea|worldwide|global|anywhere)|emea[\s,\-/]*remote)\b/i,
  FR: /\b(france|paris|lyon|marseille|toulouse|nantes|bordeaux|lille|remote[\s,\-/]*(france|eu|emea))\b/i,
  REMOTE_EU: /\b(remote|télétravail).*(europe|eu|emea|cet|utc|worldwide|anywhere)|\b(europe|emea)[\s,\-/]*remote\b/i,
  GCC: /\b(uae|dubai|abu dhabi|saudi|riyadh|jeddah|qatar|doha|kuwait|bahrain|oman|gcc|mena)\b/i,
  GLOBAL: /.+/i,
};

export function matchesMarketLocation(
  locationText: string,
  countryCode: string | undefined,
  market: JobMarketCode,
  isRemoteFlag = false,
): boolean {
  if (market === "GLOBAL") return true;
  const code = (countryCode ?? "").trim().toUpperCase();
  if (market === "MA" && code === "MA") return true;
  if (market === "FR" && code === "FR") return true;
  if (market === "GCC" && ["AE", "SA", "QA", "KW", "BH", "OM"].includes(code)) return true;

  const combined = `${locationText} ${isRemoteFlag ? "remote" : ""}`.trim();
  return MARKET_LOCATION_PATTERNS[market].test(combined);
}

function matchesKeywords(text: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.trim().toLowerCase()));
}

/**
 * Parses SmartRecruiters public postings JSON (`api.smartrecruiters.com/v1/companies/{token}/postings`).
 */
export function parseSmartRecruitersPostings(
  payload: unknown,
  companyLabel: string,
  market: JobMarketCode,
  keywords: string[] = [],
  cutoffMs = 0,
): Resource[] {
  const content = (payload as { content?: Array<Record<string, unknown>> })?.content;
  if (!Array.isArray(content)) return [];
  const results: Resource[] = [];

  for (const item of content) {
    const id = String(item.id ?? "");
    const title = String(item.name ?? "").trim();
    const companyObj = item.company as { identifier?: string; name?: string } | undefined;
    const companyName = companyObj?.name?.trim() || companyLabel;
    const companySlug = companyObj?.identifier?.trim() || companyLabel.toLowerCase().replace(/\s+/g, "");
    const loc = item.location as
      | { city?: string; country?: string; remote?: boolean; hybrid?: boolean; fullLocation?: string }
      | undefined;
    const locationStr = [loc?.city, loc?.country, loc?.fullLocation].filter(Boolean).join(", ");
    const releasedDate = String(item.releasedDate ?? new Date().toISOString());
    const publishedMs = new Date(releasedDate).getTime();

    if (!id || !title) continue;
    if (cutoffMs > 0 && !Number.isNaN(publishedMs) && publishedMs < cutoffMs) continue;
    if (!matchesMarketLocation(locationStr, loc?.country, market, Boolean(loc?.remote))) continue;
    if (!matchesKeywords(`${title} ${locationStr}`, keywords)) continue;

    const url = `https://jobs.smartrecruiters.com/${encodeURIComponent(companySlug)}/${encodeURIComponent(id)}`;
    const workMode = loc?.remote ? "remote" : loc?.hybrid ? "hybrid" : "unspecified";

    const parsed = ResourceSchema.safeParse({
      id: `sr-${companySlug}-${id}`,
      title: `${title} — ${companyName}`,
      url,
      sourceName: `SmartRecruiters (${companyName})`,
      sourceType: "job",
      publishedAt: Number.isNaN(publishedMs) ? new Date().toISOString() : new Date(publishedMs).toISOString(),
      snippet: cleanSnippet(`${title} at ${companyName}. Location: ${locationStr || "Morocco"}.`),
      jobMeta: {
        market,
        companyName,
        city: loc?.city || locationStr || undefined,
        workMode,
        employerType: "unknown",
      },
    });
    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

/**
 * Parses Greenhouse public board JSON (`boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`).
 */
export function parseGreenhouseJobs(
  payload: unknown,
  companyLabel: string,
  market: JobMarketCode,
  keywords: string[] = [],
  cutoffMs = 0,
): Resource[] {
  const jobs = (payload as { jobs?: Array<Record<string, unknown>> })?.jobs;
  if (!Array.isArray(jobs)) return [];
  const results: Resource[] = [];

  for (const job of jobs) {
    const id = String(job.id ?? "");
    const title = String(job.title ?? "").trim();
    const url = String(job.absolute_url ?? "").trim();
    const locName = String((job.location as { name?: string } | undefined)?.name ?? "");
    const updatedAt = String(job.updated_at ?? new Date().toISOString());
    const publishedMs = new Date(updatedAt).getTime();
    const contentText = cleanSnippet(String(job.content ?? ""));

    if (!id || !title || !url) continue;
    if (cutoffMs > 0 && !Number.isNaN(publishedMs) && publishedMs < cutoffMs) continue;
    if (!matchesMarketLocation(locName, undefined, market)) continue;
    if (!matchesKeywords(`${title} ${contentText ?? ""}`, keywords)) continue;

    const workMode = /remote/i.test(locName) ? "remote" : /hybrid/i.test(locName) ? "hybrid" : "unspecified";
    const parsed = ResourceSchema.safeParse({
      id: `gh-${companyLabel}-${id}`,
      title: `${title} — ${companyLabel}`,
      url,
      sourceName: `Greenhouse (${companyLabel})`,
      sourceType: "job",
      publishedAt: Number.isNaN(publishedMs) ? new Date().toISOString() : new Date(publishedMs).toISOString(),
      snippet: contentText,
      jobMeta: {
        market,
        companyName: companyLabel,
        city: locName || undefined,
        workMode,
        employerType: "final_client",
      },
    });
    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

/**
 * Parses Lever public postings JSON (`api.lever.co/v0/postings/{token}?mode=json`).
 */
export function parseLeverPostings(
  payload: unknown,
  companyLabel: string,
  market: JobMarketCode,
  keywords: string[] = [],
  cutoffMs = 0,
): Resource[] {
  if (!Array.isArray(payload)) return [];
  const results: Resource[] = [];

  for (const item of payload as Array<Record<string, unknown>>) {
    const id = String(item.id ?? "");
    const title = String(item.text ?? "").trim();
    const url = String(item.hostedUrl ?? "").trim();
    const categories = item.categories as { location?: string; commitment?: string } | undefined;
    const locName = categories?.location ?? "";
    const createdAt = typeof item.createdAt === "number" ? item.createdAt : Date.now();
    const snippet = cleanSnippet(String(item.descriptionPlain ?? item.description ?? ""));

    if (!id || !title || !url) continue;
    if (cutoffMs > 0 && createdAt < cutoffMs) continue;
    if (!matchesMarketLocation(locName, undefined, market)) continue;
    if (!matchesKeywords(`${title} ${snippet ?? ""}`, keywords)) continue;

    const parsed = ResourceSchema.safeParse({
      id: `lever-${companyLabel}-${id}`,
      title: `${title} — ${companyLabel}`,
      url,
      sourceName: `Lever (${companyLabel})`,
      sourceType: "job",
      publishedAt: new Date(createdAt).toISOString(),
      snippet,
      jobMeta: {
        market,
        companyName: companyLabel,
        city: locName || undefined,
        workMode: /remote/i.test(locName) ? "remote" : /hybrid/i.test(locName) ? "hybrid" : "unspecified",
        contractType: categories?.commitment,
        employerType: "final_client",
      },
    });
    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

/**
 * Parses Ashby public job board JSON (`api.ashbyhq.com/posting-api/job-board/{token}`).
 */
export function parseAshbyJobs(
  payload: unknown,
  companyLabel: string,
  market: JobMarketCode,
  keywords: string[] = [],
  cutoffMs = 0,
): Resource[] {
  const jobs = (payload as { jobs?: Array<Record<string, unknown>> })?.jobs;
  if (!Array.isArray(jobs)) return [];
  const results: Resource[] = [];

  for (const job of jobs) {
    const id = String(job.id ?? "");
    const title = String(job.title ?? "").trim();
    const url = String(job.jobUrl ?? "").trim();
    const locName = String(job.location ?? "");
    const isRemote = Boolean(job.isRemote);
    const publishedAt = String(job.publishedAt ?? new Date().toISOString());
    const publishedMs = new Date(publishedAt).getTime();
    const snippet = cleanSnippet(String(job.descriptionPlain ?? job.descriptionHtml ?? ""));

    if (!id || !title || !url) continue;
    if (cutoffMs > 0 && !Number.isNaN(publishedMs) && publishedMs < cutoffMs) continue;
    if (!matchesMarketLocation(locName, undefined, market, isRemote)) continue;
    if (!matchesKeywords(`${title} ${snippet ?? ""}`, keywords)) continue;

    const parsed = ResourceSchema.safeParse({
      id: `ashby-${companyLabel}-${id}`,
      title: `${title} — ${companyLabel}`,
      url,
      sourceName: `Ashby (${companyLabel})`,
      sourceType: "job",
      publishedAt: Number.isNaN(publishedMs) ? new Date().toISOString() : new Date(publishedMs).toISOString(),
      snippet,
      jobMeta: {
        market,
        companyName: companyLabel,
        city: locName || undefined,
        workMode: isRemote ? "remote" : "unspecified",
        employerType: "startup",
      },
    });
    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

async function fetchSingleAtsBoard(
  board: AtsBoardEntry,
  market: JobMarketCode,
  keywords: string[],
  cutoffMs: number,
  options: PortalFetchOptions,
): Promise<Resource[]> {
  const token = encodeURIComponent(board.companyToken.trim());
  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;

  let url = "";
  if (board.provider === "smartrecruiters") {
    const countryParam = market === "MA" ? "&country=ma" : market === "FR" ? "&country=fr" : "";
    url = `https://api.smartrecruiters.com/v1/companies/${token}/postings?limit=50${countryParam}`;
  } else if (board.provider === "greenhouse") {
    url = `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
  } else if (board.provider === "lever") {
    url = `https://api.lever.co/v0/postings/${token}?mode=json`;
  } else {
    url = `https://api.ashbyhq.com/posting-api/job-board/${token}`;
  }

  const { response } = await fetchWithSafeRedirects(url, {
    timeoutMs,
    maxRedirects: 2,
    checkDns,
    fetchImpl,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const text = await readResponseTextWithLimit(response, MAX_JSON_BYTES);
  const json = JSON.parse(text) as unknown;

  if (board.provider === "smartrecruiters") {
    return parseSmartRecruitersPostings(json, board.label, market, keywords, cutoffMs);
  }
  if (board.provider === "greenhouse") {
    return parseGreenhouseJobs(json, board.label, market, keywords, cutoffMs);
  }
  if (board.provider === "lever") {
    return parseLeverPostings(json, board.label, market, keywords, cutoffMs);
  }
  return parseAshbyJobs(json, board.label, market, keywords, cutoffMs);
}

export async function fetchAtsBoardJobs(
  config: JobSourcesConfig,
  lookbackDays: number,
  options: PortalFetchOptions = {},
): Promise<Resource[]> {
  const enabledBoards = config.atsBoards.filter((b) => b.enabled);
  if (enabledBoards.length === 0) return [];

  const cutoffMs = Date.now() - Math.max(lookbackDays, 7) * 24 * 60 * 60 * 1000;
  const settled = await Promise.allSettled(
    enabledBoards.map((board) =>
      fetchSingleAtsBoard(board, config.market, config.keywords, cutoffMs, options),
    ),
  );

  const all: Resource[] = [];
  settled.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      all.push(...res.value);
    } else {
      console.warn(
        `[Jobs:ATS] Failed "${enabledBoards[idx]?.label ?? "unknown"}":`,
        res.reason instanceof Error ? res.reason.message : res.reason,
      );
    }
  });
  return all;
}

/**
 * Fetches recent comments from the latest monthly "Ask HN: Who is hiring?" thread
 * filtered by the active market & keywords.
 */
export async function fetchHnWhoIsHiringJobs(
  config: JobSourcesConfig,
  lookbackDays: number,
  options: PortalFetchOptions = {},
): Promise<Resource[]> {
  if (!config.portals.hnWhoIsHiring) return [];
  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const searchUrl =
      "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=Who%20is%20hiring&hitsPerPage=1";
    const { response: storyRes } = await fetchWithSafeRedirects(searchUrl, {
      timeoutMs,
      maxRedirects: 2,
      checkDns,
      fetchImpl,
    });
    if (!storyRes.ok) return [];
    const storyData = JSON.parse(await readResponseTextWithLimit(storyRes, 512_000)) as {
      hits?: Array<{ objectID?: string }>;
    };
    const storyId = storyData.hits?.[0]?.objectID;
    if (!storyId) return [];

    const cutoffSec = Math.floor((Date.now() - lookbackDays * 24 * 60 * 60 * 1000) / 1000);
    const commentsUrl = `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${encodeURIComponent(storyId)}&numericFilters=created_at_i>${cutoffSec}&hitsPerPage=60`;
    const { response: commentsRes } = await fetchWithSafeRedirects(commentsUrl, {
      timeoutMs,
      maxRedirects: 2,
      checkDns,
      fetchImpl,
    });
    if (!commentsRes.ok) return [];

    const commentsData = JSON.parse(await readResponseTextWithLimit(commentsRes, MAX_JSON_BYTES)) as {
      hits?: Array<{
        objectID?: string;
        parent_id?: number;
        comment_text?: string;
        created_at?: string;
      }>;
    };

    const results: Resource[] = [];
    for (const hit of commentsData.hits ?? []) {
      if (!hit.objectID || !hit.comment_text) continue;
      if (hit.parent_id && String(hit.parent_id) !== storyId) continue; // Top-level job posts only
      const text = cleanSnippet(hit.comment_text);
      if (!text) continue;

      if (!matchesMarketLocation(text, undefined, config.market)) continue;
      if (!matchesKeywords(text, config.keywords)) continue;

      const firstLine = text.split("|").slice(0, 3).join(" | ").slice(0, 140);
      const parsed = ResourceSchema.safeParse({
        id: `hn-hiring-${hit.objectID}`,
        title: firstLine || "HN Who is Hiring Opportunity",
        url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        sourceName: "HN Who is Hiring",
        sourceType: "job",
        publishedAt: hit.created_at ?? new Date().toISOString(),
        snippet: text,
        jobMeta: {
          market: config.market,
          workMode: /remote/i.test(text) ? "remote" : /hybrid/i.test(text) ? "hybrid" : "unspecified",
          employerType: "startup",
        },
      });
      if (parsed.success) results.push(parsed.data);
    }

    return results;
  } catch (error) {
    console.warn(
      "[Jobs:HN Hiring] Fetch failed:",
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}
