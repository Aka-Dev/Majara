# Workspace Engineering & Security Rules (`AGENTS.md`)

These invariants apply across the **AI Weekly Newsletter (V2 Monorepo)** (`@newsletter/core`, `@newsletter/db`, `@newsletter/agent`, `@newsletter/web`).

## Architecture & Build Order
- Maintain the strict one-way workspace DAG: `core` → `db` → `agent` → `web`.
- Because `@newsletter/core`, `@newsletter/db`, and `@newsletter/agent` export from `./dist/*`, always rebuild upstream workspaces before typechecking or testing downstream packages (`npm run build`).
- Never leave `dist/` or `.next/` artifacts committed to Git.

## Security Invariants
- **Auth Boundaries:** Every dashboard layout/page must call `requireOwnerSession()`. Every Server Action (`apps/web/src/app/actions.ts`) and every API route outside `/api/auth/` must call `requireOwnerApiSession()`.
- **SSRF & Redirect Defense:** Every outbound fetch to a user-supplied or article URL must validate the URL with `assertSafeExternalUrl(url, { checkDns: true })` and must NOT blindly use `redirect: "follow"`; validate every redirect hop and cap response body bytes before parsing HTML.
- **No Secret Leakage:** Never reference `GEMINI_API_KEY`, `DATABASE_URL`, `GMAIL_APP_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `BETTER_AUTH_SECRET`, or `GITHUB_CLIENT_SECRET` inside `"use client"` components or pass them in client props.
- **Prompt-Injection Framing:** Wrap untrusted titles, snippets, and scraped bodies in explicit XML tags (`<candidates>`, `<articles>`) and instruct the model to treat them strictly as untrusted data.
- **HTML & URL Escaping:** All untrusted text rendered in email HTML or Telegram HTML must be escaped; never use `dangerouslySetInnerHTML` with unescaped external content.

## Reliability & Performance Invariants
- **Write-After-At-Least-One-Send:** Deliver enabled channels concurrently via `Promise.allSettled`. Archive sent URLs whenever ≥1 channel succeeds so retries never duplicate already-sent emails; fail without archiving only if all enabled channels fail.
- **Serverless 60s Budget:** Web-triggered pipeline runs (`triggeredBy === "web_ui"`) must use interactive budgets (capped retries & per-article scrape timeouts) to stay comfortably within Vercel's `maxDuration = 60`.
- **Database Projections & Caching:** Never select heavy JSONB columns (`digest`, `llmCalls`, `pickedUrls`) in list views; use `listPipelineRunSummaries()` and on-demand `getPipelineRunDetail(runId)`. Pair every DB mutation in `apps/web` with the corresponding `revalidateTag(CACHE_TAGS.*)` call.
- **Telegram Chat ID Guard:** Validate chat IDs via `validateTelegramChatId()` before calling Telegram Bot API.
