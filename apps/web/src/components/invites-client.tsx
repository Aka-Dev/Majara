"use client";

import { inviteUserAction, removeInviteAction } from "@/app/actions";
import { Loader2, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface InvitedUserRow {
  email: string;
  role: string;
  invitedBy: string;
  maxStreams: number;
  note: string | null;
  createdAt: string;
}

interface InvitesClientProps {
  initialInvites: InvitedUserRow[];
}

export function InvitesClient({ initialInvites }: InvitesClientProps) {
  const router = useRouter();
  const [invites, setInvites] = useState<InvitedUserRow[]>(initialInvites);
  const [email, setEmail] = useState("");
  const [maxStreams, setMaxStreams] = useState(3);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await inviteUserAction({
      email: email.trim(),
      maxStreams,
      note: note.trim() || undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error || "Failed to invite user." });
      return;
    }
    setEmail("");
    setNote("");
    setFeedback({ ok: true, text: `Invited ${email.trim().toLowerCase()} to Majara!` });
    router.refresh();
  };

  const handleRevoke = async (targetEmail: string) => {
    const res = await removeInviteAction(targetEmail);
    if (res.ok) {
      setInvites((prev) => prev.filter((item) => item.email !== targetEmail));
      setFeedback({ ok: true, text: `Revoked invite for ${targetEmail}.` });
      router.refresh();
    } else {
      setFeedback({ ok: false, text: res.error || "Failed to revoke invite." });
    }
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

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Invite Brother or Teammate (GitHub OAuth Allowlist)
            </h2>
            <p className="text-xs text-slate-500">
              Invited users get their own private Avatar, Majara streams, archive, and schedule while staying strictly isolated from yours.
            </p>
          </div>
        </div>

        <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            required
            type="email"
            placeholder="teammate@example.com (must match their GitHub email)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="sm:col-span-5 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Note (e.g. Brother, Backend Teammate)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={maxStreams}
            onChange={(e) => setMaxStreams(Number(e.target.value))}
            className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value={2}>Max 2 streams</option>
            <option value={3}>Max 3 streams</option>
            <option value={5}>Max 5 streams</option>
          </select>
          <button
            type="submit"
            disabled={submitting}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-3 py-2 text-sm font-medium cursor-pointer"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Invite
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <Users className="h-4 w-4 text-slate-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            Invited Beta Members ({invites.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {invites.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">
              No beta invites yet — only OWNER_EMAIL can sign in right now.
            </p>
          ) : (
            invites.map((inv) => (
              <div
                key={inv.email}
                className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{inv.email}</p>
                  <p className="text-xs text-slate-500">
                    {inv.note ? `${inv.note} · ` : ""}Max {inv.maxStreams} streams · Invited{" "}
                    {new Date(inv.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(inv.email)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
