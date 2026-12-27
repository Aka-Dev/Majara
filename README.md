# AI Weekly Newsletter (V2 Monorepo)

A zero-cost ($0/month) TypeScript monorepo combining a two-stage AI curation agent, Neon Postgres (Drizzle ORM), Gmail SMTP + Telegram Bot delivery, Langfuse Cloud tracing, Golden Evaluations, and a responsive Next.js Admin UI secured with Better Auth (GitHub OAuth).

## Monorepo Structure

```text
ai-weekly-newsletter/
├── packages/
│   ├── core/          # Shared Zod schemas, SSRF URL guard, schedule logic, email & Telegram renderers, telemetry
│   └── db/            # Drizzle ORM + Neon Postgres schema, migrations, repository, V1 seed script
├── apps/
│   ├── agent/         # AI curator worker (HN/RSS -> Dedupe -> Triage -> Readability -> Summarize -> Deliver)
│   └── web/           # Next.js App Router Admin UI (Better Auth, Recharts, Live Email Preview Studio)
├── config/            # V1 seed source configs
├── data/              # V1 seed archive & telemetry logs
├── evals/             # Golden evaluation dataset
└── .github/workflows/ # Hourly dynamic schedule check on GitHub Actions
```

## Documentation

- [Functional Documentation](docs/FUNCTIONAL_DOCUMENTATION.md) — Product overview, curation lifecycle, Admin UI feature guide, Golden Evals, and troubleshooting.
- [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md) — Monorepo architecture, Neon/Drizzle schema, Next.js caching, AI pipeline internals, security model, and deployment runbooks.

## Common Commands

```bash
# Install all workspace dependencies
npm install

# Database migrations & seed
npm run db:migrate
npm run db:seed

# Run the responsive Admin UI locally (http://localhost:3000)
npm run dev:web

# Run the AI agent pipeline
npm run agent:preview          # Dry run (no send/archive, saves preview.html + DB telemetry)
npm run agent:start            # Live send to enabled channels (Gmail + Telegram)
npm run agent:check-schedule   # Hourly GitHub Actions schedule dispatcher
npm run agent:eval             # Golden Evaluation Suite (15 checks)
npm run agent:telegram-id      # Discover your TELEGRAM_CHAT_ID after sending /start to your bot

# Quality checks
npm run typecheck
npm test
npm run build
```

## Deployment ($0/month)

1. **Admin UI (`apps/web`)**: Import repo in Vercel, set **Root Directory** to `apps/web`, and add your `.env` variables (including `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `OWNER_EMAIL`).
2. **GitHub OAuth Callback URL**: Add `<your-vercel-url>/api/auth/callback/github` (and `http://localhost:3000/api/auth/callback/github` for local dev) in your GitHub OAuth App settings.
3. **GitHub Actions Scheduler**: Add `DATABASE_URL`, `GEMINI_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `NEWSLETTER_TO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `LANGFUSE_*` as repository secrets.
