---
name: code-security-perf-review
description: >-
  Structured 3-pillar review playbook for auditing code quality, security, and
  performance across the AI Weekly Newsletter monorepo (core, db, agent, web).
  Use when asked to review a PR, diff, file, or feature before merging or deploying.
---

# Code, Security & Performance Review Playbook

Perform a structured, evidence-based audit across **three pillars** using the project invariants in `AGENTS.md`. Every finding must cite an exact `file:line`, explain the concrete impact, and provide a minimal, actionable fix.

## Step 1: Collect Scope
- If reviewing uncommitted work, inspect `git status --short` and `git diff` (or `git diff --staged`).
- If reviewing specific files or a feature, read the target files and their immediate callers/schemas.
- Run fast deterministic checks via `npm run agent:review -- --static-only` when appropriate.

## Step 2: Three-Pillar Audit Checklist

### Pillar 1 — Code Quality & Architecture
- **Monorepo boundaries:** Verify one-way imports (`core` → `db` → `agent` → `web`) and compiled export paths.
- **Type & Schema safety:** Validate external inputs, API bodies, Server Actions, and LLM JSON outputs with Zod schemas.
- **Error handling & invariants:** Check `Promise.allSettled` channel isolation, Write-After-At-Least-One-Send archiving, and `unstable_cache` JSON serialization (never return raw `Date` instances from `unstable_cache` callbacks without converting to ISO strings).
- **Test coverage:** Flag missing unit tests for non-trivial parsing, security guards, or failure paths.

### Pillar 2 — Security Audit
- **Auth & Access Control:** Confirm `requireOwnerSession()` / `requireOwnerApiSession()` on all non-public routes, Server Actions, and API endpoints.
- **SSRF & Scraping:** Verify `assertSafeExternalUrl(..., { checkDns: true })`, manual redirect hop validation (`redirect: "manual"`), and response byte caps before `JSDOM`/XML parsing.
- **Injection & XSS:** Check HTML/Telegram escaping, iframe `sandbox` attributes, SQL parameterization in Drizzle, and `<candidates>`/`<articles>` prompt-injection framing.
- **Secret Hygiene:** Confirm server-only env vars never leak into `"use client"` components, error responses, or tracked Git files.

### Pillar 3 — Performance & Cost Audit
- **Neon Postgres & Next.js Caching:** Check for N+1 queries, over-fetched JSONB columns (`digest`, `llmCalls`), missing `revalidateTag` invalidations, or unnecessary `force-dynamic` bottlenecks.
- **Serverless 60s Budget:** Verify `web_ui` triggers respect bounded retries, concurrency limits, and per-request timeouts.
- **Client Bundle & UX:** Flag unnecessary heavy client imports (e.g., `recharts` outside Overview), missing loading states, or blocking navigations.
- **LLM Token & Cost Efficiency:** Check prompt bloat, batch sizes, and structured schema compactness.

## Step 3: Report Format
Output a concise Markdown scorecard:
1. **Scores (1–10):** Code Quality, Security, Performance.
2. **Findings grouped by severity:** `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`.
   - Format: `- **[SEVERITY | Category]** `file:line` — What is wrong, why it matters, and exact fix.`
3. **Verdict:** `APPROVE`, `APPROVE WITH SUGGESTIONS`, or `CHANGES REQUESTED`.
