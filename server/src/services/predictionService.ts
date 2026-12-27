import { IPrediction, PredictionBucket } from '../models/Prediction';
import { SafeUserDto } from '../models/User';
import { AppError, createNotFoundError } from '../utils/errors';
import { sanitizeMatchId } from '../utils/runRate';
import { matchRepository, MatchRepository } from './matchRepository';
import { predictionRepository, PredictionRepository } from './predictionRepository';
import {
  calculateAccuracyPercent,
  calculateOverRuns,
  classifyRunsBucket,
  computeMatchOverState,
  isValidPredictionBucket,
  MatchOverState,
  scorePredictionBucket,
} from './predictionScoring';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  avatar?: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
  accuracyPercent: number;
}

export interface MatchLeaderboardResponse {
  matchId: string;
  updatedAt: string;
  count: number;
  leaderboard: LeaderboardEntry[];
}

export interface UserPredictionStats {
  totalPoints: number;
  totalPredictions: number;
  correctPredictions: number;
  accuracyPercent: number;
  rank: number | null;
}

export interface ScoredOverSummary {
  matchId: string;
  innings: number;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  scoredCount: number;
  leaderboard: LeaderboardEntry[];
}

export interface SubmitPredictionInput {
  user: SafeUserDto;
  rawMatchId: string;
  innings: number;
  over: number;
  bucket: string;
}

export class PredictionService {
  constructor(
    private readonly predRepo: PredictionRepository = predictionRepository,
    private readonly matchRepo: MatchRepository = matchRepository
  ) {}

  async getMatchOverState(rawMatchId: string): Promise<MatchOverState> {
    const matchId = sanitizeMatchId(rawMatchId);
    const match = await this.matchRepo.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError(`Match "${matchId}"`);
    }

    const balls = await this.matchRepo.findBallsSince(matchId, 0);
    return computeMatchOverState(match, balls);
  }

  /**
   * Submits a new fan prediction strictly validated against match state, innings,
   * over lock rules, and unique (userId, matchId, innings, over) constraint.
   * Server always sets initial points=0 and status='open'.
   */
  async submitPrediction(input: SubmitPredictionInput): Promise<IPrediction> {
    if (input.user.role !== 'fan') {
      throw new AppError(
        'Only fan accounts may submit match predictions.',
        403,
        'FAN_ROLE_REQUIRED'
      );
    }

    if (!isValidPredictionBucket(input.bucket)) {
      throw new AppError(
        'Prediction bucket must be one of: 0-5, 6-10, 11+.',
        400,
        'INVALID_BUCKET'
      );
    }

    if (!Number.isInteger(input.innings) || input.innings < 1 || input.innings > 4) {
      throw new AppError('Innings must be an integer between 1 and 4.', 400, 'INVALID_INNINGS');
    }

    const matchId = sanitizeMatchId(input.rawMatchId);
    const match = await this.matchRepo.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError(`Match "${matchId}"`);
    }

    if (match.status === 'completed') {
      throw new AppError(
        'Predictions are closed because this match is completed.',
        409,
        'MATCH_COMPLETED'
      );
    }

    const oversLimit = match.oversLimit ?? 20;
    if (!Number.isInteger(input.over) || input.over < 1 || input.over > oversLimit) {
      throw new AppError(
        `Over must be an integer between 1 and ${oversLimit}.`,
        400,
        'INVALID_OVER'
      );
    }

    const currentInnings = Math.max(1, match.innings || 1);
    if (input.innings < currentInnings) {
      throw new AppError(
        'Cannot submit a prediction for a completed innings.',
        409,
        'INNINGS_COMPLETED'
      );
    }
    if (input.innings > currentInnings) {
      throw new AppError(
        `Predictions are only open for the current innings (Innings ${currentInnings}).`,
        400,
        'INNINGS_NOT_ACTIVE'
      );
    }

    // Completed over check using authoritative legalBalls count
    if (match.legalBalls >= input.over * 6) {
      throw new AppError(
        `Over ${input.over} has already been completed.`,
        409,
        'OVER_COMPLETED'
      );
    }

    // Started over check using actual persisted deliveries (Ball.over is 0-indexed)
    const balls = await this.matchRepo.findBallsSince(matchId, 0);
    const targetOverZeroIndexed = input.over - 1;
    const hasStarted = balls.some(
      (b) => b.innings === input.innings && b.over === targetOverZeroIndexed
    );

    if (hasStarted) {
      await this.predRepo.lockOpenPredictions(matchId, input.innings, input.over);
      throw new AppError(
        `Predictions for Over ${input.over} are locked because the over has already started.`,
        409,
        'OVER_STARTED'
      );
    }

    return this.predRepo.create({
      userId: input.user.id,
      matchId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
    });
  }

  /**
   * Automatically locks all open predictions for an over as soon as its first ball begins.
   */
  async lockOverPredictions(matchId: string, innings: number, over: number): Promise<number> {
    if (over < 1) return 0;
    return this.predRepo.lockOpenPredictions(sanitizeMatchId(matchId), innings, over);
  }

  /**
   * Scores every prediction for a completed over EXACTLY ONCE using atomic
   * conditional updates so duplicate events or retries never double-award points.
   */
  async scoreCompletedOver(
    rawMatchId: string,
    innings: number,
    overOneIndexed: number
  ): Promise<ScoredOverSummary> {
    const matchId = sanitizeMatchId(rawMatchId);
    const zeroIndexedOver = overOneIndexed - 1;

    const allBalls = await this.matchRepo.findBallsSince(matchId, 0);
    const overBalls = allBalls.filter(
      (b) => b.innings === innings && b.over === zeroIndexedOver
    );

    const actualRuns = calculateOverRuns(overBalls);
    const actualBucket = classifyRunsBucket(actualRuns);
    const predictions = await this.predRepo.findByMatchAndOver(matchId, innings, overOneIndexed);
    const scoredAt = new Date();
    let scoredCount = 0;

    for (const prediction of predictions) {
      if (prediction.status === 'scored') {
        continue;
      }
      const outcome = scorePredictionBucket(prediction.bucket, actualRuns);
      const transitioned = await this.predRepo.markScoredOnce(
        prediction.id,
        outcome.points,
        actualRuns,
        scoredAt
      );
      if (transitioned) {
        scoredCount += 1;
        await this.predRepo.incrementUserTotalPoints(prediction.userId, outcome.points);
      }
    }

    const leaderboardResponse = await this.getLeaderboard(matchId);

    return {
      matchId,
      innings,
      over: overOneIndexed,
      actualRuns,
      actualBucket,
      scoredCount,
      leaderboard: leaderboardResponse.leaderboard,
    };
  }

  /**
   * Returns match leaderboard sorted deterministically:
   *   1. totalPoints DESC
   *   2. correctPredictions DESC
   *   3. totalPredictions ASC
   *   4. name ASC
   *   5. userId ASC
   */
  async getLeaderboard(rawMatchId: string): Promise<MatchLeaderboardResponse> {
    const matchId = sanitizeMatchId(rawMatchId);
    const rows = await this.predRepo.getLeaderboardForMatch(matchId);

    rows.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.correctPredictions !== a.correctPredictions) {
        return b.correctPredictions - a.correctPredictions;
      }
      if (a.totalPredictions !== b.totalPredictions) {
        return a.totalPredictions - b.totalPredictions;
      }
      const nameCmp = a.name.localeCompare(b.name);
      if (nameCmp !== 0) return nameCmp;
      return a.userId.localeCompare(b.userId);
    });

    const leaderboard: LeaderboardEntry[] = rows.map((row, idx) => ({
      rank: idx + 1,
      userId: row.userId,
      name: row.name,
      ...(row.avatar ? { avatar: row.avatar } : {}),
      totalPoints: row.totalPoints,
      correctPredictions: row.correctPredictions,
      totalPredictions: row.totalPredictions,
      accuracyPercent: calculateAccuracyPercent(row.correctPredictions, row.totalPredictions),
    }));

    return {
      matchId,
      updatedAt: new Date().toISOString(),
      count: leaderboard.length,
      leaderboard,
    };
  }

  async getUserMatchPredictions(
    rawMatchId: string,
    user: SafeUserDto
  ): Promise<{
    matchId: string;
    predictions: IPrediction[];
    stats: UserPredictionStats;
    overState: MatchOverState;
  }> {
    const matchId = sanitizeMatchId(rawMatchId);
    const [predictions, leaderboardRes, overState] = await Promise.all([
      this.predRepo.findByUserAndMatch(user.id, matchId),
      this.getLeaderboard(matchId),
      this.getMatchOverState(matchId),
    ]);

    const matchEntry = leaderboardRes.leaderboard.find((entry) => entry.userId === user.id);
    const correctCount = predictions.filter((p) => p.status === 'scored' && p.points === 10).length;

    return {
      matchId,
      predictions,
      overState,
      stats: {
        totalPoints: matchEntry?.totalPoints ?? user.totalPoints ?? 0,
        totalPredictions: predictions.length,
        correctPredictions: correctCount,
        accuracyPercent: calculateAccuracyPercent(correctCount, predictions.length),
        rank: matchEntry?.rank ?? null,
      },
    };
  }

  async archiveMatchPredictions(fromMatchId: string, toMatchId: string): Promise<void> {
    await this.predRepo.archiveMatchPredictions(
      sanitizeMatchId(fromMatchId),
      sanitizeMatchId(toMatchId)
    );
  }
}

export const predictionService = new PredictionService(predictionRepository, matchRepository);
