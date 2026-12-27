import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env';

export type GeminiErrorKind =
  | 'missing_key'
  | 'invalid_key'
  | 'rate_limited'
  | 'timeout'
  | 'upstream_error';

export class GeminiClientError extends Error {
  public readonly kind: GeminiErrorKind;
  public readonly statusCode?: number;

  constructor(kind: GeminiErrorKind, message: string, statusCode?: number) {
    super(message);
    this.name = 'GeminiClientError';
    this.kind = kind;
    this.statusCode = statusCode;
  }
}

export interface GeminiGenerateRequest {
  model: string;
  systemInstruction: string;
  input: string;
  responseSchema?: Record<string, unknown>;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface GeminiGenerateResult {
  text: string;
  model: string;
}

export interface GeminiTextGenerator {
  generate(request: GeminiGenerateRequest): Promise<GeminiGenerateResult>;
}

export interface GeminiClientOptions {
  apiKey?: string;
  defaultTimeoutMs?: number;
  defaultMaxRetries?: number;
  baseRetryDelayMs?: number;
}

function classifyUpstreamError(error: unknown): GeminiClientError {
  if (error instanceof GeminiClientError) {
    return error;
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : undefined;

  if (lower.includes('timed out') || lower.includes('timeout')) {
    return new GeminiClientError('timeout', 'Gemini request timed out.', 504);
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  ) {
    return new GeminiClientError(
      'rate_limited',
      'Gemini AI rate limit or quota exceeded. Please try again shortly.',
      429
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied')
  ) {
    return new GeminiClientError(
      'invalid_key',
      'Gemini API credentials were rejected. Check GEMINI_API_KEY configuration on the server.',
      503
    );
  }

  return new GeminiClientError(
    'upstream_error',
    rawMessage || 'Gemini AI service returned an error.',
    status && status >= 400 ? status : 503
  );
}

function isRetryable(kind: GeminiErrorKind): boolean {
  return kind === 'rate_limited' || kind === 'upstream_error' || kind === 'timeout';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const handle = setTimeout(resolve, ms);
    handle.unref?.();
  });
}

/**
 * Shared server-side Gemini Interactions API client.
 * Reads credentials strictly from process.env / injected options, never logs keys,
 * enforces per-request timeouts, and retries transient rate limits / 5xx errors.
 */
export class InteractionsGeminiClient implements GeminiTextGenerator {
  private readonly apiKey: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMaxRetries: number;
  private readonly baseRetryDelayMs: number;
  private client: GoogleGenAI | null = null;

  constructor(options: GeminiClientOptions = {}) {
    this.apiKey = (options.apiKey ?? env.geminiApiKey).trim();
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? env.geminiTimeoutMs;
    this.defaultMaxRetries = options.defaultMaxRetries ?? env.geminiMaxRetries;
    this.baseRetryDelayMs = Math.max(25, options.baseRetryDelayMs ?? 350);
  }

  private getClient(): GoogleGenAI {
    if (!this.apiKey) {
      throw new GeminiClientError(
        'missing_key',
        'GEMINI_API_KEY is not configured on the server.',
        503
      );
    }

    if (!this.client) {
      this.client = new GoogleGenAI({
        apiKey: this.apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }

    return this.client;
  }

  async generate(request: GeminiGenerateRequest): Promise<GeminiGenerateResult> {
    const ai = this.getClient();
    const timeoutMs = Math.max(500, request.timeoutMs ?? this.defaultTimeoutMs);
    const maxRetries = Math.min(3, Math.max(0, request.maxRetries ?? this.defaultMaxRetries));
    const model = request.model.trim() || env.geminiModel;

    let lastError: GeminiClientError | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      let timeoutHandle: NodeJS.Timeout | undefined;
      try {
        const apiPromise = ai.interactions.create({
          model,
          system_instruction: request.systemInstruction,
          input: request.input,
          generation_config: { thinking_level: 'minimal' },
          ...(request.responseSchema
            ? {
                response_format: {
                  type: 'text' as const,
                  mime_type: 'application/json' as const,
                  schema: request.responseSchema,
                },
              }
            : {}),
          store: false,
        });

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new GeminiClientError('timeout', 'Gemini request timed out.', 504));
          }, timeoutMs);
          timeoutHandle.unref?.();
        });

        const interaction = await Promise.race([apiPromise, timeoutPromise]);
        const output = typeof interaction.output_text === 'string'
          ? interaction.output_text.trim()
          : '';

        if (!output) {
          throw new GeminiClientError(
            'upstream_error',
            'Gemini AI returned an empty response.',
            503
          );
        }

        return { text: output, model };
      } catch (error: unknown) {
        const classified = classifyUpstreamError(error);
        lastError = classified;

        if (
          attempt >= maxRetries ||
          !isRetryable(classified.kind) ||
          classified.kind === 'missing_key' ||
          classified.kind === 'invalid_key'
        ) {
          throw classified;
        }

        await sleep(this.baseRetryDelayMs * Math.pow(2, attempt));
      } finally {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
        }
      }
    }

    throw lastError ?? new GeminiClientError('upstream_error', 'Gemini AI request failed.', 503);
  }
}

export const geminiClient = new InteractionsGeminiClient();
