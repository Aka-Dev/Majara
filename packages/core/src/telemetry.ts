import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

const DEFAULT_RUNS_LOG_PATH = path.resolve(process.cwd(), "data", "runs.jsonl");

export interface ModelPricing {
  inputPerMillionUsd: number;
  cachedInputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

/**
 * Standard paid-tier API rates (USD per 1M tokens) as of 2026.
 * Used to estimate what a run WOULD cost outside Google AI Studio's free tier.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  "gemini-3.5-flash-lite": {
    inputPerMillionUsd: 0.3,
    cachedInputPerMillionUsd: 0.03,
    outputPerMillionUsd: 2.5,
  },
  "gemini-2.5-flash": {
    inputPerMillionUsd: 0.3,
    cachedInputPerMillionUsd: 0.03,
    outputPerMillionUsd: 2.5,
  },
};

const FALLBACK_PRICING: ModelPricing = {
  inputPerMillionUsd: 0.3,
  cachedInputPerMillionUsd: 0.03,
  outputPerMillionUsd: 2.5,
};

export interface GeminiUsageMetadataLike {
  promptTokenCount?: number;
  cachedContentTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

export interface LlmCallRecord {
  spanName: string;
  model: string;
  durationMs: number;
  retries: number;
  promptTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  estimatedPaidTierUsd: number;
}

export interface LlmCallObservationContext {
  startedAt: Date;
  endedAt: Date;
  temperature?: number;
  input?: unknown;
  output?: unknown;
}

export interface StageSpanContext {
  stageName: string;
  startedAt: Date;
  endedAt: Date;
  durationMs: number;
  errorMessage?: string;
}

export interface RunCounts {
  rawFetched: number;
  freshAfterDedupe: number;
  removedArchived: number;
  mergedIntraRun: number;
  triagedCount: number;
  scrapedFullText: number;
  scrapedFallback: number;
  finalPicks: number;
}

export interface RunTelemetryRecord {
  runId: string;
  startedAt: string;
  finishedAt: string;
  mode: "live" | "dry_run" | "eval";
  status: "success" | "skipped_empty" | "error";
  errorMessage?: string;
  model: string;
  langfuseTraceId?: string;
  counts: RunCounts;
  stagesMs: Record<string, number>;
  llmCalls: LlmCallRecord[];
  totals: {
    callCount: number;
    retryCount: number;
    promptTokens: number;
    cachedTokens: number;
    outputTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
    estimatedPaidTierUsd: number;
  };
  pickedUrls: string[];
}

/**
 * Pluggable observer hook — Langfuse or Opik can attach here
 * without changing any agent or pipeline code.
 */
export interface TelemetryObserver {
  onStageComplete?(stage: StageSpanContext): void;
  onLlmCall?(record: LlmCallRecord, context?: LlmCallObservationContext): void;
  onRunComplete?(record: RunTelemetryRecord): Promise<void> | void;
  getTraceId?(): string | undefined;
}

export function estimatePaidTierCostUsd(
  model: string,
  usage: {
    promptTokens: number;
    cachedTokens: number;
    outputTokens: number;
    thoughtsTokens: number;
  },
): number {
  const pricing = MODEL_PRICING[model] ?? FALLBACK_PRICING;
  const uncachedPromptTokens = Math.max(0, usage.promptTokens - usage.cachedTokens);
  // Reasoning/thoughts tokens are billed at the output token rate in Gemini API
  const billableOutputTokens = usage.outputTokens + usage.thoughtsTokens;

  const cost =
    (uncachedPromptTokens * pricing.inputPerMillionUsd +
      usage.cachedTokens * pricing.cachedInputPerMillionUsd +
      billableOutputTokens * pricing.outputPerMillionUsd) /
    1_000_000;

  return Number(cost.toFixed(6));
}

export class RunTracker {
  readonly runId = randomUUID();
  readonly startedAt = new Date().toISOString();
  private readonly startHr = performance.now();
  private readonly mode: "live" | "dry_run" | "eval";
  private readonly model: string;
  private readonly observers: TelemetryObserver[];

  private readonly stagesMs: Record<string, number> = {};
  private readonly llmCalls: LlmCallRecord[] = [];
  private pickedUrls: string[] = [];
  private langfuseTraceId?: string;
  private counts: RunCounts = {
    rawFetched: 0,
    freshAfterDedupe: 0,
    removedArchived: 0,
    mergedIntraRun: 0,
    triagedCount: 0,
    scrapedFullText: 0,
    scrapedFallback: 0,
    finalPicks: 0,
  };

  constructor(
    mode: "live" | "dry_run" | "eval",
    model: string,
    observers: TelemetryObserver[] = [],
  ) {
    this.mode = mode;
    this.model = model;
    this.observers = observers;
  }

  async timeStage<T>(stageName: string, fn: () => Promise<T>): Promise<T> {
    const startedAt = new Date();
    const t0 = performance.now();
    let errorMessage: string | undefined;
    try {
      return await fn();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      const durationMs = Math.round(performance.now() - t0);
      const endedAt = new Date();
      this.stagesMs[stageName] = durationMs;
      for (const observer of this.observers) {
        observer.onStageComplete?.({
          stageName,
          startedAt,
          endedAt,
          durationMs,
          ...(errorMessage ? { errorMessage } : {}),
        });
      }
    }
  }

  updateCounts(partial: Partial<RunCounts>): void {
    this.counts = { ...this.counts, ...partial };
  }

  setPickedUrls(urls: string[]): void {
    this.pickedUrls = urls;
  }

  setLangfuseTraceId(traceId: string): void {
    this.langfuseTraceId = traceId;
  }

  getLangfuseTraceId(): string | undefined {
    if (this.langfuseTraceId) return this.langfuseTraceId;
    for (const observer of this.observers) {
      const id = observer.getTraceId?.();
      if (id) return id;
    }
    return undefined;
  }

  recordLlmCall(input: {
    spanName: string;
    model: string;
    durationMs: number;
    retries: number;
    usage?: GeminiUsageMetadataLike;
    temperature?: number;
    promptInput?: unknown;
    promptOutput?: unknown;
  }): LlmCallRecord {
    const promptTokens = input.usage?.promptTokenCount ?? 0;
    const cachedTokens = input.usage?.cachedContentTokenCount ?? 0;
    const outputTokens = input.usage?.candidatesTokenCount ?? 0;
    const thoughtsTokens = input.usage?.thoughtsTokenCount ?? 0;
    const totalTokens =
      input.usage?.totalTokenCount ?? promptTokens + outputTokens + thoughtsTokens;

    const endedAt = new Date();
    const startedAt = new Date(endedAt.getTime() - Math.max(0, Math.round(input.durationMs)));

    const record: LlmCallRecord = {
      spanName: input.spanName,
      model: input.model,
      durationMs: Math.round(input.durationMs),
      retries: input.retries,
      promptTokens,
      cachedTokens,
      outputTokens,
      thoughtsTokens,
      totalTokens,
      estimatedPaidTierUsd: estimatePaidTierCostUsd(input.model, {
        promptTokens,
        cachedTokens,
        outputTokens,
        thoughtsTokens,
      }),
    };

    const obsContext: LlmCallObservationContext = {
      startedAt,
      endedAt,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.promptInput !== undefined ? { input: input.promptInput } : {}),
      ...(input.promptOutput !== undefined ? { output: input.promptOutput } : {}),
    };

    this.llmCalls.push(record);
    for (const observer of this.observers) {
      observer.onLlmCall?.(record, obsContext);
    }
    return record;
  }

  finalize(
    status: "success" | "skipped_empty" | "error",
    errorMessage?: string,
  ): RunTelemetryRecord {
    const totals = this.llmCalls.reduce(
      (acc, call) => ({
        callCount: acc.callCount + 1,
        retryCount: acc.retryCount + call.retries,
        promptTokens: acc.promptTokens + call.promptTokens,
        cachedTokens: acc.cachedTokens + call.cachedTokens,
        outputTokens: acc.outputTokens + call.outputTokens,
        thoughtsTokens: acc.thoughtsTokens + call.thoughtsTokens,
        totalTokens: acc.totalTokens + call.totalTokens,
        estimatedPaidTierUsd: Number(
          (acc.estimatedPaidTierUsd + call.estimatedPaidTierUsd).toFixed(6),
        ),
      }),
      {
        callCount: 0,
        retryCount: 0,
        promptTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        thoughtsTokens: 0,
        totalTokens: 0,
        estimatedPaidTierUsd: 0,
      },
    );

    const traceId = this.getLangfuseTraceId();

    const record: RunTelemetryRecord = {
      runId: this.runId,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      mode: this.mode,
      status,
      ...(errorMessage ? { errorMessage } : {}),
      model: this.model,
      ...(traceId ? { langfuseTraceId: traceId } : {}),
      counts: { ...this.counts },
      stagesMs: {
        ...this.stagesMs,
        total: Math.round(performance.now() - this.startHr),
      },
      llmCalls: [...this.llmCalls],
      totals,
      pickedUrls: [...this.pickedUrls],
    };

    return record;
  }

  async persistAndReport(
    record: RunTelemetryRecord,
    logPath = DEFAULT_RUNS_LOG_PATH,
  ): Promise<void> {
    await mkdir(path.dirname(logPath), { recursive: true });
    await appendFile(logPath, `${JSON.stringify(record)}\n`, "utf-8");

    await this.notifyRunComplete(record);
    printTelemetryReport(record);
  }

  async notifyRunComplete(record: RunTelemetryRecord): Promise<void> {
    for (const observer of this.observers) {
      await observer.onRunComplete?.(record);
    }
  }
}

export function printTelemetryReport(record: RunTelemetryRecord): void {
  const totalSec = ((record.stagesMs.total ?? 0) / 1000).toFixed(1);
  const stageLine = Object.entries(record.stagesMs)
    .filter(([k]) => k !== "total")
    .map(([k, ms]) => `${k}=${(ms / 1000).toFixed(1)}s`)
    .join(" | ");

  console.log("\n================ OBSERVABILITY & COST REPORT ================");
  console.log(`Run ID:    ${record.runId} (${record.mode}, ${record.status})`);
  console.log(`Model:     ${record.model}`);
  console.log(`Duration:  ${totalSec}s (${stageLine || "n/a"})`);
  console.log(
    `LLM Calls: ${record.totals.callCount} calls (${record.totals.retryCount} retries)`,
  );
  console.log(
    `Tokens:    ${record.totals.totalTokens.toLocaleString()} total ` +
      `(in: ${record.totals.promptTokens.toLocaleString()}, ` +
      `out: ${record.totals.outputTokens.toLocaleString()}, ` +
      `thoughts: ${record.totals.thoughtsTokens.toLocaleString()})`,
  );
  console.log(
    `Est Cost:  $${record.totals.estimatedPaidTierUsd.toFixed(5)} USD paid-tier equiv ` +
      `(~$${(record.totals.estimatedPaidTierUsd * 52).toFixed(2)}/yr | $0.00 on Free Tier)`,
  );

  if (record.llmCalls.length > 0) {
    console.log("Per-call breakdown:");
    for (const call of record.llmCalls) {
      console.log(
        `  - ${call.spanName}: ${(call.durationMs / 1000).toFixed(1)}s | ` +
          `in=${call.promptTokens} out=${call.outputTokens} thoughts=${call.thoughtsTokens} | ` +
          `$${call.estimatedPaidTierUsd.toFixed(5)}` +
          (call.retries > 0 ? ` (${call.retries} retries)` : ""),
      );
    }
  }
  console.log("=============================================================\n");
}
