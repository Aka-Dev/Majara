"use client";

import { saveAvatarAction } from "@/app/actions";
import type {
  AvatarProfile,
  LocalizationConfig,
} from "@newsletter/core/schemas";
import {
  Bot,
  CheckCircle2,
  Languages,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface AvatarStudioClientProps {
  initialAvatar: AvatarProfile;
  activeStreamName: string;
}

export function AvatarStudioClient({
  initialAvatar,
  activeStreamName,
}: AvatarStudioClientProps) {
  const router = useRouter();
  const [avatar, setAvatar] = useState<AvatarProfile>(initialAvatar);
  const [greenInput, setGreenInput] = useState("");
  const [redInput, setRedInput] = useState("");
  const [bioPrompt, setBioPrompt] = useState("");
  const [applyRubric, setApplyRubric] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    const res = await saveAvatarAction(avatar);
    setSaving(false);
    setFeedback(
      res.ok
        ? { ok: true, text: "Owner Avatar & Bilingual settings saved." }
        : { ok: false, text: res.error || "Failed to save Avatar." },
    );
    if (res.ok) router.refresh();
  };

  const handleGenerate = async () => {
    if (bioPrompt.trim().length < 10) return;
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/avatar/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bioText: bioPrompt.trim(),
          applyRubricToActiveStream: applyRubric,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, text: data.error || "Generation failed." });
      } else {
        setAvatar((prev) => ({ ...prev, ...data.avatarPatch }));
        setFeedback({
          ok: true,
          text: data.rubricApplied
            ? `Avatar drafted and 100-pt Scoring Rubric updated for "${activeStreamName}". Review and click Save Avatar.`
            : "Avatar drafted! Review the fields below and click Save Avatar.",
        });
        router.refresh();
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Network error.",
      });
    } finally {
      setGenerating(false);
    }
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

      {/* 60-Second AI Avatar & Rubric Builder */}
      <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Wand2 className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Build My Avatar &amp; Rubric in 60 Seconds
            </h2>
            <p className="text-xs text-slate-600">
              Describe who you are, what you build, and what you want to follow
              — in Arabic, French, or English.
            </p>
          </div>
        </div>
        <textarea
          dir="auto"
          rows={3}
          placeholder="Example: أنا مطور Full-Stack أعمل بـ TypeScript و Next.js في المغرب، أهتم بـ AI Agents وأداء PostgreSQL وفرص العمل الهجينة في الدار البيضاء والرباط..."
          value={bioPrompt}
          onChange={(e) => setBioPrompt(e.target.value)}
          className="text-start [unicode-bidi:plaintext] w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={applyRubric}
              onChange={(e) => setApplyRubric(e.target.checked)}
            />
            Also auto-update the 100-pt Scoring Rubric for &ldquo;
            {activeStreamName}&rdquo;
          </label>
          <button
            type="button"
            disabled={generating || bioPrompt.trim().length < 10}
            onClick={handleGenerate}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Generate Avatar
          </button>
        </div>
      </section>

      {/* Identity & Scout Worldview */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-slate-800" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Owner Identity &amp; Scout Voice
            </h2>
            <p className="text-xs text-slate-500">
              Your Avatar filters the web through your eyes and speaks in Scout
              Mode.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Avatar Name
            </label>
            <input
              value={avatar.name}
              onChange={(e) =>
                setAvatar((p) => ({ ...p, name: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Voice Perspective
            </label>
            <select
              value={avatar.voiceMode}
              onChange={(e) =>
                setAvatar((p) => ({
                  ...p,
                  voiceMode: e.target.value as AvatarProfile["voiceMode"],
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="scout">
                Scout Mode (Personal advisor speaking to you)
              </option>
              <option value="owner_ghostwriter">
                Owner Ghostwriter (First-person shareable voice)
              </option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Role &amp; Technical Background
          </label>
          <textarea
            rows={2}
            value={avatar.roleAndBackground}
            onChange={(e) =>
              setAvatar((p) => ({ ...p, roleAndBackground: e.target.value }))
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Current Focus (What matters most to you this month)
          </label>
          <textarea
            rows={2}
            value={avatar.currentFocus}
            onChange={(e) =>
              setAvatar((p) => ({ ...p, currentFocus: e.target.value }))
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {/* Green / Red Flags */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-emerald-700">
              Green Flags (Boost score)
            </label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. Post-mortems with latency numbers"
                value={greenInput}
                onChange={(e) => setGreenInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!greenInput.trim()) return;
                  setAvatar((p) => ({
                    ...p,
                    greenFlags: Array.from(
                      new Set([...p.greenFlags, greenInput.trim()]),
                    ),
                  }));
                  setGreenInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {avatar.greenFlags.map((flag) => (
                <span
                  key={flag}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800"
                >
                  {flag}
                  <button
                    type="button"
                    onClick={() =>
                      setAvatar((p) => ({
                        ...p,
                        greenFlags: p.greenFlags.filter((x) => x !== flag),
                      }))
                    }
                    className="cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-rose-700">
              Red Flags (Penalize / Skip)
            </label>
            <div className="flex gap-2">
              <input
                placeholder="e.g. Hype threads, PR announcements"
                value={redInput}
                onChange={(e) => setRedInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!redInput.trim()) return;
                  setAvatar((p) => ({
                    ...p,
                    redFlags: Array.from(
                      new Set([...p.redFlags, redInput.trim()]),
                    ),
                  }));
                  setRedInput("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {avatar.redFlags.map((flag) => (
                <span
                  key={flag}
                  className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs text-rose-700"
                >
                  {flag}
                  <button
                    type="button"
                    onClick={() =>
                      setAvatar((p) => ({
                        ...p,
                        redFlags: p.redFlags.filter((x) => x !== flag),
                      }))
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
      </section>

      {/* Bilingual Bridge Configuration */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Languages className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Bilingual Bridge (Original FR/EN + Deep Arabic)
            </h2>
            <p className="text-xs text-slate-500">
              Skim concise original takeaways on top, then read deep conceptual
              explanations &amp; mini-glossaries in Arabic.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Language Mode
            </label>
            <select
              value={avatar.localization.mode}
              onChange={(e) =>
                setAvatar((p) => ({
                  ...p,
                  localization: {
                    ...p.localization,
                    mode: e.target.value as LocalizationConfig["mode"],
                  },
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="bilingual_bridge">
                Bilingual Bridge (Original TL;DR + Deep Arabic Breakdown &amp;
                Glossary)
              </option>
              <option value="target_first">
                Target-Language Focused (Arabic-first with original link)
              </option>
              <option value="original_only">
                Original Language Only (No translation)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Translation Language
            </label>
            <select
              value={avatar.localization.targetLanguage}
              onChange={(e) =>
                setAvatar((p) => ({
                  ...p,
                  localization: {
                    ...p.localization,
                    targetLanguage: e.target
                      .value as LocalizationConfig["targetLanguage"],
                  },
                }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="ar">العربية (Arabic — RTL)</option>
              <option value="fr">Français (French)</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={avatar.localization.preserveTechnicalTerms}
              onChange={(e) =>
                setAvatar((p) => ({
                  ...p,
                  localization: {
                    ...p.localization,
                    preserveTechnicalTerms: e.target.checked,
                  },
                }))
              }
            />
            Preserve English technical terms inline (e.g. keep Next.js, RAG, p99
            latency untranslated)
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={avatar.localization.telegramExpandableBlock}
              onChange={(e) =>
                setAvatar((p) => ({
                  ...p,
                  localization: {
                    ...p.localization,
                    telegramExpandableBlock: e.target.checked,
                  },
                }))
              }
            />
            Use expandable Arabic blockquote on Telegram (tap to expand on
            mobile)
          </label>
        </div>

        {/* Learned Preferences Memory */}
        {avatar.learnedPreferences.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
              Learned Preferences from Your 👍 / 👎 Feedback
            </p>
            <div className="flex flex-wrap gap-1.5">
              {avatar.learnedPreferences.map((pref) => (
                <span
                  key={pref}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
                >
                  {pref}
                  <button
                    type="button"
                    onClick={() =>
                      setAvatar((p) => ({
                        ...p,
                        learnedPreferences: p.learnedPreferences.filter(
                          (x) => x !== pref,
                        ),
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
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Avatar &amp; Bilingual Settings
          </button>
        </div>
      </section>
    </div>
  );
}
