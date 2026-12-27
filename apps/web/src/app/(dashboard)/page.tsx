import { OverviewClient, type RunSummaryRow } from "@/components/overview-client";
import {
  getCachedArchiveCount,
  getCachedEffectiveConfig,
  getCachedPipelineRunSummaries,
} from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";
import { formatScheduleSummary } from "@newsletter/core";

export default async function OverviewPage() {
  const { activeStream } = await getActiveStreamContext();

  const [runs, archiveCount, config] = await Promise.all([
    getCachedPipelineRunSummaries(20, activeStream.id),
    getCachedArchiveCount(activeStream.id),
    getCachedEffectiveConfig(activeStream.id),
  ]);

  const successRuns: RunSummaryRow[] = runs.filter((r) => r.status === "success");
  const avgDuration =
    successRuns.length > 0
      ? successRuns.reduce((s, r) => s + r.durationSec, 0) / successRuns.length
      : 0;
  const avgTokens =
    successRuns.length > 0
      ? Math.round(successRuns.reduce((s, r) => s + r.totalTokens, 0) / successRuns.length)
      : 0;
  const runsPerYear =
    config.schedule.frequency === "daily"
      ? 365
      : config.schedule.frequency === "custom_days"
        ? config.schedule.daysOfWeek.length * 52
        : 52;
  const estAnnualUsd =
    successRuns.length > 0
      ? (successRuns.reduce((s, r) => s + r.estimatedPaidTierUsd, 0) / successRuns.length) *
        runsPerYear
      : 0;
  const enabledFeeds = config.sources.rssFeeds.filter((f) => f.enabled).length;
  const scheduleLabel = formatScheduleSummary(config.schedule);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold text-slate-900">{activeStream.name}</h1>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${
              activeStream.streamType === "jobs"
                ? "bg-emerald-50 text-emerald-700"
                : "bg-indigo-50 text-indigo-700"
            }`}
          >
            {activeStream.streamType === "jobs" ? "Job Radar" : "Knowledge"}
          </span>
        </div>
        <p className="text-sm text-slate-500 mt-1">
          {enabledFeeds} active feeds · {archiveCount} archived URLs · Schedule: {scheduleLabel}
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Last Run</p>
          <p className="mt-2 text-2xl font-bold capitalize text-slate-900">
            {runs[0]?.status ?? "None"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Avg Latency</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{avgDuration.toFixed(1)}s</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Avg Tokens / Run
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{avgTokens.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Est. Annual Cost
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            ${estAnnualUsd.toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">(paid equiv)</span>
          </p>
        </div>
      </div>

      <OverviewClient
        key={activeStream.id}
        runs={runs}
        langfuseBaseUrl={process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com"}
      />
    </div>
  );
}
