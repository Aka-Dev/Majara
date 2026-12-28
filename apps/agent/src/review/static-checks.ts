import { z } from "zod";

export const ReviewSeveritySchema = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
export type ReviewSeverity = z.infer<typeof ReviewSeveritySchema>;

export const ReviewCategorySchema = z.enum(["code", "security", "performance"]);
export type ReviewCategory = z.infer<typeof ReviewCategorySchema>;

export const ReviewFindingSchema = z.object({
  severity: ReviewSeveritySchema,
  category: ReviewCategorySchema,
  file: z.string(),
  line: z.number().int().positive().optional(),
  title: z.string(),
  issue: z.string(),
  suggestion: z.string(),
});

export type ReviewFinding = z.infer<typeof ReviewFindingSchema>;

export const ReviewReportSchema = z.object({
  summary: z.string(),
  verdict: z.enum(["APPROVE", "APPROVE_WITH_SUGGESTIONS", "CHANGES_REQUESTED"]),
  scores: z.object({
    code: z.number().int().min(1).max(10),
    security: z.number().int().min(1).max(10),
    performance: z.number().int().min(1).max(10),
  }),
  findings: z.array(ReviewFindingSchema),
});

export type ReviewReport = z.infer<typeof ReviewReportSchema>;

const SERVER_SECRET_ENV_NAMES = [
  "GEMINI_API_KEY",
  "DATABASE_URL",
  "GMAIL_APP_PASSWORD",
  "RESEND_API_KEY",
  "SLACK_WEBHOOK_URL",
  "TELEGRAM_BOT_TOKEN",
  "BETTER_AUTH_SECRET",
  "GITHUB_CLIENT_SECRET",
  "LANGFUSE_SECRET_KEY",
];

export interface FileSnapshot {
  path: string;
  content: string;
}

/**
 * Fast, deterministic static checks encoding this monorepo's security and performance invariants.
 */
export function runStaticReviewChecks(files: FileSnapshot[]): ReviewFinding[] {
  const findings: ReviewFinding[] = [];

  for (const file of files) {
    const normalizedPath = file.path.replace(/\\/g, "/");
    const lines = file.content.split(/\r?\n/);
    const isClientComponent = /^\s*["']use client["'];?/m.test(file.content);

    // 1. Server secrets referenced inside "use client" components
    if (isClientComponent) {
      for (const secret of SERVER_SECRET_ENV_NAMES) {
        const lineIdx = lines.findIndex((l) => l.includes(secret));
        if (lineIdx !== -1) {
          findings.push({
            severity: "CRITICAL",
            category: "security",
            file: normalizedPath,
            line: lineIdx + 1,
            title: `Server secret "${secret}" referenced in client component`,
            issue: `"use client" components are bundled for the browser and must never reference server-only secret "${secret}".`,
            suggestion: `Move logic using ${secret} to a Server Component, Server Action, or API Route Handler.`,
          });
        }
      }
    }

    // 2. API route handlers under apps/web/src/app/api (excluding /api/auth/ and private handleSchedule functions)
    if (
      normalizedPath.startsWith("apps/web/src/app/api/") &&
      normalizedPath.endsWith("/route.ts") &&
      !normalizedPath.includes("/api/auth/")
    ) {
      const isPrivateScheduleRoute =
        normalizedPath.includes("/api/schedules/") &&
        file.content.includes("@vercel/schedules") &&
        file.content.includes("handleSchedule");

      if (!isPrivateScheduleRoute && !file.content.includes("requireOwnerApiSession")) {
        findings.push({
          severity: "CRITICAL",
          category: "security",
          file: normalizedPath,
          line: 1,
          title: "API route missing owner session guard",
          issue: `Route handler ${normalizedPath} does not call requireOwnerApiSession().`,
          suggestion: "Call `await requireOwnerApiSession();` at the start of every exported HTTP method handler.",
        });
      }
    }

    // 3. Unsafe redirect: "follow" or unbounded response.text() in scraping/feed fetching code
    if (
      (normalizedPath.includes("scraper.ts") ||
        normalizedPath.includes("sources/rss.ts") ||
        normalizedPath.includes("api/feeds/test/route.ts")) &&
      !normalizedPath.endsWith(".test.ts")
    ) {
      const lineIdx = lines.findIndex((l) => /redirect\s*:\s*["']follow["']/.test(l));
      if (lineIdx !== -1) {
        findings.push({
          severity: "HIGH",
          category: "security",
          file: normalizedPath,
          line: lineIdx + 1,
          title: "Unsafe automatic redirect following on external URL fetch",
          issue: `Using redirect: "follow" can bypass initial SSRF checks if a remote host redirects to a private IP or localhost.`,
          suggestion: `Use fetchWithSafeRedirects(...) so every Location hop is validated via assertSafeExternalUrl(..., { checkDns: true }).`,
        });
      }

      if (normalizedPath.includes("api/feeds/test/route.ts")) {
        const unboundedIdx = lines.findIndex((l) => /\bresponse\.text\(\)/.test(l));
        if (unboundedIdx !== -1) {
          findings.push({
            severity: "HIGH",
            category: "security",
            file: normalizedPath,
            line: unboundedIdx + 1,
            title: "Unbounded response.text() read on external feed fetch",
            issue: "Reading an external HTTP response without a byte cap can exhaust serverless function memory (OOM DoS).",
            suggestion: "Use readResponseTextWithLimit(response, MAX_FEED_BYTES) instead of response.text().",
          });
        }
      }
    }

    // 4. dangerouslySetInnerHTML usage in web app
    if (normalizedPath.startsWith("apps/web/src/") && !normalizedPath.endsWith(".test.ts")) {
      const lineIdx = lines.findIndex((l) => l.includes("dangerouslySetInnerHTML"));
      if (lineIdx !== -1) {
        findings.push({
          severity: "HIGH",
          category: "security",
          file: normalizedPath,
          line: lineIdx + 1,
          title: "dangerouslySetInnerHTML detected in web component",
          issue: "Direct HTML injection can introduce XSS if fed untrusted content.",
          suggestion: "Render untrusted HTML inside a sandboxed <iframe srcDoc={...} sandbox=\"\" /> instead.",
        });
      }
    }
  }

  return findings;
}

const SEVERITY_ORDER: Record<ReviewSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export function formatReviewMarkdown(report: ReviewReport): string {
  const sorted = [...report.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  const lines: string[] = [
    "## AI Code, Security & Performance Review",
    "",
    `**Verdict:** \`${report.verdict}\` | **Code:** ${report.scores.code}/10 | **Security:** ${report.scores.security}/10 | **Performance:** ${report.scores.performance}/10`,
    "",
    report.summary,
    "",
  ];

  if (sorted.length === 0) {
    lines.push("No issues found.");
    return lines.join("\n");
  }

  lines.push("### Findings", "");
  for (const f of sorted) {
    const loc = f.line ? `${f.file}:${f.line}` : f.file;
    lines.push(`- **[${f.severity} | ${f.category}]** \`${loc}\` — **${f.title}**`);
    lines.push(`  - *Issue:* ${f.issue}`);
    lines.push(`  - *Fix:* ${f.suggestion}`);
  }

  return lines.join("\n");
}

export function shouldFailBuild(
  findings: ReviewFinding[],
  failOn: "critical" | "high" | "medium" | "none",
): boolean {
  if (failOn === "none") return false;
  const threshold =
    failOn === "critical" ? 0 : failOn === "high" ? 1 : 2;
  return findings.some((f) => SEVERITY_ORDER[f.severity] <= threshold);
}
