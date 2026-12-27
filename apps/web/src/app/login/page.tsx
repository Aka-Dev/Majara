"use client";

import { authClient } from "@/lib/auth-client";
import { Github } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

function LoginCard() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleGitHubSignIn = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      await authClient.signIn.social({
        provider: "github",
        callbackURL: "/",
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-in failed.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-majara-canvas to-indigo-50/70 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 shadow-md p-8">
        <div className="flex items-center gap-3.5 mb-6">
          <img
            src="/majara-logo.png"
            alt="Majara logo"
            width={44}
            height={44}
            className="h-11 w-11 rounded-xl object-cover shadow-sm ring-1 ring-majara-ink/10 shrink-0"
          />
          <div>
            <h1 className="text-xl font-bold text-majara-ink">
              Majara <span className="text-majara-teal font-semibold">· ماجَرى</span>
            </h1>
            <p className="text-sm text-slate-500">AI Curation &amp; Opportunity Radar</p>
          </div>
        </div>

        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Sign in with GitHub to manage your Majara streams, sources, scoring rubrics, Resend &amp;
          Telegram delivery channels, schedules, and live AI observability.
        </p>

        {(error === "forbidden" || authError) && (
          <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
            {error === "forbidden"
              ? "Access denied. This account does not match OWNER_EMAIL."
              : authError}
          </div>
        )}

        <button
          onClick={handleGitHubSignIn}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-majara-ink hover:bg-majara-ink-soft disabled:opacity-60 text-white font-medium text-sm py-3 px-4 transition-colors cursor-pointer shadow-xs"
        >
          <Github className="h-4 w-4" />
          {loading ? "Redirecting to GitHub..." : "Continue with GitHub"}
        </button>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-majara-canvas" />}>
      <LoginCard />
    </Suspense>
  );
}
