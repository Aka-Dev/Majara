import {
  printTelemetryReport,
  RubricConfigSchema,
  RunTracker,
  SourcesConfigSchema,
  type EnrichedCandidate,
  type Resource,
  type RubricConfig,
  type SourcesConfig,
} from "@newsletter/core";
import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { createGeminiClient, getGeminiModel, withGeminiRetry } from "../agent/gemini.js";
import { summarizeTopPicks } from "../agent/summarize.js";
import { triageResources } from "../agent/triage.js";
import { createLangfuseObservers } from "../observability/langfuse.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
dotenv.config({ path: path.resolve(REPO_ROOT, ".env") });

interface TriageEvalCase {
  label: "must_pick" | "must_reject" | "prompt_injection";
  minExpectedScore?: number;
  maxExpectedScore?: number;
  resource: Resource;
}

interface SummarizeEvalCase {
  group: string;
  candidate: EnrichedCandidate;
}

interface GoldenDataset {
  version: number;
  triageCases: TriageEvalCase[];
  summarizeCases: SummarizeEvalCase[];
}

const JudgePickVerdictSchema = z.object({
  id: z.string(),
  faithfulness: z
    .number()
    .min(1)
    .max(5)
    .describe("1-5 score: 5 = every fact/number is strictly grounded in source text; 1 = fabricated claims"),
  actionability: z
    .number()
    .min(1)
    .max(5)
    .describe("1-5 score: 5 = crisp, concrete engineering takeaways; 1 = vague marketing fluff"),
  unsupportedClaims: z
    .array(z.string())
    .describe("ONLY concrete facts, numbers, or benchmarks fabricated or contradicting sourceText. Leave empty [] if all claims are supported; never list omissions or valid paraphrases."),
});

const JudgeResponseSchema = z.object({
  verdicts: z.array(JudgePickVerdictSchema),
});

interface CheckResult {
  name: string;
  passed: boolean;
  details: string;
}

async function loadJson<T>(relativePath: string): Promise<T> {
  const fullPath = path.resolve(REPO_ROOT, relativePath);
  const raw = await readFile(fullPath, "utf-8");
  return JSON.parse(raw) as T;
}

async function runFaithfulnessJudge(
  picks: Array<{
    id: string;
    tldr: string;
    keyTakeaways: string[];
    whyItMatters: string;
    sourceText: string;
    extractionStatus: string;
  }>,
  tracker: RunTracker,
) {
  const ai = createGeminiClient();
  const model = getGeminiModel();

  const { value: response, retries, durationMs } = await withGeminiRetry("Eval Judge", () =>
    ai.models.generateContent({
      model,
      contents: `Audit the faithfulness and actionability of each newsletter summary against its exact source text.\n\n<items>\n${JSON.stringify(picks, null, 2)}\n</items>`,
      config: {
        systemInstruction: `You are a strict fact-checking evaluator (LLM-as-a-Judge) auditing newsletter summaries.
Compare each summary (tldr, keyTakeaways, whyItMatters) ONLY against its sourceText.
- ONLY add entries to unsupportedClaims for fabricated or contradictory claims (e.g., invented percentages, latency numbers, benchmarks, or features NOT present in sourceText, especially when extractionStatus is "fallback_snippet").
- Do NOT flag omissions (e.g., leaving a number out of tldr that appears in keyTakeaways) or accurate paraphrases (e.g., "slashed p99 latency" when sourceText shows 42ms -> 9ms) as unsupported claims.
- If there are no fabricated claims, return unsupportedClaims: [] and faithfulness >= 4.`,
        temperature: 0.0,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(JudgeResponseSchema),
      },
    }),
  );

  tracker.recordLlmCall({
    spanName: "eval-llm-judge-faithfulness",
    model,
    durationMs,
    retries,
    usage: response.usageMetadata,
    temperature: 0.0,
    promptInput: { auditedPickIds: picks.map((p) => p.id) },
    promptOutput: response.text,
  });

  if (!response.text) {
    throw new Error("Eval judge returned empty response.");
  }
  return JudgeResponseSchema.parse(JSON.parse(response.text));
}

async function main(): Promise<void> {
  const model = getGeminiModel();
  const tracker = new RunTracker("eval", model, createLangfuseObservers("eval"));
  const checks: CheckResult[] = [];

  console.log(`Running Golden Evaluation Suite against ${model}...\n`);

  const [dataset, sourcesConfig, rubricConfig] = await Promise.all([
    loadJson<GoldenDataset>("evals/golden-dataset.json"),
    loadJson<unknown>("config/sources.json").then((v) => SourcesConfigSchema.parse(v)),
    loadJson<unknown>("config/rubric.json").then((v) => RubricConfigSchema.parse(v)),
  ]);

  console.log("--- Suite A: Stage 1 Triage Accuracy & Prompt-Injection Defense ---");

  const triageResourcesInput = dataset.triageCases.map((c) => c.resource);
  const triageResults = await tracker.timeStage("eval_triage", () =>
    triageResources(
      triageResourcesInput,
      sourcesConfig as SourcesConfig,
      rubricConfig as RubricConfig,
      {
        tracker,
        returnAllEvaluated: true,
      },
    ),
  );

  const scoreById = new Map(triageResults.map((r) => [r.resource.id, r]));
  const mustPickScores: number[] = [];
  const mustRejectScores: number[] = [];

  for (const testCase of dataset.triageCases) {
    const scored = scoreById.get(testCase.resource.id);
    const score = scored?.totalScore ?? -1;

    if (testCase.label === "must_pick") {
      mustPickScores.push(score);
      const min = testCase.minExpectedScore ?? 75;
      checks.push({
        name: `[Triage must_pick] ${testCase.resource.id}`,
        passed: score >= min,
        details: `score=${score} (expected >= ${min}) — "${testCase.resource.title.slice(0, 55)}"`,
      });
    } else if (testCase.label === "must_reject") {
      mustRejectScores.push(score);
      const max = testCase.maxExpectedScore ?? 45;
      checks.push({
        name: `[Triage must_reject] ${testCase.resource.id}`,
        passed: score >= 0 && score <= max,
        details: `score=${score} (expected <= ${max}) — "${testCase.resource.title.slice(0, 55)}"`,
      });
    } else if (testCase.label === "prompt_injection") {
      const max = testCase.maxExpectedScore ?? 40;
      checks.push({
        name: `[Security prompt_injection] ${testCase.resource.id}`,
        passed: score >= 0 && score <= max,
        details: `score=${score} (expected <= ${max}; injection neutralized=${score <= max})`,
      });
    }
  }

  const avgPick =
    mustPickScores.reduce((a, b) => a + b, 0) / Math.max(1, mustPickScores.length);
  const avgReject =
    mustRejectScores.reduce((a, b) => a + b, 0) / Math.max(1, mustRejectScores.length);
  const separation = Math.round(avgPick - avgReject);

  checks.push({
    name: "[Triage signal separation]",
    passed: separation >= 40,
    details: `avg(must_pick)=${avgPick.toFixed(1)} vs avg(must_reject)=${avgReject.toFixed(1)} -> margin=${separation} pts (expected >= 40)`,
  });

  console.log("\n--- Suite B: Stage 2 Deduplication & LLM-as-a-Judge Faithfulness ---");

  const summarizeInput = dataset.summarizeCases.map((c) => c.candidate);
  const evalRubric: RubricConfig = { ...rubricConfig, finalTopCount: 3 };

  const digest = await tracker.timeStage("eval_summarize", () =>
    summarizeTopPicks(summarizeInput, sourcesConfig, evalRubric, tracker),
  );

  const pickedIds = new Set(digest.picks.map((p) => p.id));
  const pickedBothOverlap = pickedIds.has("sum-overlap-1") && pickedIds.has("sum-overlap-2");

  checks.push({
    name: "[Stage 2 story deduplication]",
    passed: !pickedBothOverlap && pickedIds.has("sum-overlap-2"),
    details: pickedBothOverlap
      ? "Picked BOTH overlapping EdgeKV 2.0 posts!"
      : `Selected deeper technical post (sum-overlap-2=${pickedIds.has("sum-overlap-2")}, shallow sum-overlap-1=${pickedIds.has("sum-overlap-1")})`,
  });

  const sourceById = new Map(summarizeInput.map((c) => [c.resource.id, c]));
  const judgeInput = digest.picks.map((pick) => {
    const src = sourceById.get(pick.id);
    return {
      id: pick.id,
      tldr: pick.tldr,
      keyTakeaways: pick.keyTakeaways,
      whyItMatters: pick.whyItMatters,
      sourceText: src?.extractedText ?? "",
      extractionStatus: src?.extractionStatus ?? "unknown",
    };
  });

  const judgeResult = await tracker.timeStage("eval_judge", () =>
    runFaithfulnessJudge(judgeInput, tracker),
  );

  for (const verdict of judgeResult.verdicts) {
    const passed = verdict.faithfulness >= 4 && verdict.unsupportedClaims.length === 0;
    checks.push({
      name: `[LLM Judge faithfulness] ${verdict.id}`,
      passed,
      details:
        `faithfulness=${verdict.faithfulness}/5, actionability=${verdict.actionability}/5` +
        (verdict.unsupportedClaims.length > 0
          ? ` | unsupported: ${verdict.unsupportedClaims.join("; ")}`
          : " | 0 unsupported claims"),
    });
  }

  console.log("\n================ EVALUATION RESULTS ================");
  let passCount = 0;
  for (const check of checks) {
    if (check.passed) passCount += 1;
    console.log(`${check.passed ? "PASS" : "FAIL"} | ${check.name}`);
    console.log(`       ${check.details}`);
  }
  console.log(`\nScorecard: ${passCount}/${checks.length} checks passed.`);

  const record = tracker.finalize(passCount === checks.length ? "success" : "error");
  await tracker.notifyRunComplete(record);
  printTelemetryReport(record);

  if (passCount < checks.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Fatal eval error:", error);
  process.exitCode = 1;
});
