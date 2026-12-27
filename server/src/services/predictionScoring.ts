import { IBall } from '../models/Ball';
import { IMatch } from '../models/Match';
import { PredictionBucket } from '../models/Prediction';

export const VALID_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'] as const;

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export const EXACT_BUCKET_POINTS = 10;
export const ADJACENT_BUCKET_POINTS = 3;
export const MISS_BUCKET_POINTS = 0;

export function isValidPredictionBucket(value: unknown): value is PredictionBucket {
  return value === '0-5' || value === '6-10' || value === '11+';
}

export function classifyRunsBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export interface PredictionScoreOutcome {
  actualBucket: PredictionBucket;
  points: 0 | 3 | 10;
  isCorrect: boolean;
}

/**
 * Compares predicted bucket against actual over runs:
 * - Exact bucket: 10 points
 * - Adjacent bucket: 3 points
 * - Non-adjacent miss: 0 points
 */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number
): PredictionScoreOutcome {
  const actualBucket = classifyRunsBucket(Math.max(0, actualRuns));
  const distance = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);

  if (distance === 0) {
    return { actualBucket, points: EXACT_BUCKET_POINTS, isCorrect: true };
  }
  if (distance === 1) {
    return { actualBucket, points: ADJACENT_BUCKET_POINTS, isCorrect: false };
  }
  return { actualBucket, points: MISS_BUCKET_POINTS, isCorrect: false };
}

/**
 * Calculates total runs charged to the innings for a set of deliveries in an over.
 * Includes batter runs and all extras (wides, no-balls, runs off no-balls).
 * Wickets do NOT count as runs.
 */
export function calculateOverRuns(balls: IBall[]): number {
  return balls.reduce((total, ball) => total + (ball.runs || 0) + (ball.extras || 0), 0);
}

export interface MatchOverState {
  matchId: string;
  innings: number;
  status: IMatch['status'];
  oversLimit: number;
  currentOver: number;
  upcomingOver: number | null;
  hasCurrentOverStarted: boolean;
  ballsBowledInCurrentOver: number;
  ballsRemainingInCurrentOver: number;
  isCurrentOverLocked: boolean;
}

/**
 * Derives the exact 1-indexed over state using the match snapshot and persisted deliveries.
 *
 * Ball model stores 0-indexed `over` (`0` = Over 1, `1` = Over 2).
 * Prediction model and APIs use 1-indexed `over` (`1` = Over 1, `2` = Over 2).
 */
export function computeMatchOverState(
  match: IMatch,
  inningsBalls: IBall[]
): MatchOverState {
  const oversLimit = match.oversLimit ?? 20;
  const innings = Math.max(1, match.innings || 1);
  const currentOverZeroIndexed = Math.floor((match.legalBalls || 0) / 6);
  const currentOver = currentOverZeroIndexed + 1;
  const ballsBowledInCurrentOver = (match.legalBalls || 0) % 6;
  const ballsRemainingInCurrentOver = Math.max(0, 6 - ballsBowledInCurrentOver);

  // Any delivery (including wides/no-balls) in the current over locks predictions for that over
  const hasCurrentOverStarted = inningsBalls.some(
    (b) => b.innings === innings && b.over === currentOverZeroIndexed
  );

  let upcomingOver: number | null = null;
  if (match.status !== 'completed') {
    const candidate = hasCurrentOverStarted ? currentOver + 1 : currentOver;
    if (candidate >= 1 && candidate <= oversLimit) {
      upcomingOver = candidate;
    }
  }

  return {
    matchId: match.matchId,
    innings,
    status: match.status,
    oversLimit,
    currentOver,
    upcomingOver,
    hasCurrentOverStarted,
    ballsBowledInCurrentOver,
    ballsRemainingInCurrentOver,
    isCurrentOverLocked: hasCurrentOverStarted || match.status === 'completed',
  };
}

export function calculateAccuracyPercent(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}
