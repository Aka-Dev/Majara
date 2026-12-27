"use client";

import {
  deleteRssFeedAction,
  saveCareerProfileAction,
  saveJobSourcesAction,
  upsertRssFeedAction,
} from "@/app/actions";
import type {
  AtsBoardEntry,
  CareerProfile,
  JobMarketCode,
  JobSourcesConfig,
  RssFeedConfig,
} from "@newsletter/core/schemas";
import { Briefcase, CheckCircle2, Globe2, Loader2, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

const MARKET_OPTIONS: Array<{ code: JobMarketCode; label: string; hint: string }> = [
  { code: "MA", label: "🇲🇦 Morocco (MA)", hint: "ReKrute, Emploi.ma, SmartRecruiters MA, Job RSS" },
  { code: "FR", label: "🇫🇷 France (FR)", hint: "French ATS boards & RSS (Phase 5 expansion)" },
  { code: "REMOTE_EU", label: "🇪🇺 Remote Europe / EMEA", hint: "EMEA remote ATS, HN Hiring & RSS" },
  { code: "GCC", label: "🌍 Gulf / MENA", hint: "UAE, KSA, Qatar ATS & RSS" },
  { code: "GLOBAL", label: "🌐 Global Remote", hint: "Worldwide ATS, HN Hiring & Job RSS" },
];

interface JobSourcesClientProps {
  initialJobSources: JobSourcesConfig;
  initialCareerProfile: CareerProfile;
  initialFeeds: RssFeedConfig[];
}

export function JobSourcesClient({
  initialJobSources,
  initialCareerProfile,
  initialFeeds,
}: JobSourcesClientProps) {
  const router = useRouter();
  const [jobSources, setJobSources] = useState<JobSourcesConfig>(initialJobSources);
  const [career, setCareer] = useState<CareerProfile>(initialCareerProfile);
  const [feeds, setFeeds] = useState<RssFeedConfig[]>(
    initialFeeds.filter((f) => f.type === "job_rss"),
  );

  const [kwInput, setKwInput] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [roleInput, setRoleInput] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [dealbreakerInput, setDealbreakerInput] = useState("");

  const [newAts, setNewAts] = useState<AtsBoardEntry>({
    provider: "smartrecruiters",
    companyToken: "",
    label: "",
    enabled: true,
  });
  const [newRss, setNewRss] = useState({ name: "", url: "" });

  const [saving, setSaving] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const saveJobConfig = async () => {
    setSaving("sources");
    setFeedback(null);
    const res = await saveJobSourcesAction(jobSources);
    setSaving(null);
    setFeedback(
      res.ok
        ? { ok: true, text: "Job radar sources saved." }
        : { ok: false, text: res.error || "Failed to save job sources." },
    );
    if (res.ok) router.refresh();
  };

  const saveCareer = async () => {
    setSaving("career");
    setFeedback(null);
    const res = await saveCareerProfileAction(career);
    setSaving(null);
    setFeedback(
      res.ok
        ? { ok: true, text: "Career match profile saved." }
        : { ok: false, text: res.error || "Failed to save career profile." },
    );
    if (res.ok) router.refresh();
  };

  const addAtsBoard = () => {
    const token = newAts.companyToken.trim();
    const label = newAts.label.trim() || token;
    if (!token) return;
    setJobSources((prev) => ({
      ...prev,
      atsBoards: [...prev.atsBoards, { ...newAts, companyToken: token, label, enabled: true }],
    }));
    setNewAts({ provider: "smartrecruiters", companyToken: "", label: "", enabled: true });
  };

  const addJobRssFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRss.name.trim() || !newRss.url.trim()) return;
    const feed: RssFeedConfig = {
      id: `jobrss-${Date.now()}`,
      name: newRss.name.trim(),
      url: newRss.url.trim(),
      type: "job_rss",
      enabled: true,
    };
    const res = await upsertRssFeedAction(feed);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error || "Failed to add job RSS feed." });
      return;
    }
    setFeeds((prev) => [...prev, feed]);
    setNewRss({ name: "", url: "" });
    setFeedback({ ok: true, text: `Added job RSS feed "${feed.name}".` });
    router.refresh();
  };

  const removeJobRss = async (id: string) => {
    const res = await deleteRssFeedAction(id);
    if (res.ok) {
      setFeeds((prev) => prev.filter((f) => f.id !== id));
      router.refresh();
    }
  };

  const toggleWorkMode = (mode: "remote" | "hybrid" | "onsite") => {
    setCareer((prev) => {
      const exists = prev.workModes.includes(mode);
      if (exists && prev.workModes.length === 1) return prev;
      return {
        ...prev,
        workModes: exists ? prev.workModes.filter((m) => m !== mode) : [...prev.workModes, mode],
      };
    });
  };

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Market & Portals */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Globe2 className="h-5 w-5 text-emerald-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Target Job Market &amp; Portals</h2>
            <p className="text-xs text-slate-500">
              Start with Morocco (MA); switch or expand to other country packs anytime.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Active Market Pack</label>
            <select
              value={jobSources.market}
              onChange={(e) =>
                setJobSources((p) => ({ ...p, market: e.target.value as JobMarketCode }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {MARKET_OPTIONS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label} — {m.hint}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Pages per Portal (1–3)
            </label>
            <input
              type="number"
              min={1}
              max={3}
              value={jobSources.maxPagesPerPortal}
              onChange={(e) =>
                setJobSources((p) => ({
                  ...p,
                  maxPagesPerPortal: Math.max(1, Math.min(3, Number(e.target.value) || 1)),
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Portals Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={jobSources.portals.rekruteMa}
              onChange={(e) =>
                setJobSources((p) => ({
                  ...p,
                  portals: { ...p.portals, rekruteMa: e.target.checked },
                }))
              }
            />
            <div>
              <span className="font-medium text-slate-900 block">ReKrute.com (MA)</span>
              <span className="text-[11px] text-slate-500">IT &amp; Engineering offers</span>
            </div>
          </label>

          <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={jobSources.portals.emploiMa}
              onChange={(e) =>
                setJobSources((p) => ({
                  ...p,
                  portals: { ...p.portals, emploiMa: e.target.checked },
                }))
              }
            />
            <div>
              <span className="font-medium text-slate-900 block">Emploi.ma (MA)</span>
              <span className="text-[11px] text-slate-500">Informatique / SSII offers</span>
            </div>
          </label>

          <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={jobSources.portals.hnWhoIsHiring}
              onChange={(e) =>
                setJobSources((p) => ({
                  ...p,
                  portals: { ...p.portals, hnWhoIsHiring: e.target.checked },
                }))
              }
            />
            <div>
              <span className="font-medium text-slate-900 block">HN Who is Hiring</span>
              <span className="text-[11px] text-slate-500">Remote EMEA / Global</span>
            </div>
          </label>
        </div>

        {/* Search Keywords & Cities */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">
              Pre-Filter Keywords (FR / EN)
            </label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. Next.js, TypeScript, DevOps..."
                value={kwInput}
                onChange={(e) => setKwInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && kwInput.trim()) {
                    e.preventDefault();
                    setJobSources((p) => ({
                      ...p,
                      keywords: Array.from(new Set([...p.keywords, kwInput.trim()])),
                    }));
                    setKwInput("");
                  }
                }}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!kwInput.trim()) return;
                  setJobSources((p) => ({
                    ...p,
                    keywords: Array.from(new Set([...p.keywords, kwInput.trim()])),
                  }));
                  setKwInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {jobSources.keywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() =>
                      setJobSources((p) => ({
                        ...p,
                        keywords: p.keywords.filter((k) => k !== kw),
                      }))
                    }
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">Target Cities</label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. Casablanca, Rabat, Tanger..."
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!cityInput.trim()) return;
                  setJobSources((p) => ({
                    ...p,
                    cities: Array.from(new Set([...p.cities, cityInput.trim()])),
                  }));
                  setCityInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {jobSources.cities.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800"
                >
                  {c}
                  <button
                    type="button"
                    onClick={() =>
                      setJobSources((p) => ({ ...p, cities: p.cities.filter((x) => x !== c) }))
                    }
                    className="text-emerald-500 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* ATS Boards (SmartRecruiters / Greenhouse / Lever / Ashby) */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">
            Company ATS Boards (SmartRecruiters MA, Greenhouse, Lever, Ashby)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={newAts.provider}
              onChange={(e) =>
                setNewAts((p) => ({ ...p, provider: e.target.value as AtsBoardEntry["provider"] }))
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="smartrecruiters">SmartRecruiters</option>
              <option value="greenhouse">Greenhouse</option>
              <option value="lever">Lever</option>
              <option value="ashby">Ashby</option>
            </select>
            <input
              placeholder="Company slug (e.g. SQLI, Devoteam)"
              value={newAts.companyToken}
              onChange={(e) => setNewAts((p) => ({ ...p, companyToken: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Display label"
              value={newAts.label}
              onChange={(e) => setNewAts((p) => ({ ...p, label: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={addAtsBoard}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-sm font-medium cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Board
            </button>
          </div>

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {jobSources.atsBoards.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">No ATS boards configured yet.</p>
            ) : (
              jobSources.atsBoards.map((board, idx) => (
                <div
                  key={`${board.provider}-${board.companyToken}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                >
                  <label className="inline-flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={board.enabled}
                      onChange={(e) =>
                        setJobSources((p) => ({
                          ...p,
                          atsBoards: p.atsBoards.map((b, i) =>
                            i === idx ? { ...b, enabled: e.target.checked } : b,
                          ),
                        }))
                      }
                    />
                    <span className="font-medium text-slate-900">{board.label}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 uppercase">
                      {board.provider} · {board.companyToken}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setJobSources((p) => ({
                        ...p,
                        atsBoards: p.atsBoards.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving === "sources"}
            onClick={saveJobConfig}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {saving === "sources" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Job Sources
          </button>
        </div>
      </section>

      {/* Moroccan Job RSS Feeds (Dreamjob.ma, MarocAnnonces, Custom RSS) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Job RSS Feeds (Dreamjob.ma / Custom)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Add HTTPS RSS feeds from Moroccan or remote tech job boards.
          </p>
        </div>
        <form onSubmit={addJobRssFeed} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            required
            placeholder="Feed name (e.g. Dreamjob IT)"
            value={newRss.name}
            onChange={(e) => setNewRss((p) => ({ ...p, name: e.target.value }))}
            className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="url"
            placeholder="https://example.com/jobs/feed/"
            value={newRss.url}
            onChange={(e) => setNewRss((p) => ({ ...p, url: e.target.value }))}
            className="sm:col-span-6 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add RSS
          </button>
        </form>
        {feeds.length > 0 && (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {feeds.map((feed) => (
              <div key={feed.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 truncate">{feed.name}</p>
                  <p className="text-xs text-slate-500 truncate">{feed.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => removeJobRss(feed.id)}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Career Match Profile */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Briefcase className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Career Match Profile (Owner Criteria)</h2>
            <p className="text-xs text-slate-500">
              Used by Majara&apos;s Career Scout to score every Moroccan/remote job offer 0–100.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Target Roles */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">Target Roles</label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. Full-Stack Engineer, AI Engineer..."
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!roleInput.trim()) return;
                  setCareer((p) => ({
                    ...p,
                    targetRoles: Array.from(new Set([...p.targetRoles, roleInput.trim()])),
                  }));
                  setRoleInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {career.targetRoles.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-800"
                >
                  {r}
                  <button
                    type="button"
                    onClick={() =>
                      setCareer((p) => ({ ...p, targetRoles: p.targetRoles.filter((x) => x !== r) }))
                    }
                    className="cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Core Skills */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">Core Tech Stack</label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. TypeScript, Next.js, PostgreSQL..."
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!skillInput.trim()) return;
                  setCareer((p) => ({
                    ...p,
                    coreSkills: Array.from(new Set([...p.coreSkills, skillInput.trim()])),
                  }));
                  setSkillInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {career.coreSkills.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800"
                >
                  {s}
                  <button
                    type="button"
                    onClick={() =>
                      setCareer((p) => ({ ...p, coreSkills: p.coreSkills.filter((x) => x !== s) }))
                    }
                    className="cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Accepted Work Modes
            </label>
            <div className="flex gap-2">
              {(["remote", "hybrid", "onsite"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => toggleWorkMode(mode)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                    career.workModes.includes(mode)
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Employer Preference (Morocco Market)
            </label>
            <select
              value={career.employerPreference}
              onChange={(e) =>
                setCareer((p) => ({
                  ...p,
                  employerPreference: e.target.value as CareerProfile["employerPreference"],
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="prefer_final_client">Prefer Client Final / Product Companies</option>
              <option value="prefer_startup">Prefer Startups / Scale-ups</option>
              <option value="any">Any (Client Final, Startups &amp; ESN / SSII)</option>
            </select>
          </div>
        </div>

        {/* Dealbreakers */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600">Dealbreakers (Score Low)</label>
          <div className="flex gap-2">
            <input
              placeholder="e.g. PHP legacy only, unpaid internship..."
              value={dealbreakerInput}
              onChange={(e) => setDealbreakerInput(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => {
                if (!dealbreakerInput.trim()) return;
                setCareer((p) => ({
                  ...p,
                  dealbreakers: Array.from(new Set([...p.dealbreakers, dealbreakerInput.trim()])),
                }));
                setDealbreakerInput("");
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {career.dealbreakers.map((d) => (
              <span
                key={d}
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs text-rose-700"
              >
                {d}
                <button
                  type="button"
                  onClick={() =>
                    setCareer((p) => ({ ...p, dealbreakers: p.dealbreakers.filter((x) => x !== d) }))
                  }
                  className="cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving === "career"}
            onClick={saveCareer}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {saving === "career" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Career Profile
          </button>
        </div>
      </section>
    </div>
  );
}
