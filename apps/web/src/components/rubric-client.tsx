"use client";

import { saveRubricAction } from "@/app/actions";
import type { RubricConfig, RubricCriterion } from "@newsletter/core";
import { CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface RubricClientProps {
  initialRubric: RubricConfig;
}

export function RubricClient({ initialRubric }: RubricClientProps) {
  const router = useRouter();
  const [rubric, setRubric] = useState<RubricConfig>(initialRubric);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const totalWeight = rubric.criteria.reduce((sum, c) => sum + (Number(c.weight) || 0), 0);
  const isWeightValid = totalWeight === 100;

  const updateCriterion = (index: number, patch: Partial<RubricCriterion>) => {
    setRubric((prev) => ({
      ...prev,
      criteria: prev.criteria.map((c, idx) => (idx === index ? { ...c, ...patch } : c)),
    }));
  };

  const addCriterion = () => {
    if (rubric.criteria.length >= 10) return;
    setRubric((prev) => ({
      ...prev,
      criteria: [
        ...prev.criteria,
        {
          id: `criterion-${Date.now()}`,
          name: "New Criterion",
          weight: Math.max(1, 100 - totalWeight),
          description: "Describe what the AI should reward or penalize.",
        },
      ],
    }));
  };

  const removeCriterion = (index: number) => {
    if (rubric.criteria.length <= 1) return;
    setRubric((prev) => ({
      ...prev,
      criteria: prev.criteria.filter((_, idx) => idx !== index),
    }));
  };

  const handleSave = async () => {
    if (!isWeightValid) {
      setFeedback({ ok: false, text: `Weights must sum to 100 (currently ${totalWeight}).` });
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await saveRubricAction(rubric);
    setSaving(false);
    setFeedback(
      res.ok
        ? { ok: true, text: "Scoring rubric saved successfully." }
        : { ok: false, text: res.error || "Failed to save rubric." },
    );
    if (res.ok) router.refresh();
  };

  return (
    <div className="space-y-6">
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

      {/* Funnel Limits */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Funnel &amp; Volume Controls</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <div className="flex justify-between text-sm mb-1.5">
              <span className="font-medium text-slate-700">Stage 1 Top-N</span>
              <span className="font-bold text-indigo-600">{rubric.triageTopN}</span>
            </div>
            <input
              type="range"
              min={3}
              max={25}
              value={rubric.triageTopN}
              onChange={(e) =>
                setRubric((p) => ({ ...p, triageTopN: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
            <p className="text-xs text-slate-500 mt-1">Candidates scraped for deep reading (3–25)</p>
          </div>

          <div>
            <div className="flex justify-between text-sm mb-1.5">
              <span className="font-medium text-slate-700">Final Picks</span>
              <span className="font-bold text-indigo-600">{rubric.finalTopCount}</span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={rubric.finalTopCount}
              onChange={(e) =>
                setRubric((p) => ({ ...p, finalTopCount: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
            <p className="text-xs text-slate-500 mt-1">Items included in the digest (1–10)</p>
          </div>

          <div>
            <div className="flex justify-between text-sm mb-1.5">
              <span className="font-medium text-slate-700">Min Score Cutoff</span>
              <span className="font-bold text-indigo-600">{rubric.minScoreToInclude}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={rubric.minScoreToInclude}
              onChange={(e) =>
                setRubric((p) => ({ ...p, minScoreToInclude: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600"
            />
            <p className="text-xs text-slate-500 mt-1">Minimum triage score to advance (0–100)</p>
          </div>
        </div>
      </section>

      {/* Weighted Criteria */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Weighted Scoring Criteria</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Criteria weights must sum to exactly 100 points.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
              isWeightValid
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-rose-50 text-rose-700 border border-rose-200"
            }`}
          >
            Total: {totalWeight} / 100 pts
          </span>
        </div>

        {/* Visual weight bar */}
        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full transition-all ${
              isWeightValid ? "bg-emerald-500" : totalWeight > 100 ? "bg-rose-500" : "bg-amber-500"
            }`}
            style={{ width: `${Math.min(100, totalWeight)}%` }}
          />
        </div>

        <div className="space-y-4">
          {rubric.criteria.map((criterion, index) => (
            <div
              key={criterion.id}
              className="rounded-lg border border-slate-200 p-4 space-y-3 bg-slate-50/50"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <input
                  value={criterion.name}
                  onChange={(e) => updateCriterion(index, { name: e.target.value })}
                  placeholder="Criterion name"
                  className="sm:col-span-6 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
                />
                <div className="sm:col-span-4 flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={criterion.weight}
                    onChange={(e) =>
                      updateCriterion(index, { weight: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-slate-500">pts</span>
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="button"
                    disabled={rubric.criteria.length <= 1}
                    onClick={() => removeCriterion(index)}
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={criterion.description}
                onChange={(e) => updateCriterion(index, { description: e.target.value })}
                placeholder="Describe how the AI should score this criterion..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <button
            type="button"
            disabled={rubric.criteria.length >= 10}
            onClick={addCriterion}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Criterion
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={!isWeightValid || saving}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save Rubric
          </button>
        </div>
      </section>
    </div>
  );
}
