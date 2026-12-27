import { InvitesClient, type InvitedUserRow } from "@/components/invites-client";
import { requireSuperAdminSession } from "@/lib/auth-guard";
import { listInvitedUsers } from "@newsletter/db";

export default async function AdminInvitesPage() {
  await requireSuperAdminSession();
  const rows = await listInvitedUsers();

  const initialInvites: InvitedUserRow[] = rows.map((r) => ({
    email: r.email,
    role: r.role,
    invitedBy: r.invitedBy,
    maxStreams: r.maxStreams,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Invite-Only Beta Access</h1>
        <p className="text-sm text-slate-500 mt-1">
          Manage who can sign in to Majara (your brother, teammates, and early testers).
        </p>
      </div>
      <InvitesClient initialInvites={initialInvites} />
    </div>
  );
}
