import { GoogleGenAI } from "@google/genai";

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Missing GEMINI_API_KEY in environment. Add your Google AI Studio key to .env.",
    );
  }
  return new GoogleGenAI({ apiKey });
}

export function isRetryableGeminiError(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: number }).status;
    if (typeof status === "number") {
      return status === 429 || status >= 500;
    }
  }
  return true;
}

export interface RetryResult<T> {
  value: T;
  retries: number;
  durationMs: number;
}

export async function withGeminiRetry<T>(
  label: string,
  operation: () => Promise<T>,
  maxRetries = 4,
): Promise<RetryResult<T>> {
  const started = performance.now();
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const value = await operation();
      return {
        value,
        retries: attempt,
        durationMs: performance.now() - started,
      };
    } catch (error) {
      const isLastAttempt = attempt === maxRetries;
      if (isLastAttempt || !isRetryableGeminiError(error)) {
        throw error;
      }
      const jitterMs = Math.floor(Math.random() * 1_500);
      const waitMs = 2_000 * 2 ** attempt + jitterMs;
      console.warn(
        `[${label}] Transient failure (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${waitMs}ms...`,
        error instanceof Error ? error.message : error,
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw new Error(`[${label}] Exhausted retries unexpectedly.`);
}
