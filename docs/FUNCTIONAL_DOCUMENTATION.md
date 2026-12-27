# Functional Documentation — AI & Dev Weekly Newsletter (V2)

## 1. Product Overview

**AI & Dev Weekly** is a zero-cost (\$0/month) automated curation and newsletter delivery platform built for software and AI engineers. It continuously monitors engineering blogs, podcasts, and Hacker News, filters out noise and previously sent links, scores and deep-reads the highest-signal items using Google Gemini, and delivers a concise weekly digest via **Gmail** and **Telegram**, managed through a single-owner **Next.js Admin Dashboard**.

### Key Goals
- **High signal, zero fluff:** Prioritize primary engineering sources, architecture deep-dives, benchmarks, and post-mortems while rejecting hype, PR announcements, and clickbait.
- **Zero duplicate deliveries:** Canonicalize URLs and persist sent items in Postgres so the same story is never delivered twice.
- **Full transparency & control:** Every AI run logs token usage, latency, estimated paid-tier equivalent cost, and Langfuse traces, with live editing of feeds, topics, scoring rubric, schedule, and email styling.

---

## 2. User Roles & Access Control

The Admin Dashboard is designed as a **Single-Owner Admin Portal**:
- **Authentication:** GitHub OAuth via Better Auth (`/login`).
- **Authorization:** Restricted strictly to the email configured in `OWNER_EMAIL`. Any other GitHub account is blocked during both sign-up (`databaseHooks.user.create.before`) and runtime session validation (`requireOwnerSession` / `requireOwnerApiSession`).
- **Local Development Fallback:** If `OWNER_EMAIL` is unset and `NODE_ENV !== "production"`, local setup access is permitted to streamline onboarding.

---

## 3. End-to-End Weekly Curation Lifecycle

```mermaid
flowchart LR
  A["1. Ingest (RSS + Hacker News)"] --> B["2. Deduplicate (Archive + Intra-Run)"]
  B --> C["3. Stage 1 AI Triage (Rubric Scoring)"]
  C --> D["4. Full-Text Scrape (SSRF-Guarded Readability)"]
  D --> E["5. Stage 2 Editorial Summarization"]
  E --> F["6. Deliver (Gmail + Telegram)"]
  F --> G["7. Archive Sent URLs & Record Telemetry"]
```

1. **Ingest:** Fetches enabled RSS/Atom/Podcast feeds and top Hacker News stories within the configured `lookbackDays` window (filtering HN by `minScore` and `maxItems`).
2. **Deduplicate:** Canonicalizes URLs (removing `www.`, tracking parameters like `utm_*` / `ref` / `fbclid`, `#fragments`, and trailing slashes), removes URLs already present in `archive_entries`, and merges intra-run duplicates (e.g., preserving both an RSS snippet and HN community score).
3. **Stage 1 Triage:** Sends candidates in compact batches to Gemini, scoring every item against the configured 100-point rubric. Items below `minScoreToInclude` are discarded; the top `triageTopN` advance.
4. **Full-Text Extraction:** Fetches the full article HTML for triaged candidates (guarded against SSRF, private IPs, unsafe redirects, and oversized payloads) and extracts clean article text via Mozilla Readability. If a page blocks scraping or is too short, it gracefully falls back to the RSS/HN snippet (`fallback_snippet`).
5. **Stage 2 Summarization:** Deep-reads the enriched candidates and curates the final `finalTopCount` picks with an editorial intro, category, score, TL;DR, bullet takeaways, and "Why it matters", enforcing story diversity and factual grounding (no invented benchmarks on snippet fallbacks).
6. **Delivery:** Sends the formatted HTML/plaintext digest via Gmail SMTP and/or chunked HTML messages via Telegram Bot API.
7. **Write-After-Send Archiving & Telemetry:** Persists sent URLs to `archive_entries` only after delivery succeeds (at least one enabled channel succeeds), and records full run metrics (`pipeline_runs`) + Langfuse traces.

---

## 4. Admin Dashboard Modules

### 4.1 Overview & Observability (`/`)
- **KPI Strip:** Displays Last Run status, Average Latency, Average Tokens per Run, and Estimated Annual Cost (paid-tier equivalent).
- **Manual Pipeline Trigger:**
  - **Run Dry Preview:** Executes the full AI curation pipeline without sending emails/Telegram messages or modifying the archive. Saves the digest in `pipeline_runs` so it can be inspected immediately.
  - **Send Now:** Runs the full pipeline and delivers immediately to all enabled channels.
  - **60-Second Cooldown:** Server-side rate limit (`429`) prevents accidental double-clicks from burning LLM quota or sending duplicate newsletters.
- **Observability Charts:** Recharts visualizations for *Tokens per Run* and *Latency (seconds)*.
- **Recent Pipeline Runs Table:** Shows date, mode (`live` / `dry_run`), status (`success` / `error` / `skipped_empty`), pick count, tokens, duration, estimated cost, Langfuse trace link, and an **Inspect** drawer to read any run's curated digest and email preview.

### 4.2 Sources & Topics (`/sources`)
- **RSS & Podcast Feeds:** Add, enable/disable, or delete feeds (`article` or `podcast`). Includes a **Test** button that validates the URL with HTTPS-only SSRF protection and fetches live feed metadata before saving.
- **Topics & Exclusions:** Maintain prioritized target topics and excluded/low-value topics injected dynamically into both Stage 1 and Stage 2 prompts.
- **Lookback & Hacker News Controls:** Configure `lookbackDays` (1–30 days), HN toggle, endpoint (`topstories` / `beststories` / `newstories`), `maxItems` (1–100), and `minScore`.

### 4.3 Scoring Rubric (`/rubric`)
- **Funnel Controls:** Tune `triageTopN` (candidates deep-read), `finalTopCount` (final newsletter picks), and `minScoreToInclude` (quality floor).
- **Weighted Criteria:** Customize criterion names, descriptions, and point weights. **Business Rule:** All criterion weights must sum to exactly **100 points** (validated both in the UI and server-side Zod schema).

### 4.4 Delivery, Schedule & Email Studio (`/delivery`)
- **Gmail SMTP Channel:** Toggle Gmail delivery and optionally override `NEWSLETTER_TO` recipient email.
- **Telegram Bot Channel:** Toggle Telegram delivery, toggle bullet takeaways, optionally override `TELEGRAM_CHAT_ID`, and click **Send Test** to verify connectivity. Built-in validation blocks bot usernames (e.g. `@...bot`) and the bot's own numeric ID.
- **Weekly Schedule:** Enable/pause automated delivery and pick Day of Week, Hour (0–23), and Timezone. GitHub Actions checks every hour and dispatches once per local calendar day when the configured window matches.
- **Live Email Preview Studio:** Edit newsletter title, subtitle, header accent color, and footer note with an instant desktop/mobile HTML preview rendered against the latest real digest (or a built-in sample digest).

### 4.5 Deduplication Archive (`/archive`)
- Displays every previously delivered URL with normalized URL, title, source name, and sent timestamp.
- Supports client-side search filtering and one-click deletion to re-allow a previously sent article in future runs.

---

## 5. Golden Evaluation Suite (`npm run agent:eval`)

Validates prompt quality and regression safety against [golden-dataset.json](file:///c:/dev/ai-weekly-newsletter/evals/golden-dataset.json) across 15 automated checks:
- **Suite A — Triage Accuracy & Security:** Verifies `must_pick` articles score high, `must_reject` fluff/crypto/hiring posts score low, prompt-injection payloads are neutralized, and overall signal separation is ≥ 40 points.
- **Suite B — Story Deduplication & LLM-as-a-Judge Faithfulness:** Verifies overlapping coverage of the same announcement collapses to the deeper engineering post and runs a temperature-`0.0` faithfulness judge checking for fabricated claims (0 unsupported claims, faithfulness ≥ 4/5).

---

## 6. Operational Edge Cases & Troubleshooting

| Symptom | Cause | Resolution |
| --- | --- | --- |
| Telegram HTTP 403 `"bot can't send messages to the bot"` | `TELEGRAM_CHAT_ID` set to bot's `@username` or bot ID | Send `/start` to the bot in Telegram, run `npm run agent:telegram-id`, and save the returned numeric chat ID. |
| `Cooldown active. Please wait Xs` | Manual run triggered within 60 seconds of the previous run | Wait for the remaining cooldown window before retrying. |
| Run status `skipped_empty` | No fresh articles passed deduplication or `minScoreToInclude` | Check enabled feeds, lookback window, or Archive entries. |
| Partial delivery warning | One channel succeeded while another failed | Sent URLs are archived to prevent duplicate emails on the succeeded channel; fix the failing channel config before the next run. |
