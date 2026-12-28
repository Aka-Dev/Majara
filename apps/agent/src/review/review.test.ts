import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatReviewMarkdown,
  runStaticReviewChecks,
  shouldFailBuild,
  type ReviewReport,
} from "./static-checks.js";

describe("runStaticReviewChecks", () => {
  it("flags server secrets referenced inside a use client component", () => {
    const findings = runStaticReviewChecks([
      {
        path: "apps/web/src/components/bad-client.tsx",
        content: `"use client";\nconst key = process.env.GEMINI_API_KEY;\nexport function Bad() { return <div>{key}</div>; }`,
      },
    ]);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.severity, "CRITICAL");
    assert.equal(findings[0]?.category, "security");
    assert.equal(findings[0]?.line, 2);
  });

  it("flags API routes missing requireOwnerApiSession while exempting /api/auth/", () => {
    const unprotected = runStaticReviewChecks([
      {
        path: "apps/web/src/app/api/runs/custom/route.ts",
        content: `export async function POST() { return Response.json({ ok: true }); }`,
      },
    ]);
    assert.equal(unprotected.length, 1);
    assert.equal(unprotected[0]?.severity, "CRITICAL");

    const authRoute = runStaticReviewChecks([
      {
        path: "apps/web/src/app/api/auth/[...all]/route.ts",
        content: `export const GET = () => new Response("ok");`,
      },
    ]);
    assert.equal(authRoute.length, 0);

    const privateScheduleRoute = runStaticReviewChecks([
      {
        path: "apps/web/src/app/api/schedules/check/route.ts",
        content: `import { handleSchedule } from "@vercel/schedules";\nexport const POST = handleSchedule(async () => {});`,
      },
    ]);
    assert.equal(privateScheduleRoute.length, 0);

    const unprotectedScheduleRoute = runStaticReviewChecks([
      {
        path: "apps/web/src/app/api/schedules/check/route.ts",
        content: `export async function POST() { return Response.json({ ok: true }); }`,
      },
    ]);
    assert.equal(unprotectedScheduleRoute.length, 1);
    assert.equal(unprotectedScheduleRoute[0]?.severity, "CRITICAL");
  });

  it("flags unsafe redirect: follow in scraper.ts and unbounded response.text() in feed tester", () => {
    const findings = runStaticReviewChecks([
      {
        path: "apps/agent/src/scraper.ts",
        content: `fetch(url, { redirect: "follow" });`,
      },
      {
        path: "apps/web/src/app/api/feeds/test/route.ts",
        content: `import { requireOwnerApiSession } from "@/lib/auth-guard";\nexport async function POST() {\n  await requireOwnerApiSession();\n  const xml = await response.text();\n  return Response.json({ xml });\n}`,
      },
    ]);
    assert.equal(findings.length, 2);
    assert.equal(findings[0]?.severity, "HIGH");
    assert.equal(findings[1]?.severity, "HIGH");
    assert.match(findings[1]?.title ?? "", /Unbounded response\.text/);
  });

  it("formats review reports to Markdown and evaluates failOn thresholds", () => {
    const report: ReviewReport = {
      summary: "Looks mostly solid.",
      verdict: "APPROVE_WITH_SUGGESTIONS",
      scores: { code: 9, security: 9, performance: 8 },
      findings: [
        {
          severity: "MEDIUM",
          category: "performance",
          file: "packages/db/src/repository.ts",
          line: 42,
          title: "Unbounded list query",
          issue: "Missing limit clause.",
          suggestion: "Add .limit(50).",
        },
      ],
    };

    const md = formatReviewMarkdown(report);
    assert.match(md, /APPROVE_WITH_SUGGESTIONS/);
    assert.match(md, /\[MEDIUM \| performance\]/);
    assert.equal(shouldFailBuild(report.findings, "high"), false);
    assert.equal(shouldFailBuild(report.findings, "medium"), true);
  });
});
