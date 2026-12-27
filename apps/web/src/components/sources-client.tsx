"use client";

import {
  deleteRssFeedAction,
  saveSourcesMetaAction,
  upsertRssFeedAction,
} from "@/app/actions";
import type { RssFeedConfig, SourcesMeta } from "@newsletter/core";
import { CheckCircle2, Loader2, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface SourcesClientProps {
  initialFeeds: RssFeedConfig[];
  initialMeta: SourcesMeta;
}

export function SourcesClient({ initialFeeds, initialMeta }: SourcesClientProps) {
  const router = useRouter();
  const [feeds, setFeeds] = useState<RssFeedConfig[]>(initialFeeds);
  const [meta, setMeta] = useState<SourcesMeta>(initialMeta);

  const [newFeed, setNewFeed] = useState({
    name: "",
    url: "",
    type: "article" as "article" | "podcast" | "youtube" | "release",
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [topicInput, setTopicInput] = useState("");
  const [excludedInput, setExcludedInput] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const testFeedUrl = async (urlToTest: string) => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/feeds/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlToTest, type: newFeed.type }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setTestResult({ ok: false, text: data.error || "Feed test failed." });
      } else {
        if (data.resolvedUrl && data.resolvedUrl !== newFeed.url) {
          setNewFeed((prev) => ({
            ...prev,
            url: data.resolvedUrl,
            name: prev.name.trim() ? prev.name : data.feedTitle || prev.name,
          }));
        } else if (!newFeed.name.trim() && data.feedTitle) {
          setNewFeed((prev) => ({ ...prev, name: data.feedTitle }));
        }
        setTestResult({
          ok: true,
          text: `Valid feed: "${data.feedTitle}" (${data.itemCount} items${data.latestTitle ? `, latest: "${data.latestTitle}"` : ""})`,
        });
      }
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : "Network error." });
    } finally {
      setTesting(false);
    }
  };

  const handleAddFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    let finalUrl = newFeed.url.trim();
    let finalName = newFeed.name.trim();

    // Auto-resolve YouTube @handle or GitHub owner/repo if user clicked Add directly
    if (
      (newFeed.type === "youtube" && !finalUrl.includes("/feeds/videos.xml")) ||
      (newFeed.type === "release" && !finalUrl.endsWith("/releases.atom"))
    ) {
      const resolveRes = await fetch("/api/feeds/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: finalUrl, type: newFeed.type }),
      });
      const resolvedData = await resolveRes.json();
      if (!resolveRes.ok || !resolvedData.ok) {
        setStatusMsg({ ok: false, text: resolvedData.error || "Failed to resolve source URL." });
        return;
      }
      finalUrl = resolvedData.resolvedUrl;
      if (!finalName && resolvedData.feedTitle) {
        finalName = resolvedData.feedTitle;
      }
    }

    const id =
      finalName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `feed-${Date.now()}`;
    const feed: RssFeedConfig = {
      id,
      name: finalName || finalUrl,
      url: finalUrl,
      type: newFeed.type,
      enabled: true,
    };
    const res = await upsertRssFeedAction(feed);
    if (!res.ok) {
      setStatusMsg({ ok: false, text: res.error || "Failed to add feed." });
      return;
    }
    setFeeds((prev) => [...prev, feed]);
    setNewFeed({ name: "", url: "", type: newFeed.type });
    setTestResult(null);
    setStatusMsg({ ok: true, text: `Added "${feed.name}".` });
    router.refresh();
  };

  const handleToggleFeed = async (feed: RssFeedConfig) => {
    const updated = { ...feed, enabled: !feed.enabled };
    const res = await upsertRssFeedAction(updated);
    if (res.ok) {
      setFeeds((prev) => prev.map((f) => (f.id === feed.id ? updated : f)));
      router.refresh();
    }
  };

  const handleDeleteFeed = async (id: string) => {
    const res = await deleteRssFeedAction(id);
    if (res.ok) {
      setFeeds((prev) => prev.filter((f) => f.id !== id));
      router.refresh();
    }
  };

  const handleSaveMeta = async () => {
    setSavingMeta(true);
    setStatusMsg(null);
    const res = await saveSourcesMetaAction(meta);
    setSavingMeta(false);
    setStatusMsg(
      res.ok
        ? { ok: true, text: "Saved topics, lookback window, and Hacker News settings." }
        : { ok: false, text: res.error || "Failed to save settings." },
    );
    if (res.ok) router.refresh();
  };

  const addChip = (field: "topics" | "excludedTopics", raw: string) => {
    const value = raw.trim();
    if (!value || meta[field].includes(value)) return;
    setMeta((prev) => ({ ...prev, [field]: [...prev[field], value] }));
    if (field === "topics") setTopicInput("");
    else setExcludedInput("");
  };

  const removeChip = (field: "topics" | "excludedTopics", value: string) => {
    setMeta((prev) => ({ ...prev, [field]: prev[field].filter((t) => t !== value) }));
  };

  return (
    <div className="space-y-8">
      {statusMsg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            statusMsg.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* RSS, YouTube & GitHub Releases */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            RSS Blogs, Podcasts, YouTube Channels &amp; GitHub Releases
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Paste an RSS URL, a YouTube <code>@handle</code> or channel URL (auto-resolves to Atom + timed transcripts), or a GitHub <code>owner/repo</code> for release alerts.
          </p>
        </div>

        <form onSubmit={handleAddFeed} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            required
            placeholder="Name (e.g. Fireship or Next.js Releases)"
            value={newFeed.name}
            onChange={(e) => setNewFeed((p) => ({ ...p, name: e.target.value }))}
            className="md:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="text"
            placeholder={
              newFeed.type === "youtube"
                ? "@handle or https://youtube.com/@channel"
                : newFeed.type === "release"
                  ? "owner/repo (e.g. vercel/next.js)"
                  : "https://example.com/rss.xml"
            }
            value={newFeed.url}
            onChange={(e) => setNewFeed((p) => ({ ...p, url: e.target.value }))}
            className="md:col-span-5 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={newFeed.type}
            onChange={(e) =>
              setNewFeed((p) => ({
                ...p,
                type: e.target.value as "article" | "podcast" | "youtube" | "release",
              }))
            }
            className="md:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="article">Article RSS</option>
            <option value="podcast">Podcast</option>
            <option value="youtube">YouTube</option>
            <option value="release">GitHub Releases</option>
          </select>
          <div className="md:col-span-2 flex gap-2">
            <button
              type="button"
              disabled={!newFeed.url || testing}
              onClick={() => testFeedUrl(newFeed.url)}
              className="flex-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-2.5 py-2 text-xs font-medium cursor-pointer"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin mx-auto" /> : "Test"}
            </button>
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-2.5 py-2 text-xs font-medium cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </form>

        {testResult && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              testResult.ok
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            {testResult.text}
          </div>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
          {feeds.map((feed) => (
            <div
              key={feed.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 hover:bg-slate-50"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm text-slate-900">{feed.name}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 capitalize">
                    {feed.type}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">{feed.url}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleToggleFeed(feed)}
                  className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                    feed.enabled
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-slate-100 text-slate-500 border border-slate-200"
                  }`}
                >
                  {feed.enabled ? "Enabled" : "Paused"}
                </button>
                <button
                  onClick={() => handleDeleteFeed(feed.id)}
                  title="Delete feed"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Topics & HN Settings */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-6">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Topics, Lookback &amp; Hacker News
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Injected dynamically into both Stage 1 triage and Stage 2 summarization prompts.
          </p>
        </div>

        {/* Priority Topics */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">Priority Topics</label>
          <div className="flex flex-wrap gap-2 mb-2">
            {meta.topics.map((topic) => (
              <span
                key={topic}
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 text-indigo-700 px-3 py-1 text-xs font-medium"
              >
                {topic}
                <button
                  type="button"
                  onClick={() => removeChip("topics", topic)}
                  className="hover:text-indigo-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              placeholder="Add priority topic..."
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addChip("topics", topicInput);
                }
              }}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => addChip("topics", topicInput)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 cursor-pointer"
            >
              Add
            </button>
          </div>
        </div>

        {/* Excluded Topics */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">Excluded Topics</label>
          <div className="flex flex-wrap gap-2 mb-2">
            {meta.excludedTopics.map((topic) => (
              <span
                key={topic}
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 text-rose-700 px-3 py-1 text-xs font-medium"
              >
                {topic}
                <button
                  type="button"
                  onClick={() => removeChip("excludedTopics", topic)}
                  className="hover:text-rose-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              placeholder="Add excluded topic..."
              value={excludedInput}
              onChange={(e) => setExcludedInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addChip("excludedTopics", excludedInput);
                }
              }}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => addChip("excludedTopics", excludedInput)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 cursor-pointer"
            >
              Add
            </button>
          </div>
        </div>

        {/* Lookback & HN */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Lookback Days (1–30)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={meta.lookbackDays}
              onChange={(e) =>
                setMeta((p) => ({ ...p, lookbackDays: Number(e.target.value) || 7 }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">HN Endpoint</label>
            <select
              value={meta.hackerNews.endpoint}
              onChange={(e) =>
                setMeta((p) => ({
                  ...p,
                  hackerNews: {
                    ...p.hackerNews,
                    endpoint: e.target.value as SourcesMeta["hackerNews"]["endpoint"],
                  },
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="topstories">topstories</option>
              <option value="beststories">beststories</option>
              <option value="newstories">newstories</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              HN Max Items (1–100)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={meta.hackerNews.maxItems}
              onChange={(e) =>
                setMeta((p) => ({
                  ...p,
                  hackerNews: { ...p.hackerNews, maxItems: Number(e.target.value) || 40 },
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">HN Min Score</label>
            <input
              type="number"
              min={0}
              max={1000}
              value={meta.hackerNews.minScore}
              onChange={(e) =>
                setMeta((p) => ({
                  ...p,
                  hackerNews: { ...p.hackerNews, minScore: Number(e.target.value) || 0 },
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={meta.hackerNews.enabled}
              onChange={(e) =>
                setMeta((p) => ({
                  ...p,
                  hackerNews: { ...p.hackerNews, enabled: e.target.checked },
                }))
              }
              className="rounded border-slate-300"
            />
            Enable Hacker News ingestion
          </label>
          <button
            onClick={handleSaveMeta}
            disabled={savingMeta}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {savingMeta ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Settings
          </button>
        </div>
      </section>
    </div>
  );
}
