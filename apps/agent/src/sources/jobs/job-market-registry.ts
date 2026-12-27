import type {
  JobMarketCode,
  JobSourcesConfig,
  Resource,
  RssFeedConfig,
} from "@newsletter/core";
import { fetchAtsBoardJobs, fetchHnWhoIsHiringJobs } from "./morocco-ats.js";
import {
  fetchEmploiMaJobs,
  fetchJobRssFeeds,
  fetchRekruteMoroccoJobs,
  type PortalFetchOptions,
} from "./morocco-portals.js";

export interface JobMarketProvider {
  readonly code: JobMarketCode;
  readonly label: string;
  fetchJobs(
    config: JobSourcesConfig,
    feeds: RssFeedConfig[],
    lookbackDays: number,
    options?: PortalFetchOptions,
  ): Promise<Resource[]>;
}

const registry = new Map<JobMarketCode, JobMarketProvider>();

export function registerJobMarket(provider: JobMarketProvider): void {
  registry.set(provider.code, provider);
}

export function listRegisteredJobMarkets(): Array<{ code: JobMarketCode; label: string }> {
  return Array.from(registry.values()).map((p) => ({ code: p.code, label: p.label }));
}

// Default Market Pack #1: Morocco (MA)
registerJobMarket({
  code: "MA",
  label: "Morocco (MA)",
  async fetchJobs(config, feeds, lookbackDays, options) {
    const [rekrute, emploiMa, ats, rss, hnHiring] = await Promise.all([
      fetchRekruteMoroccoJobs(config, options),
      fetchEmploiMaJobs(config, options),
      fetchAtsBoardJobs(config, lookbackDays, options),
      fetchJobRssFeeds(feeds, lookbackDays, "MA", options),
      fetchHnWhoIsHiringJobs(config, lookbackDays, options),
    ]);
    return [...rekrute, ...emploiMa, ...ats, ...rss, ...hnHiring];
  },
});

// Multi-Country Market Packs (extensible registry ready for Phase 5 expansion)
for (const pack of [
  { code: "FR" as const, label: "France (FR)" },
  { code: "REMOTE_EU" as const, label: "Remote Europe / EMEA" },
  { code: "GCC" as const, label: "Gulf / MENA (UAE, KSA, Qatar)" },
  { code: "GLOBAL" as const, label: "Global Remote" },
]) {
  registerJobMarket({
    code: pack.code,
    label: pack.label,
    async fetchJobs(config, feeds, lookbackDays, options) {
      const [ats, rss, hnHiring] = await Promise.all([
        fetchAtsBoardJobs(config, lookbackDays, options),
        fetchJobRssFeeds(feeds, lookbackDays, pack.code, options),
        fetchHnWhoIsHiringJobs(config, lookbackDays, options),
      ]);
      return [...ats, ...rss, ...hnHiring];
    },
  });
}

export async function fetchJobsForMarket(
  config: JobSourcesConfig,
  feeds: RssFeedConfig[],
  lookbackDays: number,
  options?: PortalFetchOptions,
): Promise<Resource[]> {
  const provider = registry.get(config.market) ?? registry.get("MA");
  if (!provider) {
    return [];
  }
  return provider.fetchJobs(config, feeds, lookbackDays, options);
}
