import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export type ModerationCategory =
  | 'safe'
  | 'abusive_language'
  | 'hate_speech'
  | 'harassment'
  | 'threat';

export interface ModerationResult {
  allowed: boolean;
  category: ModerationCategory;
  reason?: string;
}

export interface ModerationService {
  moderateMessage(text: string): Promise<ModerationResult>;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are the real-time content moderator for Krikbuzz Live, a cricket fan chat lounge.
Evaluate the fan's chat message and respond strictly with JSON matching the schema.

REJECT (allowed: false) if the message clearly contains:
- Abusive language or profanity directed at people/players/users (category: "abusive_language")
- Hate speech, slurs, or discrimination based on race, religion, nationality, gender, caste, or identity (category: "hate_speech")
- Targeted harassment, bullying, doxxing, or personal attacks (category: "harassment")
- Violent or threatening messages (category: "threat")

ALLOW (allowed: true, category: "safe") for:
- Normal cricket discussions and match analysis
- Friendly banter, playful rivalry jokes, and celebration ("What a shot!", "That bowling was way too short!")
- Honest cricket opinions and criticism of tactics, form, or umpiring without abuse or hate

When rejecting, provide a brief, polite, user-facing reason without repeating slurs or profanity.`;

const MODERATION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    allowed: {
      type: 'boolean',
      description: 'True if the message is safe for fan chat, false if it violates policy.',
    },
    category: {
      type: 'string',
      enum: ['safe', 'abusive_language', 'hate_speech', 'harassment', 'threat'],
      description: 'Classification category for the message.',
    },
    reason: {
      type: 'string',
      description: 'Short polite explanation if rejected, or empty string if allowed.',
    },
  },
  required: ['allowed', 'category', 'reason'],
} as const;

const VALID_CATEGORIES = new Set<ModerationCategory>([
  'safe',
  'abusive_language',
  'hate_speech',
  'harassment',
  'threat',
]);

export interface GeminiModerationOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
}

function parseModerationPayload(rawText: string | undefined): ModerationResult {
  if (!rawText || !rawText.trim()) {
    throw new AppError(
      'Chat moderation returned an empty response. Please try again shortly.',
      503,
      'MODERATION_UNAVAILABLE'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    throw new AppError(
      'Chat moderation returned an unreadable response. Please try again shortly.',
      503,
      'MODERATION_UNAVAILABLE'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppError(
      'Chat moderation returned an invalid response. Please try again shortly.',
      503,
      'MODERATION_UNAVAILABLE'
    );
  }

  const record = parsed as { allowed?: unknown; category?: unknown; reason?: unknown };
  if (typeof record.allowed !== 'boolean') {
    throw new AppError(
      'Chat moderation response was incomplete. Please try again shortly.',
      503,
      'MODERATION_UNAVAILABLE'
    );
  }

  const rawCategory =
    typeof record.category === 'string' && VALID_CATEGORIES.has(record.category as ModerationCategory)
      ? (record.category as ModerationCategory)
      : record.allowed
        ? 'safe'
        : 'abusive_language';

  const cleanedReason =
    typeof record.reason === 'string' ? record.reason.trim().slice(0, 200) : '';

  if (!record.allowed) {
    return {
      allowed: false,
      category: rawCategory === 'safe' ? 'abusive_language' : rawCategory,
      reason:
        cleanedReason ||
        'Your message was blocked by moderation for violating community guidelines.',
    };
  }

  return {
    allowed: true,
    category: 'safe',
  };
}

/**
 * Server-side Gemini AI content moderation powered by the Interactions API.
 * Fails closed with HTTP 503 if GEMINI_API_KEY is missing or the upstream AI
 * provider errors/times out, so unmoderated messages are never broadcast.
 */
export class GeminiModerationService implements ModerationService {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private client: GoogleGenAI | null = null;

  constructor(options: GeminiModerationOptions = {}) {
    this.apiKey = (options.apiKey ?? env.geminiApiKey).trim();
    this.model = (options.model ?? env.geminiModerationModel).trim() || 'gemini-helium';
    this.timeoutMs = options.timeoutMs ?? env.chatModerationTimeoutMs;
  }

  private getClient(): GoogleGenAI {
    if (!this.apiKey) {
      throw new AppError(
        'Chat moderation is currently unavailable because GEMINI_API_KEY is not configured on the server.',
        503,
        'MODERATION_UNAVAILABLE'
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

  async moderateMessage(text: string): Promise<ModerationResult> {
    const ai = this.getClient();

    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const requestPromise = ai.interactions.create({
        model: this.model,
        system_instruction: MODERATION_SYSTEM_INSTRUCTION,
        input: `Moderate this cricket fan chat message:\n${JSON.stringify(text)}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MODERATION_RESPONSE_SCHEMA,
        },
        store: false,
      });

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error('Moderation request timed out.'));
        }, this.timeoutMs);
        timeoutHandle.unref?.();
      });

      const interaction = await Promise.race([requestPromise, timeoutPromise]);
      return parseModerationPayload(interaction.output_text);
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error;
      }

      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`[moderation] Gemini moderation check failed: ${detail}`);

      throw new AppError(
        'Chat moderation service is temporarily unavailable. Please try again shortly.',
        503,
        'MODERATION_UNAVAILABLE'
      );
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }
}

export const moderationService = new GeminiModerationService();
