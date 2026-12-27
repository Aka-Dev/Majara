"use client";

import {
  createMajaraStreamAction,
  deleteMajaraStreamAction,
  setActiveStreamAction,
} from "@/app/actions";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import type { MajaraStreamSummary, StreamType } from "@newsletter/core/schemas";
import {
  Archive,
  BarChart3,
  Bot,
  Briefcase,
  Loader2,
  LogOut,
  Menu,
  Plus,
  Rss,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

interface AppShellProps {
  user: {
    name: string;
    email: string;
    image?: string | null;
  };
  isOwnerAdmin?: boolean;
  activeStream: MajaraStreamSummary;
  streams: MajaraStreamSummary[];
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: BarChart3 },
  { href: "/avatar", label: "Avatar & Bilingual", icon: Bot },
  { href: "/sources", label: "Sources & Topics", icon: Rss },
  { href: "/rubric", label: "Scoring Rubric", icon: SlidersHorizontal },
  { href: "/delivery", label: "Delivery & Studio", icon: Send },
  { href: "/archive", label: "Archive", icon: Archive },
];

export function AppShell({
  user,
  isOwnerAdmin = false,
  activeStream,
  streams,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [switchingStream, setSwitchingStream] = useState(false);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newStreamName, setNewStreamName] = useState("");
  const [newStreamType, setNewStreamType] = useState<StreamType>("jobs");
  const [creating, setCreating] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const handleSignOut = async () => {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  };

  const handleSwitchStream = async (nextStreamId: string) => {
    if (nextStreamId === activeStream.id) return;
    setSwitchingStream(true);
    setStreamError(null);
    const res = await setActiveStreamAction(nextStreamId);
    setSwitchingStream(false);
    if (!res.ok) {
      setStreamError(res.error ?? "Failed to switch stream.");
      return;
    }
    setMobileOpen(false);
    router.refresh();
  };

  const handleCreateStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStreamName.trim()) return;
    setCreating(true);
    setStreamError(null);
    const res = await createMajaraStreamAction({
      name: newStreamName.trim(),
      streamType: newStreamType,
    });
    setCreating(false);
    if (!res.ok) {
      setStreamError(res.error ?? "Failed to create stream.");
      return;
    }
    setNewStreamName("");
    setCreateModalOpen(false);
    setMobileOpen(false);
    router.refresh();
  };

  const handleDeleteCurrentStream = async () => {
    if (streams.length <= 1) return;
    setSwitchingStream(true);
    setStreamError(null);
    const res = await deleteMajaraStreamAction(activeStream.id);
    setSwitchingStream(false);
    if (!res.ok) {
      setStreamError(res.error ?? "Failed to delete stream.");
      return;
    }
    router.refresh();
  };

  const streamSwitcher = (
    <div className="px-3 pt-3 pb-2 border-b border-slate-100 space-y-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Active Majara
        </span>
        <button
          type="button"
          onClick={() => {
            setStreamError(null);
            setCreateModalOpen(true);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
        >
          <Plus className="h-3 w-3" /> New
        </button>
      </div>
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Active Majara stream"
          disabled={switchingStream}
          value={activeStream.id}
          onChange={(e) => handleSwitchStream(e.target.value)}
          className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        >
          {streams.map((stream) => (
            <option key={stream.id} value={stream.id}>
              {stream.streamType === "jobs" ? "💼 " : "📰 "}
              {stream.name}
            </option>
          ))}
        </select>
        {streams.length > 1 && (
          <button
            type="button"
            disabled={switchingStream}
            onClick={handleDeleteCurrentStream}
            title="Delete current Majara stream"
            className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition-colors cursor-pointer shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="flex items-center justify-between px-1">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            activeStream.streamType === "jobs"
              ? "bg-emerald-50 text-emerald-700"
              : "bg-indigo-50 text-indigo-700",
          )}
        >
          {activeStream.streamType === "jobs" ? (
            <>
              <Briefcase className="h-2.5 w-2.5" /> Job Radar
            </>
          ) : (
            <>
              <Sparkles className="h-2.5 w-2.5" /> Knowledge
            </>
          )}
        </span>
        {switchingStream && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
      </div>
      {streamError && <p className="text-[11px] text-rose-600 px-1">{streamError}</p>}
    </div>
  );

  const visibleNavItems = isOwnerAdmin
    ? [...NAV_ITEMS, { href: "/admin/invites", label: "Beta Invites", icon: Users }]
    : NAV_ITEMS;

  const navLinks = (
    <nav className="flex-1 space-y-1 px-3 py-3">
      {visibleNavItems.map((item) => {
        const Icon = item.icon;
        const currentHref = pendingHref ?? pathname;
        const active =
          item.href === "/" ? currentHref === "/" : currentHref.startsWith(item.href);
        const isPending = pendingHref === item.href && pendingHref !== pathname;
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={true}
            onClick={() => {
              setMobileOpen(false);
              if (item.href !== pathname) {
                setPendingHref(item.href);
              }
            }}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-majara-ink text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-majara-ink",
              isPending && "opacity-90",
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", isPending && "animate-pulse")} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const brandBlock = (
    <div className="flex items-center gap-3">
      <img
        src="/majara-logo.png"
        alt="Majara logo"
        width={34}
        height={34}
        className="h-8.5 w-8.5 rounded-lg object-cover shadow-xs ring-1 ring-majara-ink/10 shrink-0"
      />
      <div className="min-w-0 leading-tight">
        <span className="font-bold text-majara-ink block truncate">Majara</span>
        <span className="text-[11px] font-medium text-majara-teal block">ماجَرى</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex items-center h-16 px-5 border-b border-slate-200">{brandBlock}</div>
        {streamSwitcher}
        {navLinks}
        <div className="border-t border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{user.name}</p>
              <p className="text-xs text-slate-500 truncate">{user.email}</p>
            </div>
            <button
              onClick={handleSignOut}
              title="Sign out"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between h-16 px-5 border-b border-slate-200">
              {brandBlock}
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {streamSwitcher}
            {navLinks}
            <div className="border-t border-slate-200 p-4 flex items-center justify-between">
              <span className="text-xs text-slate-500 truncate">{user.email}</span>
              <button
                onClick={handleSignOut}
                className="text-xs font-medium text-rose-600 hover:text-rose-700"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Stream Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setCreateModalOpen(false)}
          />
          <form
            onSubmit={handleCreateStream}
            className="relative w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Create New Majara</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Each Majara has its own sources, rubric, schedule, and delivery archive.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stream Name</label>
              <input
                required
                minLength={2}
                maxLength={60}
                placeholder="e.g. Morocco Tech Jobs Radar"
                value={newStreamName}
                onChange={(e) => setNewStreamName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Stream Type
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewStreamType("jobs")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors cursor-pointer",
                    newStreamType === "jobs"
                      ? "border-emerald-500 bg-emerald-50/70"
                      : "border-slate-200 hover:bg-slate-50",
                  )}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <Briefcase className="h-4 w-4 text-emerald-600" /> Job Radar
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Daily schedule (08:00 Morocco), job-match rubric.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setNewStreamType("knowledge")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors cursor-pointer",
                    newStreamType === "knowledge"
                      ? "border-indigo-500 bg-indigo-50/70"
                      : "border-slate-200 hover:bg-slate-50",
                  )}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-indigo-600" /> Knowledge
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Articles, podcasts, YouTube &amp; releases digest.
                  </p>
                </button>
              </div>
            </div>

            {streamError && <p className="text-xs text-rose-600">{streamError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !newStreamName.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                Create Majara
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Area */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between h-16 px-4 lg:px-8 border-b border-slate-200 bg-white/90 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-bold text-slate-900 truncate">Majara · {activeStream.name}</span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
