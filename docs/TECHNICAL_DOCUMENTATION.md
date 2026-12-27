# Technical Documentation — AI & Dev Weekly Newsletter (V2)

## 1. System Architecture & Monorepo Topology

This repository is an npm Workspaces TypeScript monorepo (`type: "module"`) structured in a strict one-way dependency DAG:

```mermaid
flowchart TD
  Core["@newsletter/core (Schemas, URL/SSRF Guard, Schedule, Renderers, Telemetry)"]
  Db["@newsletter/db (Drizzle ORM, Neon Serverless HTTP, Repository)"]
  Agent["@newsletter/agent (Pipeline, Gemini Triage/Summarize, Scraper, Delivery, Evals, Review)"]
  Web["@newsletter/web (Next.js 15 App Router, Better Auth, Recharts, Admin UI)"]

  Core --> Db
  Core --> Agent
  Core --> Web
  Db --> Agent
  Db --> Web
  Agent --> Web
```

### Workspace Build Order
Because `@newsletter/core`, `@newsletter/db`, and `@newsletter/agent` export compiled artifacts from `./dist/*`, builds **must** follow dependency order:
```bash
npm run build --workspace=@newsletter/core
npm run build --workspace=@newsletter/db
npm run build --workspace=@newsletter/agent
npm run build --workspace=@newsletter/web
```
(Wrapped by root `npm run build` and configured in `apps/web/vercel.json` for Vercel deployments.)

---

## 2. Database Schema & Data Access (`@newsletter/db`)

- **Engine:** Neon Serverless PostgreSQL accessed via `@neondatabase/serverless` HTTP driver (`neon(url)`) + `drizzle-orm/neon-http` ([client.ts](file:///c:/dev/ai-weekly-newsletter/packages/db/src/client.ts)).
- **Lazy Initialization:** `getDb()` initializes on first call (safe during Next.js static build without `DATABASE_URL`).

### Tables ([schema.ts](file:///c:/dev/ai-weekly-newsletter/packages/db/src/schema.ts))

| Table | Primary Key | Purpose |
| --- | --- | --- |
| `rss_feeds` | `id` (`text`) | RSS/Podcast feed registry (`name`, `url` unique, `type`, `enabled`, health status). |
| `app_config` | `key` (`text`) | JSONB key-value store for `sources_meta`, `rubric`, `channels`, `schedule`, `email_design`. |
| `archive_entries` | `normalized_url` (`text`) | Canonicalized deduplication ledger of delivered URLs. |
| `pipeline_runs` | `run_id` (`text`) | Execution telemetry (`counts`, `stages_ms`, `llm_calls`, `totals`, `picked_urls`, `digest` JSONB, `langfuse_trace_id`). |
| `user`, `session`, `account`, `verification` | `id` (`text`) | Better Auth PostgreSQL adapter tables. |

### Query Optimizations ([repository.ts](file:///c:/dev/ai-weekly-newsletter/packages/db/src/repository.ts))
- `getEffectiveConfig()` loads all `app_config` rows in a single `SELECT *` in parallel with `listRssFeeds()`.
- `listPipelineRunSummaries()` projects only lightweight summary columns + `hasDigest` boolean (`digest IS NOT NULL`), omitting heavy `digest`, `llm_calls`, and `picked_urls` JSONB blobs.
- `getPipelineRunDetail(runId)` loads a single run's full `digest` and stage telemetry on demand for the Overview inspector drawer.
- `countArchiveEntries()` uses `SELECT count(*)` for Overview KPIs.
- `getLatestDigest()` filters `WHERE digest IS NOT NULL ORDER BY started_at DESC LIMIT 1`.

---

## 3. Web App Architecture & Caching (`@newsletter/web`)

- **Framework:** Next.js 15 (`App Router`, React 19, Tailwind CSS v4, Turbopack in dev via `next dev --turbopack --port 3000`).
- **Authentication:** Better Auth ([auth.ts](file:///c:/dev/ai-weekly-newsletter/apps/web/src/lib/auth.ts)) with GitHub OAuth, Drizzle PG adapter, `OWNER_EMAIL` enforcement, and 5-minute signed `session.cookieCache`.
- **Route Protection:**
  - Dashboard layout ([layout.tsx](file:///c:/dev/ai-weekly-newsletter/apps/web/src/app/(dashboard)/layout.tsx)) enforces `requireOwnerSession()` (redirects unauthenticated/non-owner requests to `/login`).
  - All Server Actions ([actions.ts](file:///c:/dev/ai-weekly-newsletter/apps/web/src/app/actions.ts)) and API Route Handlers enforce `requireOwnerApiSession()` (returns `401`/`403`).

### Multi-Layer Caching Strategy
1. **Client Router Cache:** `experimental.staleTimes.dynamic = 30` in [next.config.ts](file:///c:/dev/ai-weekly-newsletter/apps/web/next.config.ts) + `prefetch={true}` and optimistic pending tab state in [app-shell.tsx](file:///c:/dev/ai-weekly-newsletter/apps/web/src/components/app-shell.tsx) + [loading.tsx](file:///c:/dev/ai-weekly-newsletter/apps/web/src/app/(dashboard)/loading.tsx) skeleton.
2. **Server Data Cache:** [queries.ts](file:///c:/dev/ai-weekly-newsletter/apps/web/src/lib/queries.ts) wraps DB reads in `unstable_cache` with tagged invalidation:
   - `config`, `feeds` (300s fallback TTL) — invalidated immediately via `revalidateTag` on every mutation in `actions.ts`.
   - `runs`, `archive` (30s fallback TTL so external GitHub Actions cron runs appear promptly) — invalidated immediately in `actions.ts` and `POST /api/runs/trigger`.

### API Endpoints
- `GET/POST /api/auth/[...all]` — Better Auth handler.
- `POST /api/feeds/test` — Owner-guarded SSRF-safe RSS feed validator.
- `POST /api/channels/test-telegram` — Owner-guarded Telegram test message dispatcher.
- `POST /api/runs/trigger` — Owner-guarded manual pipeline trigger (`dryRun: boolean`, 60s server cooldown, `maxDuration = 60`).
- `GET /api/runs/[runId]` — Owner-guarded on-demand run detail & digest fetcher.

---

## 4. AI Curation Pipeline (`@newsletter/agent`)

### Stage Breakdown
1. **Ingest ([hackernews.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/sources/hackernews.ts), [rss.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/sources/rss.ts)):** Concurrent fetches with `10s` per-request timeouts and per-feed SSRF validation (`assertSafeExternalUrl(..., { checkDns: true })`).
2. **Deduplicate ([archive.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/archive.ts)):** Canonicalizes URLs via `normalizeUrl()`, filters archived URLs, and merges intra-run duplicates.
3. **Stage 1 Triage ([triage.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/agent/triage.ts)):** Batches up to 45 candidates (concurrency 2) using compact positional JSON schema (`{ e: [{ i, s: number[] }] }`) to minimize output tokens, `temperature: 0.2`, and `withGeminiRetry`.
4. **Scraper ([scraper.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/scraper.ts)):** Extracts full article text via `JSDOM` + `@mozilla/readability` with bounded concurrency, manual SSRF-checked redirect hops (max 3), `2 MB` body cap, and `6,000`-char truncation; gracefully falls back to snippet on error.
5. **Stage 2 Summarize ([summarize.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/agent/summarize.ts)):** Single structured-output Gemini call (`NewsletterDigestSchema`, `temperature: 0.3`), validating ID integrity against input candidates.
6. **Delivery ([gmail.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/delivery/gmail.ts), [telegram.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/delivery/telegram.ts), [pipeline.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/pipeline.ts)):**
   - Runs enabled channels via `Promise.allSettled` for failure isolation.
   - Enforces **Write-After-At-Least-One-Send**: archives sent URLs if ≥1 channel succeeds so retries never duplicate already-sent emails; surfaces partial channel warnings in `errorMessage`.
   - Applies tighter interactive timeouts/retries (`maxRetries: 1`, `timeoutMs: 6_500`) when `triggeredBy === "web_ui"` to stay safely under Vercel Hobby's 60s `maxDuration`.
7. **Observability ([langfuse.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/observability/langfuse.ts), [telemetry.ts](file:///c:/dev/ai-weekly-newsletter/packages/core/src/telemetry.ts)):** Tracks per-stage latency, token counts, retries, and paid-tier cost estimates; exports OpenTelemetry traces to Langfuse Cloud when configured.

---

## 5. Security Architecture

- **SSRF & DNS Rebinding Guard ([url.ts](file:///c:/dev/ai-weekly-newsletter/packages/core/src/url.ts)):** Enforces `https:` only, blocks `localhost`, `.local`, `.internal`, IPv4/IPv6 private/loopback/link-local/CGNAT/metadata ranges (including `::ffff:` IPv4-mapped IPv6), resolves DNS before fetch, and validates every redirect hop in `scraper.ts`.
- **Prompt-Injection Defense:** Untrusted article titles, snippets, and scraped bodies are delimited in `<candidates>` / `<articles>` blocks with explicit system instructions treating them strictly as data; verified by Suite A in `npm run agent:eval`.
- **XSS / HTML Injection Prevention:** Both email HTML ([email.ts](file:///c:/dev/ai-weekly-newsletter/packages/core/src/render/email.ts)) and Telegram HTML ([telegram.ts](file:///c:/dev/ai-weekly-newsletter/packages/core/src/render/telegram.ts)) escape untrusted text and validate URLs before rendering.
- **Telegram Chat ID Guard ([schemas.ts](file:///c:/dev/ai-weekly-newsletter/packages/core/src/schemas.ts)):** `validateTelegramChatId()` rejects bot `@usernames` and the bot's own numeric ID prefix.

---

## 6. Environment Variables Reference

| Variable | Required | Used By | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | `db`, `agent`, `web` | Neon PostgreSQL connection string (`sslmode=require`). |
| `GEMINI_API_KEY` | Yes | `agent`, `web` | Google AI Studio API key for Gemini curation, evals, and code review. |
| `GEMINI_MODEL` | No | `agent` | Defaults to `gemini-3.5-flash-lite`. |
| `GMAIL_USER` | If Gmail on | `agent`, `web` | Gmail address for SMTP (`smtp.gmail.com:465`). |
| `GMAIL_APP_PASSWORD` | If Gmail on | `agent`, `web` | 16-char Google App Password (never regular password). |
| `NEWSLETTER_TO` | No | `agent` | Default recipient email (falls back to `GMAIL_USER`). |
| `TELEGRAM_BOT_TOKEN` | If Telegram on | `agent`, `web` | Bot token from `@BotFather`. |
| `TELEGRAM_CHAT_ID` | If Telegram on | `agent`, `web` | Personal numeric chat ID (from `npm run agent:telegram-id`) or public channel `@username`. |
| `BETTER_AUTH_SECRET` | Yes (prod) | `web` | 32+ character random secret for signing sessions. |
| `BETTER_AUTH_URL` | Yes | `web` | Canonical URL (`http://localhost:3000` locally, `https://<app>.vercel.app` in prod). |
| `GITHUB_CLIENT_ID` | Yes | `web` | GitHub OAuth App Client ID. |
| `GITHUB_CLIENT_SECRET` | Yes | `web` | GitHub OAuth App Client Secret. |
| `OWNER_EMAIL` | Yes (prod) | `web` | Single-owner GitHub email allowed to access the dashboard. |
| `LANGFUSE_PUBLIC_KEY` | No | `agent` | Optional Langfuse Cloud observability public key. |
| `LANGFUSE_SECRET_KEY` | No | `agent` | Optional Langfuse Cloud observability secret key. |
| `LANGFUSE_BASE_URL` | No | `agent`, `web` | Defaults to `https://cloud.langfuse.com`. |

---

## 7. CI/CD, Deployment & Automated Review

- **CI ([.github/workflows/ci.yml](file:///c:/dev/ai-weekly-newsletter/.github/workflows/ci.yml)):** Runs `npm ci`, full workspace `npm run build`, `npm run typecheck`, and `npm test` on push/PR.
- **Weekly Scheduler ([.github/workflows/weekly-newsletter.yml](file:///c:/dev/ai-weekly-newsletter/.github/workflows/weekly-newsletter.yml)):** Runs hourly (`0 * * * *`) calling `npm run check-schedule --workspace=@newsletter/agent`, plus manual `workflow_dispatch` with optional `dry_run`.
- **Vercel Deployment ([apps/web/vercel.json](file:///c:/dev/ai-weekly-newsletter/apps/web/vercel.json)):** Set Vercel **Root Directory** to `apps/web`; `vercel.json` builds all upstream monorepo packages (`cd ../.. && npm run build`) before finalizing Next.js output.
- **AI Code, Security & Performance Review:**
  - Interactive Antigravity rules & skill: [AGENTS.md](file:///c:/dev/ai-weekly-newsletter/AGENTS.md) and `.agents/skills/code-security-perf-review/SKILL.md`.
  - Automated CLI / CI reviewer: `npm run agent:review` ([run-review.ts](file:///c:/dev/ai-weekly-newsletter/apps/agent/src/review/run-review.ts)).
