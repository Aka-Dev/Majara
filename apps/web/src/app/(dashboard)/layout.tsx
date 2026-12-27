import { AppShell } from "@/components/app-shell";
import { requireOwnerSession } from "@/lib/auth-guard";
import { getActiveStreamContext } from "@/lib/stream-context";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireOwnerSession();
  const { activeStream, streams } = await getActiveStreamContext(session);

  return (
    <AppShell
      user={session.user}
      isOwnerAdmin={session.isOwnerAdmin}
      activeStream={activeStream}
      streams={streams}
    >
      {children}
    </AppShell>
  );
}
