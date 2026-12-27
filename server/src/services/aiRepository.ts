import { isDatabaseConnected } from '../config/database';
import { Ball, CommentarySource, IBall } from '../models/Ball';
import {
  IInningsSummary,
  InningsSummary,
  InningsSummarySource,
} from '../models/InningsSummary';
import { createDatabaseUnavailableError } from '../utils/errors';

export interface SaveInningsSummaryInput {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: InningsSummarySource;
  createdAt?: Date;
}

export interface AiRepository {
  getBall(matchId: string, seq: number): Promise<IBall | null>;
  saveBallCommentaryOnce(
    matchId: string,
    seq: number,
    aiCommentary: string,
    source: Exclude<CommentarySource, 'pending'>,
    generatedAt: Date
  ): Promise<IBall | null>;
  getAllBallsForMatch(matchId: string): Promise<IBall[]>;
  getBallsForInnings(matchId: string, innings: number): Promise<IBall[]>;
  getInningsSummary(matchId: string, innings: number): Promise<IInningsSummary | null>;
  getInningsSummariesByMatch(matchId: string): Promise<IInningsSummary[]>;
  saveInningsSummaryOnce(input: SaveInningsSummaryInput): Promise<IInningsSummary | null>;
}

const BALL_PROJECTION =
  'matchId seq innings over ball batter bowler runs extras extraType isLegal wickets dismissalType commentary aiCommentary commentarySource commentaryGeneratedAt createdAt -_id';

const SUMMARY_PROJECTION =
  'matchId innings battingTeam bowlingTeam runs wickets overs summary highlights source createdAt -_id';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    Number((error as { code?: unknown }).code) === 11000
  );
}

export class MongoAiRepository implements AiRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async getBall(matchId: string, seq: number): Promise<IBall | null> {
    this.ensureConnected();
    return Ball.findOne({ matchId, seq })
      .select(BALL_PROJECTION)
      .lean<IBall | null>()
      .exec();
  }

  async saveBallCommentaryOnce(
    matchId: string,
    seq: number,
    aiCommentary: string,
    source: Exclude<CommentarySource, 'pending'>,
    generatedAt: Date
  ): Promise<IBall | null> {
    this.ensureConnected();
    return Ball.findOneAndUpdate(
      {
        matchId,
        seq,
        commentarySource: { $nin: ['ai', 'fallback'] },
      },
      {
        $set: {
          aiCommentary,
          commentarySource: source,
          commentaryGeneratedAt: generatedAt,
        },
      },
      { new: true }
    )
      .select(BALL_PROJECTION)
      .lean<IBall | null>()
      .exec();
  }

  async getAllBallsForMatch(matchId: string): Promise<IBall[]> {
    this.ensureConnected();
    return Ball.find({ matchId })
      .select(BALL_PROJECTION)
      .sort({ seq: 1 })
      .lean<IBall[]>()
      .exec();
  }

  async getBallsForInnings(matchId: string, innings: number): Promise<IBall[]> {
    this.ensureConnected();
    return Ball.find({ matchId, innings })
      .select(BALL_PROJECTION)
      .sort({ seq: 1 })
      .lean<IBall[]>()
      .exec();
  }

  async getInningsSummary(matchId: string, innings: number): Promise<IInningsSummary | null> {
    this.ensureConnected();
    return InningsSummary.findOne({ matchId, innings })
      .select(SUMMARY_PROJECTION)
      .lean<IInningsSummary | null>()
      .exec();
  }

  async getInningsSummariesByMatch(matchId: string): Promise<IInningsSummary[]> {
    this.ensureConnected();
    return InningsSummary.find({ matchId })
      .select(SUMMARY_PROJECTION)
      .sort({ innings: 1 })
      .lean<IInningsSummary[]>()
      .exec();
  }

  async saveInningsSummaryOnce(input: SaveInningsSummaryInput): Promise<IInningsSummary | null> {
    this.ensureConnected();
    try {
      const created = await InningsSummary.create({
        matchId: input.matchId,
        innings: input.innings,
        battingTeam: input.battingTeam,
        bowlingTeam: input.bowlingTeam,
        runs: input.runs,
        wickets: input.wickets,
        overs: input.overs,
        summary: input.summary,
        highlights: input.highlights,
        source: input.source,
        createdAt: input.createdAt ?? new Date(),
      });
      return {
        matchId: created.matchId,
        innings: created.innings,
        battingTeam: created.battingTeam,
        bowlingTeam: created.bowlingTeam,
        runs: created.runs,
        wickets: created.wickets,
        overs: created.overs,
        summary: created.summary,
        highlights: created.highlights,
        source: created.source,
        createdAt: created.createdAt,
      };
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        return null;
      }
      throw error;
    }
  }
}

export const aiRepository = new MongoAiRepository();
