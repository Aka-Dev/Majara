"use client";

import { deleteArchiveEntryAction } from "@/app/actions";
import { ExternalLink, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

export interface ArchiveRow {
  normalizedUrl: string;
  originalUrl: string;
  title: string;
  sourceName: string;
  sentAt: string;
}

interface ArchiveClientProps {
  initialEntries: ArchiveRow[];
}

export function ArchiveClient({ initialEntries }: ArchiveClientProps) {
  const router = useRouter();
  const [entries, setEntries] = useState<ArchiveRow[]>(initialEntries);
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("ALL");

  const sources = useMemo(
    () => Array.from(new Set(entries.map((e) => e.sourceName))).sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (sourceFilter !== "ALL" && entry.sourceName !== sourceFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.sourceName.toLowerCase().includes(q) ||
        entry.originalUrl.toLowerCase().includes(q)
      );
    });
  }, [entries, query, sourceFilter]);

  const handleRemove = async (normalizedUrl: string) => {
    const res = await deleteArchiveEntryAction(normalizedUrl);
    if (res.ok) {
      setEntries((prev) => prev.filter((e) => e.normalizedUrl !== normalizedUrl));
      router.refresh();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            placeholder="Search sent articles..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:w-56"
        >
          <option value="ALL">All sources ({entries.length})</option>
          {sources.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No archived URLs match your filter.
          </div>
        ) : (
          filtered.map((entry) => (
            <div
              key={entry.normalizedUrl}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-slate-50"
            >
              <div className="min-w-0">
                <a
                  href={entry.originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 hover:text-indigo-600"
                >
                  <span className="truncate">{entry.title}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </a>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {entry.sourceName} · Sent {new Date(entry.sentAt).toLocaleDateString()} ·{" "}
                  {entry.normalizedUrl}
                </p>
              </div>
              <button
                onClick={() => handleRemove(entry.normalizedUrl)}
                title="Remove from archive (allows re-sending)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 px-3 py-1.5 text-xs font-medium text-slate-600 shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
