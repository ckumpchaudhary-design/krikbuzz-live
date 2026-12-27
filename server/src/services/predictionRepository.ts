import { isDatabaseConnected } from '../config/database';
import { IPrediction, Prediction, PredictionBucket } from '../models/Prediction';
import { User } from '../models/User';
import { AppError, createDatabaseUnavailableError } from '../utils/errors';

export interface CreatePredictionInput {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}

export interface LeaderboardAggregateRow {
  userId: string;
  name: string;
  avatar?: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
}

export interface PredictionRepository {
  create(input: CreatePredictionInput): Promise<IPrediction>;
  findByUserAndMatch(userId: string, matchId: string): Promise<IPrediction[]>;
  findByMatchAndOver(matchId: string, innings: number, over: number): Promise<IPrediction[]>;
  lockOpenPredictions(matchId: string, innings: number, over: number): Promise<number>;
  /**
   * Atomically transitions a prediction to `scored` ONLY if it has not been scored yet.
   * Returns the updated prediction if this call performed the transition, or null if already scored.
   */
  markScoredOnce(
    predictionId: string,
    points: number,
    actualRuns: number,
    scoredAt: Date
  ): Promise<IPrediction | null>;
  incrementUserTotalPoints(userId: string, deltaPoints: number): Promise<void>;
  getLeaderboardForMatch(matchId: string): Promise<LeaderboardAggregateRow[]>;
  archiveMatchPredictions(fromMatchId: string, toMatchId: string): Promise<void>;
}

function toPredictionDto(doc: {
  _id: unknown;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number;
  status: IPrediction['status'];
  actualRuns?: number;
  createdAt: Date;
  scoredAt?: Date;
}): IPrediction {
  return {
    id: String(doc._id),
    userId: doc.userId,
    matchId: doc.matchId,
    innings: doc.innings,
    over: doc.over,
    bucket: doc.bucket,
    points: doc.points,
    status: doc.status,
    ...(doc.actualRuns !== undefined ? { actualRuns: doc.actualRuns } : {}),
    createdAt: doc.createdAt,
    ...(doc.scoredAt ? { scoredAt: doc.scoredAt } : {}),
  };
}

export class MongoPredictionRepository implements PredictionRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async create(input: CreatePredictionInput): Promise<IPrediction> {
    this.ensureConnected();
    try {
      const created = await Prediction.create({
        userId: input.userId,
        matchId: input.matchId,
        innings: input.innings,
        over: input.over,
        bucket: input.bucket,
        points: 0,
        status: 'open',
      });
      return toPredictionDto(created);
    } catch (error: unknown) {
      const mongoError = error as { code?: number };
      if (mongoError?.code === 11000) {
        throw new AppError(
          'You have already submitted a prediction for this over.',
          409,
          'DUPLICATE_PREDICTION'
        );
      }
      throw error;
    }
  }

  async findByUserAndMatch(userId: string, matchId: string): Promise<IPrediction[]> {
    this.ensureConnected();
    const docs = await Prediction.find({ userId, matchId })
      .sort({ innings: -1, over: -1 })
      .lean()
      .exec();
    return docs.map(toPredictionDto);
  }

  async findByMatchAndOver(
    matchId: string,
    innings: number,
    over: number
  ): Promise<IPrediction[]> {
    this.ensureConnected();
    const docs = await Prediction.find({ matchId, innings, over }).lean().exec();
    return docs.map(toPredictionDto);
  }

  async lockOpenPredictions(matchId: string, innings: number, over: number): Promise<number> {
    this.ensureConnected();
    const result = await Prediction.updateMany(
      { matchId, innings, over, status: 'open' },
      { $set: { status: 'locked' } }
    ).exec();
    return result.modifiedCount ?? 0;
  }

  async markScoredOnce(
    predictionId: string,
    points: number,
    actualRuns: number,
    scoredAt: Date
  ): Promise<IPrediction | null> {
    this.ensureConnected();
    const updated = await Prediction.findOneAndUpdate(
      { _id: predictionId, status: { $ne: 'scored' } },
      { $set: { status: 'scored', points, actualRuns, scoredAt } },
      { new: true }
    )
      .lean()
      .exec();
    return updated ? toPredictionDto(updated) : null;
  }

  async incrementUserTotalPoints(userId: string, deltaPoints: number): Promise<void> {
    this.ensureConnected();
    if (deltaPoints === 0) return;
    await User.updateOne({ _id: userId }, { $inc: { totalPoints: deltaPoints } }).exec();
  }

  async getLeaderboardForMatch(matchId: string): Promise<LeaderboardAggregateRow[]> {
    this.ensureConnected();

    const grouped = await Prediction.aggregate<{
      _id: string;
      totalPoints: number;
      correctPredictions: number;
      totalPredictions: number;
    }>([
      { $match: { matchId } },
      {
        $group: {
          _id: '$userId',
          totalPoints: { $sum: { $cond: [{ $eq: ['$status', 'scored'] }, '$points', 0] } },
          correctPredictions: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$status', 'scored'] }, { $eq: ['$points', 10] }] },
                1,
                0,
              ],
            },
          },
          totalPredictions: { $sum: 1 },
        },
      },
    ]).exec();

    if (grouped.length === 0) {
      return [];
    }

    const userIds = grouped.map((row) => row._id);
    const usersWithId = await User.find({ _id: { $in: userIds } })
      .select('_id name avatar')
      .lean<Array<{ _id: unknown; name: string; avatar?: string }>>()
      .exec();

    const userMap = new Map<string, { name: string; avatar?: string }>();
    for (const u of usersWithId) {
      userMap.set(String(u._id), { name: u.name, avatar: u.avatar });
    }

    return grouped.map((row) => {
      const profile = userMap.get(row._id);
      return {
        userId: row._id,
        name: profile?.name ?? 'Fan',
        ...(profile?.avatar ? { avatar: profile.avatar } : {}),
        totalPoints: row.totalPoints,
        correctPredictions: row.correctPredictions,
        totalPredictions: row.totalPredictions,
      };
    });
  }

  async archiveMatchPredictions(fromMatchId: string, toMatchId: string): Promise<void> {
    this.ensureConnected();
    await Prediction.updateMany(
      { matchId: fromMatchId },
      { $set: { matchId: toMatchId } }
    ).exec();
  }
}

export const predictionRepository = new MongoPredictionRepository();
