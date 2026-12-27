import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const TRACKING_PARAMS = new Set([
  "ref",
  "source",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "si",
  "igshid",
  "mkt_tok",
  "spm",
]);

/**
 * Canonicalizes a URL so trivial variations (tracking params, www., trailing slashes,
 * #fragments, or query parameter ordering) resolve to the same deduplication key.
 */
export function normalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl.trim());

  // Normalize scheme & host (strip leading "www.")
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");

  // Drop client-side anchor fragments (#comments, #section-1, etc.)
  url.hash = "";

  // Drop tracking parameters while preserving meaningful ones (e.g. YouTube ?v=...)
  const keptParams: Array<[string, string]> = [];
  for (const [key, value] of url.searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    if (lowerKey.startsWith("utm_") || TRACKING_PARAMS.has(lowerKey)) {
      continue;
    }
    keptParams.push([key, value]);
  }

  // Sort remaining query params so ?b=2&a=1 === ?a=1&b=2
  keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
  );

  url.search = "";
  for (const [key, value] of keptParams) {
    url.searchParams.append(key, value);
  }

  // Strip trailing slash on non-root paths (/blog/post/ -> /blog/post)
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  return url.toString();
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number.parseInt(segment, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a = 0, b = 0] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)

  return false;
}

/**
 * Returns true if the given IPv4 or IPv6 address belongs to a loopback, private,
 * link-local, metadata, or unspecified range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(normalized);

  if (version === 4) {
    return isPrivateOrReservedIpv4(normalized);
  }

  if (version === 6) {
    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      if (isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      // Hex form like ::ffff:7f00:1 — treat conservatively as private
      return true;
    }

    if (normalized === "::" || normalized === "::1") return true;

    const firstHextet = normalized.split(":")[0] ?? "";
    const firstVal = Number.parseInt(firstHextet || "0", 16);
    if (!Number.isNaN(firstVal)) {
      // fc00::/7 (Unique Local Address)
      if ((firstVal & 0xfe00) === 0xfc00) return true;
      // fe80::/10 (Link-Local)
      if ((firstVal & 0xffc0) === 0xfe80) return true;
    }

    return false;
  }

  return false;
}

export interface AssertSafeUrlOptions {
  /** When true, resolves DNS and verifies no returned IP is private/reserved (prevents DNS rebinding). */
  checkDns?: boolean;
}

/**
 * SSRF guard for user-supplied RSS URLs and server-side article fetching.
 * Throws a descriptive Error if the URL is invalid, non-HTTPS, or targets an internal host/IP.
 */
export async function assertSafeExternalUrl(
  rawUrl: string,
  options: AssertSafeUrlOptions = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }

  if (url.protocol !== "https:") {
    throw new Error(`Blocked URL protocol "${url.protocol}" — only https: URLs are allowed`);
  }

  const hostname = url.hostname.toLowerCase();
  const unbracketedHost = hostname.replace(/^\[|\]$/g, "");

  if (!unbracketedHost) {
    throw new Error("URL hostname is empty");
  }

  if (
    unbracketedHost === "localhost" ||
    unbracketedHost.endsWith(".local") ||
    unbracketedHost.endsWith(".internal")
  ) {
    throw new Error(`Blocked internal hostname "${hostname}"`);
  }

  if (isIP(unbracketedHost) !== 0 && isPrivateOrReservedIp(unbracketedHost)) {
    throw new Error(`Blocked private or reserved IP address "${hostname}"`);
  }

  if (options.checkDns && isIP(unbracketedHost) === 0) {
    const records = await lookup(unbracketedHost, { all: true });
    if (records.length === 0) {
      throw new Error(`DNS lookup returned no addresses for "${hostname}"`);
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new Error(
          `Blocked hostname "${hostname}" because it resolves to private/reserved IP "${record.address}"`,
        );
      }
    }
  }

  return url;
}

/**
 * Strict SSRF guard for Slack Incoming Webhook URLs.
 * Only allows https://hooks.slack.com/services/... (never arbitrary third-party hosts).
 */
export async function assertSafeSlackWebhookUrl(
  rawUrl: string,
  options: AssertSafeUrlOptions = {},
): Promise<URL> {
  const url = await assertSafeExternalUrl(rawUrl, options);
  if (url.hostname.toLowerCase() !== "hooks.slack.com") {
    throw new Error(
      `Invalid Slack webhook host "${url.hostname}". Only https://hooks.slack.com/services/... URLs are allowed.`,
    );
  }
  if (!url.pathname.startsWith("/services/") || url.pathname.split("/").filter(Boolean).length < 4) {
    throw new Error(
      'Invalid Slack webhook path. Expected format "https://hooks.slack.com/services/T.../B.../..."',
    );
  }
  return url;
}

/**
 * Masks a Slack webhook secret for safe display in UI props (never exposes raw token).
 */
export function maskSlackWebhookUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  const suffix = trimmed.slice(-4);
  return `https://hooks.slack.com/services/****/****/****${suffix}`;
}
