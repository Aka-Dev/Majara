import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { sendTestResendEmail } from "@newsletter/agent/resend";
import { acquireActionCooldownLease } from "@newsletter/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const TEST_EMAIL_COOLDOWN_MS = 30_000;

const TestEmailBodySchema = z.object({
  recipientEmail: z.email().or(z.literal("")).optional(),
  fromEmail: z.email().or(z.literal("")).optional(),
  fromName: z.string().max(60).optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestEmailBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid email test parameters." },
        { status: 400 },
      );
    }

    const requestedRecipient = parsed.data.recipientEmail?.trim() || undefined;
    const requestedFromEmail = parsed.data.fromEmail?.trim() || undefined;

    // Non-admin invited members can only send test emails to their own verified account email
    // and cannot override the server's Resend sender address.
    if (!session.isOwnerAdmin) {
      if (
        requestedRecipient &&
        requestedRecipient.toLowerCase() !== session.user.email.toLowerCase()
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "Invited members can only send test emails to their own account email.",
          },
          { status: 403 },
        );
      }
    }

    const lease = await acquireActionCooldownLease(
      `test_email:${session.user.id}`,
      TEST_EMAIL_COOLDOWN_MS,
    );
    if (!lease.acquired) {
      return NextResponse.json(
        {
          ok: false,
          error: `Please wait ${lease.waitSec}s before sending another test email.`,
        },
        { status: 429 },
      );
    }

    const result = await sendTestResendEmail({
      recipientEmail: session.isOwnerAdmin ? requestedRecipient : session.user.email,
      fromEmail: session.isOwnerAdmin ? requestedFromEmail : undefined,
      fromName: parsed.data.fromName || undefined,
    });

    return NextResponse.json({
      ok: true,
      message: `Test email sent via Resend to ${result.to} (from ${result.from})!`,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to send Resend test email.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
