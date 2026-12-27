import {
  ResourceSchema,
  type JobMarketCode,
  type JobSourcesConfig,
  type Resource,
  type RssFeedConfig,
} from "@newsletter/core";
import { JSDOM, VirtualConsole } from "jsdom";
import Parser from "rss-parser";
import { fetchWithSafeRedirects, readResponseTextWithLimit } from "../../scraper.js";

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_SNIPPET_LENGTH = 600;

const rssParser = new Parser();

function createQuietConsole(): VirtualConsole {
  const vc = new VirtualConsole();
  vc.on("jsdomError", () => {});
  return vc;
}

function cleanText(raw: string | null | undefined, maxLen = MAX_SNIPPET_LENGTH): string {
  if (!raw) return "";
  const cleaned = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

/**
 * Detects CAPTCHA / Cloudflare Turnstile / anti-bot challenge responses so the
 * ingestion adapter degrades gracefully without ever attempting to bypass gates.
 */
export function isAntiBotChallenge(status: number, body: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    return true;
  }
  const lower = body.slice(0, 8_000).toLowerCase();
  return (
    lower.includes("cf-turnstile") ||
    lower.includes("challenge-platform") ||
    lower.includes("just a moment...") ||
    lower.includes("g-recaptcha") ||
    lower.includes("hcaptcha") ||
    lower.includes("verify you are human")
  );
}

function inferWorkMode(text: string): "remote" | "hybrid" | "onsite" | "unspecified" {
  const lower = text.toLowerCase();
  if (/full\s*remote|100%\s*(télétravail|remote)|télétravail\s*total/.test(lower)) {
    return "remote";
  }
  if (/hybride|hybrid|télétravail\s*(partiel|oui|flexible)|remote\s*friendly/.test(lower)) {
    return "hybrid";
  }
  if (/présentiel|sur\s*site|on-?site/.test(lower)) {
    return "onsite";
  }
  if (/télétravail|remote/.test(lower)) {
    return "remote";
  }
  return "unspecified";
}

function inferContractType(text: string): string | undefined {
  const upper = text.toUpperCase();
  if (/\bCDI\b/.test(upper)) return "CDI";
  if (/\bFREELANCE\b|\bINDÉPENDANT\b/.test(upper)) return "Freelance";
  if (/\bCDD\b/.test(upper)) return "CDD";
  if (/\bANAPEC\b/.test(upper)) return "ANAPEC";
  if (/\bSTAGE\b|\bPFE\b/.test(upper)) return "Stage / PFE";
  return undefined;
}

function inferEmployerType(text: string): "final_client" | "esn_ssii" | "startup" | "unknown" {
  const lower = text.toLowerCase();
  if (/\besn\b|\bssii\b|nearshore|cabinet de recrutement|société de services/.test(lower)) {
    return "esn_ssii";
  }
  if (/startup|scale-?up/.test(lower)) {
    return "startup";
  }
  if (/client final|éditeur de logiciel|banque|fintech/.test(lower)) {
    return "final_client";
  }
  return "unknown";
}

function extractCity(text: string): string | undefined {
  const cities = [
    "Casablanca",
    "Rabat",
    "Tanger",
    "Tangier",
    "Marrakech",
    "Fès",
    "Fes",
    "Agadir",
    "Kénitra",
    "Kenitra",
    "Mohammedia",
    "Oujda",
    "Meknès",
    "Tétouan",
    "Technopolis",
    "Benguerir",
  ];
  const lower = text.toLowerCase();
  return cities.find((city) => lower.includes(city.toLowerCase()));
}

function matchesAnyKeyword(text: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.trim().toLowerCase()));
}

/**
 * Parses public ReKrute.com IT/Engineering HTML listing cards into normalized Resources.
 */
export function parseRekruteListingHtml(
  html: string,
  baseUrl = "https://www.rekrute.com",
  keywords: string[] = [],
  market: JobMarketCode = "MA",
): Resource[] {
  const dom = new JSDOM(html, { url: baseUrl, virtualConsole: createQuietConsole() });
  const doc = dom.window.document;
  const cards = doc.querySelectorAll("li.post-id, .job-item, article.offer-card");
  const resources: Resource[] = [];
  const nowIso = new Date().toISOString();

  cards.forEach((card, idx) => {
    const titleAnchor = card.querySelector("a.titreJob, h2 a, h3 a") as HTMLAnchorElement | null;
    const rawHref = titleAnchor?.getAttribute("href")?.trim();
    const rawTitle = cleanText(titleAnchor?.textContent, 180);
    if (!rawHref || !rawTitle) return;

    let absoluteUrl: string;
    try {
      absoluteUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      return;
    }

    const companyEl = card.querySelector("img[alt], .company-name, .entreprise");
    const companyName = cleanText(
      companyEl?.getAttribute("alt") ?? companyEl?.textContent,
      80,
    ) || undefined;
    const fullCardText = cleanText(card.textContent, 800);

    if (!matchesAnyKeyword(`${rawTitle} ${fullCardText}`, keywords)) {
      return;
    }

    const city = extractCity(fullCardText);
    const workMode = inferWorkMode(fullCardText);
    const contractType = inferContractType(fullCardText);
    const employerType = inferEmployerType(fullCardText);
    const displayTitle = companyName && !rawTitle.toLowerCase().includes(companyName.toLowerCase())
      ? `${rawTitle} — ${companyName}`
      : rawTitle;

    const parsed = ResourceSchema.safeParse({
      id: `rekrute-ma-${idx}-${Buffer.from(absoluteUrl).toString("base64url").slice(0, 16)}`,
      title: displayTitle,
      url: absoluteUrl,
      sourceName: "ReKrute.com (MA)",
      sourceType: "job",
      publishedAt: nowIso,
      snippet: fullCardText,
      jobMeta: {
        market,
        companyName,
        city,
        workMode,
        contractType,
        employerType,
      },
    });
    if (parsed.success) {
      resources.push(parsed.data);
    }
  });

  dom.window.close();
  return resources;
}

/**
 * Parses public Emploi.ma IT/SSII HTML listing cards into normalized Resources.
 */
export function parseEmploiMaListingHtml(
  html: string,
  baseUrl = "https://www.emploi.ma",
  keywords: string[] = [],
  market: JobMarketCode = "MA",
): Resource[] {
  const dom = new JSDOM(html, { url: baseUrl, virtualConsole: createQuietConsole() });
  const doc = dom.window.document;
  const cards = doc.querySelectorAll(".card-job, .job-description-wrapper, article.job-listing");
  const resources: Resource[] = [];
  const nowIso = new Date().toISOString();

  cards.forEach((card, idx) => {
    const titleAnchor = card.querySelector("h3 a, h2 a, a.card-job-title") as HTMLAnchorElement | null;
    const rawHref = titleAnchor?.getAttribute("href")?.trim();
    const rawTitle = cleanText(titleAnchor?.textContent, 180);
    if (!rawHref || !rawTitle) return;

    let absoluteUrl: string;
    try {
      absoluteUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      return;
    }

    const companyName = cleanText(
      card.querySelector(".card-job-company, .company-name, .job-recruiter a")?.textContent,
      80,
    ) || undefined;
    const fullCardText = cleanText(card.textContent, 800);

    if (!matchesAnyKeyword(`${rawTitle} ${fullCardText}`, keywords)) {
      return;
    }

    const city = extractCity(fullCardText);
    const workMode = inferWorkMode(fullCardText);
    const contractType = inferContractType(fullCardText);
    const employerType = inferEmployerType(fullCardText);
    const displayTitle = companyName && !rawTitle.toLowerCase().includes(companyName.toLowerCase())
      ? `${rawTitle} — ${companyName}`
      : rawTitle;

    const parsed = ResourceSchema.safeParse({
      id: `emploima-${idx}-${Buffer.from(absoluteUrl).toString("base64url").slice(0, 16)}`,
      title: displayTitle,
      url: absoluteUrl,
      sourceName: "Emploi.ma (MA)",
      sourceType: "job",
      publishedAt: nowIso,
      snippet: fullCardText,
      jobMeta: {
        market,
        companyName,
        city,
        workMode,
        contractType,
        employerType,
      },
    });
    if (parsed.success) {
      resources.push(parsed.data);
    }
  });

  dom.window.close();
  return resources;
}

export interface PortalFetchOptions {
  timeoutMs?: number;
  checkDns?: boolean;
  fetchImpl?: typeof fetch;
}

export async function fetchRekruteMoroccoJobs(
  config: JobSourcesConfig,
  options: PortalFetchOptions = {},
): Promise<Resource[]> {
  if (!config.portals.rekruteMa) return [];
  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;
  const results: Resource[] = [];

  for (let page = 1; page <= config.maxPagesPerPortal; page++) {
    const url = `https://www.rekrute.com/offres.html?s=1&p=${page}&o=1&sectorId%5B0%5D=24`;
    try {
      const { response } = await fetchWithSafeRedirects(url, {
        timeoutMs,
        maxRedirects: 3,
        checkDns,
        fetchImpl,
      });
      const html = await readResponseTextWithLimit(response, MAX_HTML_BYTES);
      if (isAntiBotChallenge(response.status, html)) {
        console.warn(`[Jobs:ReKrute] Challenge/HTTP ${response.status} detected on page ${page} — skipping cleanly.`);
        break;
      }
      if (!response.ok) {
        console.warn(`[Jobs:ReKrute] HTTP ${response.status} on page ${page}.`);
        break;
      }
      const parsed = parseRekruteListingHtml(html, "https://www.rekrute.com", config.keywords, config.market);
      results.push(...parsed);
      if (parsed.length === 0) break;
    } catch (error) {
      console.warn(
        `[Jobs:ReKrute] Fetch failed on page ${page}:`,
        error instanceof Error ? error.message : error,
      );
      break;
    }
  }

  return results;
}

export async function fetchEmploiMaJobs(
  config: JobSourcesConfig,
  options: PortalFetchOptions = {},
): Promise<Resource[]> {
  if (!config.portals.emploiMa) return [];
  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;
  const results: Resource[] = [];

  for (let page = 0; page < config.maxPagesPerPortal; page++) {
    const url =
      page === 0
        ? "https://www.emploi.ma/recherche-jobs-maroc/informatique"
        : `https://www.emploi.ma/recherche-jobs-maroc/informatique?page=${page}`;
    try {
      const { response } = await fetchWithSafeRedirects(url, {
        timeoutMs,
        maxRedirects: 3,
        checkDns,
        fetchImpl,
      });
      const html = await readResponseTextWithLimit(response, MAX_HTML_BYTES);
      if (isAntiBotChallenge(response.status, html)) {
        console.warn(`[Jobs:Emploi.ma] Challenge/HTTP ${response.status} detected on page ${page + 1} — skipping cleanly.`);
        break;
      }
      if (!response.ok) {
        console.warn(`[Jobs:Emploi.ma] HTTP ${response.status} on page ${page + 1}.`);
        break;
      }
      const parsed = parseEmploiMaListingHtml(html, "https://www.emploi.ma", config.keywords, config.market);
      results.push(...parsed);
      if (parsed.length === 0) break;
    } catch (error) {
      console.warn(
        `[Jobs:Emploi.ma] Fetch failed on page ${page + 1}:`,
        error instanceof Error ? error.message : error,
      );
      break;
    }
  }

  return results;
}

/**
 * Fetches job RSS/Atom feeds (e.g. Dreamjob.ma IT feed, MarocAnnonces RSS, or custom search RSS).
 */
export async function fetchJobRssFeeds(
  feeds: RssFeedConfig[],
  lookbackDays: number,
  market: JobMarketCode = "MA",
  options: PortalFetchOptions = {},
): Promise<Resource[]> {
  const enabled = feeds.filter((f) => f.enabled && f.type === "job_rss");
  if (enabled.length === 0) return [];

  const timeoutMs = options.timeoutMs ?? 10_000;
  const checkDns = options.checkDns ?? true;
  const fetchImpl = options.fetchImpl ?? fetch;
  const cutoffMs = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;

  const settled = await Promise.allSettled(
    enabled.map(async (feed): Promise<Resource[]> => {
      const { response } = await fetchWithSafeRedirects(feed.url, {
        timeoutMs,
        maxRedirects: 3,
        checkDns,
        fetchImpl,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const xml = await readResponseTextWithLimit(response, MAX_HTML_BYTES);
      const parsedFeed = await rssParser.parseString(xml);
      const items: Resource[] = [];

      for (const item of parsedFeed.items) {
        const rawDate = item.isoDate ?? item.pubDate;
        if (!item.title || !item.link) continue;
        const publishedDate = rawDate ? new Date(rawDate) : new Date();
        if (Number.isNaN(publishedDate.getTime()) || publishedDate.getTime() < cutoffMs) continue;

        const snippet = cleanText(item.contentSnippet ?? item.summary ?? item.content);
        const combined = `${item.title} ${snippet}`;
        const parsed = ResourceSchema.safeParse({
          id: `jobrss-${feed.id}-${item.guid ?? item.id ?? item.link}`,
          title: item.title.trim(),
          url: item.link.trim(),
          sourceName: feed.name,
          sourceType: "job",
          publishedAt: publishedDate.toISOString(),
          snippet,
          jobMeta: {
            market,
            city: extractCity(combined),
            workMode: inferWorkMode(combined),
            contractType: inferContractType(combined),
            employerType: inferEmployerType(combined),
          },
        });
        if (parsed.success) items.push(parsed.data);
      }

      return items;
    }),
  );

  const all: Resource[] = [];
  settled.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      all.push(...res.value);
    } else {
      console.warn(
        `[Jobs:RSS] Failed "${enabled[idx]?.name ?? "unknown"}":`,
        res.reason instanceof Error ? res.reason.message : res.reason,
      );
    }
  });
  return all;
}
