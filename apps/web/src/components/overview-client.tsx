"use client";

import { RunDigestDrawer } from "@/components/run-digest-drawer";
import { ExternalLink, Eye, Loader2, Play, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface RunSummaryRow {
  runId: string;
  startedAt: string;
  mode: string;
  status: string;
  model: string;
  langfuseTraceId: string | null;
  totalTokens: number;
  durationSec: number;
  estimatedPaidTierUsd: number;
  finalPicks: number;
  retryCount: number;
  errorMessage: string | null;
  hasDigest: boolean;
}

interface OverviewClientProps {
  runs: RunSummaryRow[];
  langfuseBaseUrl: string;
}

export function OverviewClient({ runs, langfuseBaseUrl }: OverviewClientProps) {
  const router = useRouter();
  const [runningMode, setRunningMode] = useState<"dry" | "live" | null>(null);
  const [inspectRunId, setInspectRunId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
    runId?: string;
    hasDigest?: boolean;
  } | null>(null);

  const chartData = [...runs]
    .reverse()
    .map((r) => ({
      date: new Date(r.startedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      tokens: r.totalTokens,
      durationSec: r.durationSec,
    }));

  const triggerRun = async (dryRun: boolean) => {
    setRunningMode(dryRun ? "dry" : "live");
    setFeedback(null);
    try {
      const res = await fetch("/api/runs/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, message: data.error || "Run failed." });
      } else {
        const warnings: string[] = Array.isArray(data.deliveryWarnings)
          ? data.deliveryWarnings
          : [];
        const warningSuffix =
          warnings.length > 0 ? ` — Partial delivery warning: ${warnings.join(" | ")}` : "";
        setFeedback({
          ok: true,
          message: `${dryRun ? "Dry preview" : "Live send"} completed (${data.picksCount} picks, ${data.totalTokens.toLocaleString()} tokens, ${(data.durationMs / 1000).toFixed(1)}s)${warningSuffix}.`,
          runId: data.runId,
          hasDigest: Boolean(data.hasDigest),
        });
        router.refresh();
      }
    } catch (err) {
      setFeedback({ ok: false, message: err instanceof Error ? err.message : "Network error." });
    } finally {
      setRunningMode(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Manual Run Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Manual Pipeline Trigger</h2>
          <p className="text-xs text-slate-500">
            Run a full curation preview (no send/archive) or deliver immediately to enabled channels.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => triggerRun(true)}
            disabled={runningMode !== null}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3.5 py-2 text-sm font-medium text-slate-800 cursor-pointer"
          >
            {runningMode === "dry" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Run Dry Preview
          </button>
          <button
            onClick={() => triggerRun(false)}
            disabled={runningMode !== null}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-3.5 py-2 text-sm font-medium text-white cursor-pointer"
          >
            {runningMode === "live" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send Now
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span>{feedback.message}</span>
          {feedback.ok && feedback.runId && feedback.hasDigest && (
            <button
              type="button"
              onClick={() => setInspectRunId(feedback.runId ?? null)}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1 text-xs font-medium cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              View Digest
            </button>
          )}
        </div>
      )}

      {/* Charts */}
      {chartData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Tokens per Run</h3>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="tokens" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Latency (seconds)</h3>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="durationSec"
                    stroke="#0f172a"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Recent Runs Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Recent Pipeline Runs</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Mode</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Picks</th>
                <th className="px-5 py-3">Tokens</th>
                <th className="px-5 py-3">Duration</th>
                <th className="px-5 py-3">Est. Cost</th>
                <th className="px-5 py-3">Digest</th>
                <th className="px-5 py-3">Trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                    No runs recorded yet. Click &ldquo;Run Dry Preview&rdquo; to start!
                  </td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run.runId} className="hover:bg-slate-50">
                    <td className="px-5 py-3 whitespace-nowrap text-slate-700">
                      {new Date(run.startedAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-3 capitalize text-slate-600">
                      {run.mode.replace("_", " ")}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          run.status === "success"
                            ? "bg-emerald-50 text-emerald-700"
                            : run.status === "error"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{run.finalPicks}</td>
                    <td className="px-5 py-3 text-slate-700">
                      {run.totalTokens.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-slate-700">{run.durationSec.toFixed(1)}s</td>
                    <td className="px-5 py-3 text-slate-700">
                      ${run.estimatedPaidTierUsd.toFixed(5)}
                    </td>
                    <td className="px-5 py-3">
                      {run.hasDigest ? (
                        <button
                          type="button"
                          onClick={() => setInspectRunId(run.runId)}
                          className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {run.langfuseTraceId ? (
                        <a
                          href={`${langfuseBaseUrl.replace(/\/+$/, "")}/trace/${run.langfuseTraceId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-medium"
                        >
                          View <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RunDigestDrawer runId={inspectRunId} onClose={() => setInspectRunId(null)} />
    </div>
  );
}
