import { isEmailInvited } from "@newsletter/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";

export class AuthError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface OwnerSession {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
  isOwnerAdmin: boolean;
}

function isPrimaryOwner(email: string): boolean {
  const ownerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail) {
    // Allow only when OWNER_EMAIL is unset during local dev setup
    return process.env.NODE_ENV !== "production";
  }
  return email.toLowerCase() === ownerEmail;
}

async function resolveAuthorization(email: string): Promise<{
  allowed: boolean;
  isOwnerAdmin: boolean;
}> {
  if (isPrimaryOwner(email)) {
    return { allowed: true, isOwnerAdmin: true };
  }
  const invited = await isEmailInvited(email);
  return { allowed: invited, isOwnerAdmin: false };
}

/**
 * Use inside Server Components / layouts — redirects unauthenticated or uninvited users to /login.
 * Permits OWNER_EMAIL (admin) and emails present in `invited_users`.
 */
export async function requireOwnerSession(): Promise<OwnerSession> {
  const auth = getAuth();
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/login");
  }

  const { allowed, isOwnerAdmin } = await resolveAuthorization(session.user.email);
  if (!allowed) {
    redirect("/login?error=forbidden");
  }

  return { user: session.user, isOwnerAdmin };
}

/**
 * Use inside Server Components restricted strictly to the primary OWNER_EMAIL (e.g. /admin/invites).
 */
export async function requireSuperAdminSession(): Promise<OwnerSession> {
  const session = await requireOwnerSession();
  if (!session.isOwnerAdmin) {
    redirect("/");
  }
  return session;
}

/**
 * Use inside API Route Handlers and Server Actions — throws AuthError (401/403).
 * Permits OWNER_EMAIL (admin) and emails present in `invited_users`.
 */
export async function requireOwnerApiSession(): Promise<OwnerSession> {
  const auth = getAuth();
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    throw new AuthError("Unauthorized", 401);
  }

  const { allowed, isOwnerAdmin } = await resolveAuthorization(session.user.email);
  if (!allowed) {
    throw new AuthError("Forbidden: invite-only access", 403);
  }

  return { user: session.user, isOwnerAdmin };
}

/**
 * Use inside admin-only API routes & Server Actions (invite management).
 */
export async function requireSuperAdminApiSession(): Promise<OwnerSession> {
  const session = await requireOwnerApiSession();
  if (!session.isOwnerAdmin) {
    throw new AuthError("Forbidden: owner admin access required", 403);
  }
  return session;
}
