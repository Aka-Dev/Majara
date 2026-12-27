"use client";

import { renderNewsletterHtml } from "@newsletter/core/email";
import { renderJobDigestHtml } from "@newsletter/core/jobs";
import {
  isJobDigest,
  type EmailDesignConfig,
  type StoredDigest,
} from "@newsletter/core/schemas";
import { ExternalLink, Eye, FileText, Loader2, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

interface RunDetailPayload {
  runId: string;
  startedAt: string;
  finishedAt: string;
  mode: string;
  status: string;
  model: string;
  counts: {
    rawFetched: number;
    freshAfterDedupe: number;
    triagedCount: number;
    finalPicks: number;
  };
  stagesMs: Record<string, number>;
  totals: {
    totalTokens: number;
    estimatedPaidTierUsd: number;
    retryCount: number;
  };
  errorMessage: string | null;
  digest: StoredDigest | null;
}

interface RunDigestDrawerProps {
  runId: string | null;
  onClose: () => void;
}

export function RunDigestDrawer({ runId, onClose }: RunDigestDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<RunDetailPayload | null>(null);
  const [emailDesign, setEmailDesign] = useState<EmailDesignConfig | null>(null);
  const [tab, setTab] = useState<"picks" | "email">("picks");
  const [votedMap, setVotedMap] = useState<Record<string, "up" | "down">>({});
  const [voteNotice, setVoteNotice] = useState<string | null>(null);

  const sendVote = async (resourceUrl: string, resourceTitle: string, vote: "up" | "down") => {
    if (!run) return;
    setVotedMap((prev) => ({ ...prev, [resourceUrl]: vote }));
    setVoteNotice(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId: run.runId,
          resourceUrl,
          resourceTitle,
          vote,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setVoteNotice(data.message);
      }
    } catch {
      // Non-blocking feedback action
    }
  };

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRun(null);
    setTab("picks");

    fetch(`/api/runs/${encodeURIComponent(runId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Failed to load run digest.");
        }
        if (!cancelled) {
          setRun(data.run);
          setEmailDesign(data.emailDesign);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Network error.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [runId]);

  useEffect(() => {
    if (!runId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runId, onClose]);

  const emailHtml = useMemo(() => {
    if (!run?.digest) return "";
    return isJobDigest(run.digest)
      ? renderJobDigestHtml(run.digest, emailDesign ?? undefined)
      : renderNewsletterHtml(run.digest, emailDesign ?? undefined);
  }, [run, emailDesign]);

  if (!runId) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl border-l border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 truncate">
              Run Digest Inspector
            </h2>
            {run && (
              <p className="text-xs text-slate-500 mt-0.5">
                {new Date(run.startedAt).toLocaleString()} ·{" "}
                <span className="capitalize">{run.mode.replace("_", " ")}</span> · {run.model}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close digest inspector"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && (
            <div className="flex items-center justify-center py-16 text-slate-500 gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading run digest...
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          {run && (
            <>
              {run.errorMessage && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                  {run.errorMessage}
                </div>
              )}

              {/* Funnel & Stage Timings */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500 uppercase">Fetched</p>
                  <p className="text-lg font-semibold text-slate-900">{run.counts.rawFetched}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500 uppercase">Fresh</p>
                  <p className="text-lg font-semibold text-slate-900">
                    {run.counts.freshAfterDedupe}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500 uppercase">Triaged</p>
                  <p className="text-lg font-semibold text-slate-900">
                    {run.counts.triagedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500 uppercase">Final Picks</p>
                  <p className="text-lg font-semibold text-indigo-700">
                    {run.counts.finalPicks}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                {Object.entries(run.stagesMs).map(([stage, ms]) => (
                  <span
                    key={stage}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1"
                  >
                    <span className="font-medium capitalize">{stage}:</span>{" "}
                    {(ms / 1000).toFixed(1)}s
                  </span>
                ))}
              </div>

              {/* Tabs */}
              {run.digest ? (
                <>
                  <div className="flex gap-2 border-b border-slate-200 pb-2">
                    <button
                      type="button"
                      onClick={() => setTab("picks")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        tab === "picks"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Curated Picks ({run.digest.picks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("email")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        tab === "email"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Rendered Email
                    </button>
                  </div>

                  {tab === "picks" ? (
                    <div className="space-y-4">
                      <p className="rounded-lg bg-indigo-50/60 border border-indigo-100 p-4 text-sm text-slate-700 leading-relaxed">
                        {run.digest.intro}
                      </p>

                      {voteNotice && (
                        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                          {voteNotice}
                        </div>
                      )}

                      {isJobDigest(run.digest)
                        ? run.digest.picks.map((pick, idx) => (
                            <article
                              key={pick.id}
                              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-semibold text-emerald-700">#{idx + 1}</span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                      {pick.employerTypeBadge}
                                    </span>
                                    <span className="text-slate-500">{pick.cityAndWorkMode}</span>
                                    <span className="text-slate-500">{pick.contractType}</span>
                                  </div>
                                  <a
                                    href={pick.resource.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-sm font-semibold text-slate-900 hover:text-emerald-600"
                                  >
                                    {pick.roleTitle} — {pick.companyName}
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                                  </a>
                                </div>
                                <span className="shrink-0 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                  {pick.matchScore}/100
                                </span>
                              </div>
                              {pick.matchedSkills.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {pick.matchedSkills.map((s) => (
                                    <span
                                      key={s}
                                      className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                                    >
                                      ✓ {s}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <p className="text-xs text-slate-600">{pick.whyItFitsYou}</p>
                              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendVote(
                                      pick.resource.url,
                                      `${pick.roleTitle} — ${pick.companyName}`,
                                      "up",
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                    votedMap[pick.resource.url] === "up"
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  <ThumbsUp className="h-3 w-3" /> More like this
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendVote(
                                      pick.resource.url,
                                      `${pick.roleTitle} — ${pick.companyName}`,
                                      "down",
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                    votedMap[pick.resource.url] === "down"
                                      ? "border-rose-300 bg-rose-50 text-rose-700"
                                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  <ThumbsDown className="h-3 w-3" /> Less like this
                                </button>
                              </div>
                            </article>
                          ))
                        : run.digest.picks.map((pick, idx) => (
                            <article
                              key={pick.id}
                              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-semibold text-indigo-700">#{idx + 1}</span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                      {pick.category}
                                    </span>
                                    <span className="text-slate-500">{pick.resource.sourceName}</span>
                                  </div>
                                  <a
                                    href={pick.resource.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-sm font-semibold text-slate-900 hover:text-indigo-600"
                                  >
                                    {pick.resource.title}
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                                  </a>
                                </div>
                                <span className="shrink-0 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                  {pick.finalScore}/100
                                </span>
                              </div>

                              <p className="text-sm text-slate-700 leading-relaxed">{pick.tldr}</p>

                              {pick.keyTakeaways.length > 0 && (
                                <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600">
                                  {pick.keyTakeaways.map((item, i) => (
                                    <li key={i}>{item}</li>
                                  ))}
                                </ul>
                              )}

                              <p className="text-xs text-slate-500 border-t border-slate-100 pt-2">
                                <span className="font-medium text-slate-700">Why it matters:</span>{" "}
                                {pick.whyItMatters}
                              </p>
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendVote(pick.resource.url, pick.resource.title, "up")
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                    votedMap[pick.resource.url] === "up"
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  <ThumbsUp className="h-3 w-3" /> More like this
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendVote(pick.resource.url, pick.resource.title, "down")
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                    votedMap[pick.resource.url] === "down"
                                      ? "border-rose-300 bg-rose-50 text-rose-700"
                                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  <ThumbsDown className="h-3 w-3" /> Less like this
                                </button>
                              </div>
                            </article>
                          ))}
                    </div>
                  ) : (
                    <iframe
                      title="Rendered newsletter email preview"
                      srcDoc={emailHtml}
                      sandbox=""
                      className="w-full h-[640px] rounded-xl border border-slate-200 bg-slate-50"
                    />
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
                  No digest was saved for this run.
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
