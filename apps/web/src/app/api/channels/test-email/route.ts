import { AuthError, requireOwnerApiSession } from "@/lib/auth-guard";
import { sendTestResendEmail } from "@newsletter/agent/resend";
import { NextResponse } from "next/server";
import { z } from "zod";

const TestEmailBodySchema = z.object({
  recipientEmail: z.email().or(z.literal("")).optional(),
  fromEmail: z.email().or(z.literal("")).optional(),
  fromName: z.string().max(60).optional(),
});

export async function POST(request: Request) {
  try {
    await requireOwnerApiSession();

    const body = await request.json().catch(() => ({}));
    const parsed = TestEmailBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid email test parameters." },
        { status: 400 },
      );
    }

    const result = await sendTestResendEmail({
      recipientEmail: parsed.data.recipientEmail || undefined,
      fromEmail: parsed.data.fromEmail || undefined,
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
