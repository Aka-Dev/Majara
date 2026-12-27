import type {
  LlmCallObservationContext,
  LlmCallRecord,
  RunTelemetryRecord,
  StageSpanContext,
  TelemetryObserver,
} from "@newsletter/core";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import {
  setLangfuseTracerProvider,
  startObservation,
  type LangfuseAgent,
} from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

const MAX_TRACE_TEXT_CHARS = 12_000;

function truncateForTrace(value: unknown): unknown {
  if (typeof value === "string" && value.length > MAX_TRACE_TEXT_CHARS) {
    return `${value.slice(0, MAX_TRACE_TEXT_CHARS)}\n\n[Truncated for trace size]`;
  }
  return value;
}

export class LangfuseObserver implements TelemetryObserver {
  private readonly provider: NodeTracerProvider;
  private readonly processor: LangfuseSpanProcessor;
  private readonly root: LangfuseAgent;
  private readonly baseUrl: string;

  constructor(options: {
    publicKey: string;
    secretKey: string;
    baseUrl: string;
    mode: "live" | "dry_run" | "eval";
  }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");

    this.processor = new LangfuseSpanProcessor({
      publicKey: options.publicKey,
      secretKey: options.secretKey,
      baseUrl: this.baseUrl,
      environment: options.mode,
    });

    this.provider = new NodeTracerProvider({
      spanProcessors: [this.processor],
    });

    setLangfuseTracerProvider(this.provider);

    const traceName =
      options.mode === "eval" ? "weekly-newsletter-eval" : "weekly-newsletter-agent";

    this.root = startObservation(
      traceName,
      {
        environment: options.mode,
        metadata: { mode: options.mode },
      },
      { asType: "agent" },
    );
  }

  getTraceId(): string {
    return this.root.traceId;
  }

  onStageComplete(stage: StageSpanContext): void {
    const span = startObservation(
      `stage:${stage.stageName}`,
      {
        level: stage.errorMessage ? "ERROR" : "DEFAULT",
        ...(stage.errorMessage ? { statusMessage: stage.errorMessage } : {}),
        metadata: { durationMs: stage.durationMs },
      },
      {
        asType: "span",
        parentSpanContext: this.root.otelSpan.spanContext(),
        startTime: stage.startedAt,
      },
    );
    span.end(stage.endedAt);
  }

  onLlmCall(record: LlmCallRecord, context?: LlmCallObservationContext): void {
    const now = new Date();
    const endedAt = context?.endedAt ?? now;
    const startedAt =
      context?.startedAt ?? new Date(endedAt.getTime() - Math.max(0, record.durationMs));

    const generation = startObservation(
      record.spanName,
      {
        model: record.model,
        ...(context?.temperature !== undefined
          ? { modelParameters: { temperature: context.temperature } }
          : {}),
        ...(context?.input !== undefined ? { input: truncateForTrace(context.input) } : {}),
        ...(context?.output !== undefined ? { output: truncateForTrace(context.output) } : {}),
        usageDetails: {
          input: record.promptTokens,
          output: record.outputTokens,
          ...(record.cachedTokens > 0 ? { cached_input: record.cachedTokens } : {}),
          ...(record.thoughtsTokens > 0 ? { reasoning: record.thoughtsTokens } : {}),
          total: record.totalTokens,
        },
        costDetails: {
          total: record.estimatedPaidTierUsd,
        },
        metadata: {
          retries: record.retries,
          durationMs: record.durationMs,
        },
      },
      {
        asType: "generation",
        parentSpanContext: this.root.otelSpan.spanContext(),
        startTime: startedAt,
      },
    );

    generation.end(endedAt);
  }

  async onRunComplete(record: RunTelemetryRecord): Promise<void> {
    this.root.update({
      level: record.status === "error" ? "ERROR" : "DEFAULT",
      ...(record.errorMessage ? { statusMessage: record.errorMessage } : {}),
      output: {
        status: record.status,
        counts: record.counts,
        pickedUrls: record.pickedUrls,
        totals: record.totals,
      },
      metadata: {
        runId: record.runId,
        model: record.model,
        stagesMs: record.stagesMs,
      },
    });

    const traceId = this.root.traceId;
    this.root.end();

    try {
      await this.processor.forceFlush();
      await this.provider.shutdown();
      console.log(`[Langfuse] Flushed trace ${traceId} -> ${this.baseUrl}`);
    } catch (error) {
      console.warn(
        "[Langfuse] Failed to flush telemetry spans:",
        error instanceof Error ? error.message : error,
      );
    } finally {
      setLangfuseTracerProvider(null);
    }
  }
}

export function createLangfuseObservers(
  mode: "live" | "dry_run" | "eval",
): TelemetryObserver[] {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  const baseUrl = process.env.LANGFUSE_BASE_URL?.trim() || "https://cloud.langfuse.com";

  if (!publicKey || !secretKey) {
    return [];
  }

  console.log(`[Langfuse] Tracing enabled (${baseUrl}, env: ${mode}).`);
  return [new LangfuseObserver({ publicKey, secretKey, baseUrl, mode })];
}
