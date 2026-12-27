import { EventEmitter } from 'node:events';
import { env } from '../config/env';
import { IBall } from '../models/Ball';
import { IInningsSummary } from '../models/InningsSummary';
import { IMatch } from '../models/Match';
import { AppError, createNotFoundError } from '../utils/errors';
import { sanitizeMatchId } from '../utils/runRate';
import { AiRepository, aiRepository as defaultAiRepository } from './aiRepository';
import {
  geminiClient as defaultGeminiClient,
  GeminiClientError,
  GeminiTextGenerator,
} from './geminiClient';
import {
  ASK_MATCH_SYSTEM_INSTRUCTION,
  BALL_COMMENTARY_SYSTEM_INSTRUCTION,
  buildFallbackBallCommentary,
  buildFallbackInningsSummary,
  buildInningsSummaryFacts,
  buildVerifiedMatchFacts,
  INNINGS_SUMMARY_SCHEMA,
  INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
  NO_DATA_ANSWER,
} from './matchFacts';
import { matchRepository as defaultMatchRepository, MatchRepository } from './matchRepository';

export const ASK_MAX_QUESTION_LENGTH = 400;

export interface CommentaryEventPayload {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  commentary: string;
  source: 'ai' | 'fallback';
  generatedAt: string;
}

export interface InningsSummaryEventPayload {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: 'ai' | 'fallback';
  createdAt: string;
}

export interface AskMatchResponse {
  matchId: string;
  answer: string;
  model: string;
  generatedAt: string;
}

export interface AiCommentaryServiceOptions {
  aiRepository?: AiRepository;
  matchRepository?: MatchRepository;
  geminiClient?: GeminiTextGenerator;
  commentaryModel?: string;
  askModel?: string;
  summaryModel?: string;
  timeoutMs?: number;
}

function sanitizeSingleLine(raw: string, maxLength: number): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
  return cleaned.slice(0, maxLength);
}

function parseSummaryJson(rawText: string): { summary: string; highlights: string[] } | null {
  try {
    const parsed = JSON.parse(rawText.trim()) as {
      summary?: unknown;
      highlights?: unknown;
    };
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) return null;
    if (!Array.isArray(parsed.highlights)) return null;

    const cleanHighlights = parsed.highlights
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => sanitizeSingleLine(item, 220))
      .slice(0, 3);

    if (cleanHighlights.length < 3) return null;

    return {
      summary: sanitizeSingleLine(parsed.summary, 500),
      highlights: cleanHighlights,
    };
  } catch {
    return null;
  }
}

function toSummaryEventPayload(summary: IInningsSummary): InningsSummaryEventPayload {
  return {
    matchId: summary.matchId,
    innings: summary.innings,
    battingTeam: summary.battingTeam,
    bowlingTeam: summary.bowlingTeam,
    runs: summary.runs,
    wickets: summary.wickets,
    overs: summary.overs,
    summary: summary.summary,
    highlights: summary.highlights,
    source: summary.source,
    createdAt:
      summary.createdAt instanceof Date
        ? summary.createdAt.toISOString()
        : String(summary.createdAt),
  };
}

/**
 * Coordinates Gemini-powered ball-by-ball commentary, innings summaries, and
 * grounded Ask the Match Q&A.
 *
 * Design guarantees:
 * - Never blocks or fails live scoreboard updates when Gemini errors/times out.
 * - Prevents duplicate generation per (matchId, seq) and (matchId, innings) both
 *   in-flight and via atomic conditional MongoDB persistence.
 * - Passes ONLY verified MongoDB-derived cricket facts to Gemini.
 */
export class AiCommentaryService extends EventEmitter {
  private readonly aiRepository: AiRepository;
  private readonly matchRepository: MatchRepository;
  private readonly gemini: GeminiTextGenerator;
  private readonly commentaryModel: string;
  private readonly askModel: string;
  private readonly summaryModel: string;
  private readonly timeoutMs: number;

  private readonly inFlightBalls = new Set<string>();
  private readonly inFlightSummaries = new Set<string>();

  constructor(options: AiCommentaryServiceOptions = {}) {
    super();
    this.aiRepository = options.aiRepository ?? defaultAiRepository;
    this.matchRepository = options.matchRepository ?? defaultMatchRepository;
    this.gemini = options.geminiClient ?? defaultGeminiClient;
    this.commentaryModel = (options.commentaryModel ?? env.geminiCommentaryModel).trim();
    this.askModel = (options.askModel ?? env.geminiAskModel).trim();
    this.summaryModel = (options.summaryModel ?? env.geminiSummaryModel).trim();
    this.timeoutMs = options.timeoutMs ?? env.geminiTimeoutMs;
  }

  /**
   * Generates, stores, and broadcasts one short commentary line for a single delivery.
   * Never throws — falls back to a neutral factual line if Gemini is unavailable.
   */
  async generateAndBroadcastBallCommentary(ball: IBall): Promise<CommentaryEventPayload | null> {
    const matchId = sanitizeMatchId(ball.matchId);
    const dedupKey = `${matchId}:${ball.seq}`;

    if (this.inFlightBalls.has(dedupKey)) {
      return null;
    }

    this.inFlightBalls.add(dedupKey);
    try {
      // Check persisted state to avoid duplicate Gemini calls across retries/restarts
      const existing = await this.aiRepository.getBall(matchId, ball.seq);
      if (
        existing &&
        (existing.commentarySource === 'ai' || existing.commentarySource === 'fallback') &&
        existing.aiCommentary
      ) {
        return null;
      }

      const ballFacts = {
        matchId,
        seq: ball.seq,
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball,
        batter: ball.batter,
        bowler: ball.bowler,
        runs: ball.runs,
        extras: ball.extras,
        extraType: ball.extraType ?? 'none',
        isLegal: ball.isLegal ?? (ball.extraType !== 'wide' && ball.extraType !== 'no-ball'),
        wickets: ball.wickets,
        ...(ball.dismissalType ? { dismissalType: ball.dismissalType } : {}),
      };

      let commentaryText: string;
      let source: 'ai' | 'fallback';

      try {
        const result = await this.gemini.generate({
          model: this.commentaryModel,
          systemInstruction: BALL_COMMENTARY_SYSTEM_INSTRUCTION,
          input: `DELIVERY_DATA:\n${JSON.stringify(ballFacts)}`,
          timeoutMs: this.timeoutMs,
        });
        const cleaned = sanitizeSingleLine(result.text, 300);
        if (!cleaned) {
          throw new Error('Empty sanitized commentary text.');
        }
        commentaryText = cleaned;
        source = 'ai';
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[ai-commentary] Falling back for ${dedupKey}: ${message}`);
        commentaryText = buildFallbackBallCommentary(ball);
        source = 'fallback';
      }

      const generatedAt = new Date();
      const saved = await this.aiRepository.saveBallCommentaryOnce(
        matchId,
        ball.seq,
        commentaryText,
        source,
        generatedAt
      );

      if (!saved) {
        return null;
      }

      const payload: CommentaryEventPayload = {
        matchId,
        seq: ball.seq,
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball,
        commentary: commentaryText,
        source,
        generatedAt: generatedAt.toISOString(),
      };
      this.emit('commentary', payload);
      return payload;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ai-commentary] Unable to persist commentary for ${dedupKey}: ${message}`);
      return null;
    } finally {
      this.inFlightBalls.delete(dedupKey);
    }
  }

  /**
   * Generates, stores, and broadcasts a concise summary with 3 highlights when an innings ends.
   * Never throws and prevents duplicate summary generation per (matchId, innings).
   */
  async generateAndBroadcastInningsSummary(
    match: IMatch,
    completedInnings: number
  ): Promise<InningsSummaryEventPayload | null> {
    const matchId = sanitizeMatchId(match.matchId);
    const dedupKey = `${matchId}:inn:${completedInnings}`;

    if (this.inFlightSummaries.has(dedupKey)) {
      return null;
    }

    this.inFlightSummaries.add(dedupKey);
    try {
      const existing = await this.aiRepository.getInningsSummary(matchId, completedInnings);
      if (existing) {
        return null;
      }

      const balls = await this.aiRepository.getBallsForInnings(matchId, completedInnings);
      const facts = buildInningsSummaryFacts(match, completedInnings, balls);

      let summary: string;
      let highlights: string[];
      let source: 'ai' | 'fallback';

      try {
        const result = await this.gemini.generate({
          model: this.summaryModel,
          systemInstruction: INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
          input: `VERIFIED_INNINGS_DATA:\n${JSON.stringify(facts)}`,
          responseSchema: INNINGS_SUMMARY_SCHEMA as unknown as Record<string, unknown>,
          timeoutMs: this.timeoutMs,
        });
        const parsed = parseSummaryJson(result.text);
        if (!parsed) {
          throw new Error('Gemini returned malformed innings summary JSON.');
        }
        summary = parsed.summary;
        highlights = parsed.highlights;
        source = 'ai';
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[ai-summary] Falling back for ${dedupKey}: ${message}`);
        const fallback = buildFallbackInningsSummary(facts);
        summary = fallback.summary;
        highlights = fallback.highlights;
        source = 'fallback';
      }

      const saved = await this.aiRepository.saveInningsSummaryOnce({
        matchId,
        innings: completedInnings,
        battingTeam: facts.battingTeam,
        bowlingTeam: facts.bowlingTeam,
        runs: facts.runs,
        wickets: facts.wickets,
        overs: facts.overs,
        summary,
        highlights,
        source,
      });

      if (!saved) {
        return null;
      }

      const payload = toSummaryEventPayload(saved);
      this.emit('inningsSummary', payload);
      return payload;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ai-summary] Unable to generate/persist summary for ${dedupKey}: ${message}`);
      return null;
    } finally {
      this.inFlightSummaries.delete(dedupKey);
    }
  }

  /**
   * Answers a match question strictly from MongoDB-backed verified match facts.
   * Propagates Gemini outages/rate limits as explicit HTTP errors (never fabricates answers).
   */
  async askMatchQuestion(rawMatchId: string, rawQuestion: string): Promise<AskMatchResponse> {
    const matchId = sanitizeMatchId(rawMatchId);
    const question = sanitizeSingleLine(rawQuestion, ASK_MAX_QUESTION_LENGTH);

    if (!question) {
      throw new AppError('Question cannot be empty.', 400, 'VALIDATION_ERROR');
    }

    const match = await this.matchRepository.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError('Match');
    }

    const balls = await this.aiRepository.getAllBallsForMatch(matchId);
    const verifiedFacts = buildVerifiedMatchFacts(match, balls);

    try {
      const result = await this.gemini.generate({
        model: this.askModel,
        systemInstruction: ASK_MATCH_SYSTEM_INSTRUCTION,
        input: `VERIFIED_MATCH_DATA:\n${JSON.stringify(verifiedFacts)}\n\nUSER_QUESTION:\n${JSON.stringify(question)}`,
        timeoutMs: this.timeoutMs,
      });

      const answer = result.text.trim() || NO_DATA_ANSWER;
      return {
        matchId,
        answer,
        model: result.model,
        generatedAt: new Date().toISOString(),
      };
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error;
      }

      if (error instanceof GeminiClientError) {
        if (error.kind === 'rate_limited') {
          throw new AppError(
            'AI assistant is temporarily rate limited. Please try again in a few seconds.',
            429,
            'AI_RATE_LIMITED'
          );
        }
        if (error.kind === 'timeout') {
          throw new AppError(
            'AI assistant timed out waiting for a response. Please try again.',
            504,
            'AI_TIMEOUT'
          );
        }
        if (error.kind === 'missing_key') {
          throw new AppError(
            'Ask the Match AI is unavailable because GEMINI_API_KEY is not configured on the server.',
            503,
            'AI_UNAVAILABLE'
          );
        }
        if (error.kind === 'invalid_key') {
          throw new AppError(
            'Ask the Match AI is unavailable because the server Gemini API key was rejected.',
            503,
            'AI_UNAVAILABLE'
          );
        }
      }

      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`[ai-ask] Gemini request failed for ${matchId}: ${detail}`);
      throw new AppError(
        'Ask the Match AI is temporarily unavailable. Please try again shortly.',
        503,
        'AI_UNAVAILABLE'
      );
    }
  }

  async getInningsSummaries(rawMatchId: string): Promise<InningsSummaryEventPayload[]> {
    const matchId = sanitizeMatchId(rawMatchId);
    const match = await this.matchRepository.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError('Match');
    }
    const summaries = await this.aiRepository.getInningsSummariesByMatch(matchId);
    return summaries.map(toSummaryEventPayload);
  }
}

export const aiCommentaryService = new AiCommentaryService();
