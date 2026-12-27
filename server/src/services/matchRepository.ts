import { isDatabaseConnected } from '../config/database';
import { Ball, IBall } from '../models/Ball';
import { IMatch, Match, MatchStatus } from '../models/Match';
import { createDatabaseUnavailableError } from '../utils/errors';

export interface MatchRepository {
  findAll(status?: MatchStatus): Promise<IMatch[]>;
  findByMatchId(matchId: string): Promise<IMatch | null>;
  findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]>;
}

const MATCH_PROJECTION =
  'matchId teamA teamB matchType oversLimit status innings battingTeam bowlingTeam runs wickets legalBalls runRate target striker nonStriker currentBowler firstInnings winner resultSummary lastSeq cycleNumber createdAt updatedAt -_id';

const BALL_PROJECTION =
  'matchId seq innings over ball batter bowler runs extras extraType isLegal wickets dismissalType commentary aiCommentary commentarySource commentaryGeneratedAt createdAt -_id';

/**
 * MongoDB-backed repository using Mongoose lean queries and explicit field projection.
 * Never returns internal MongoDB fields (_id, __v) or sensitive attributes.
 */
export class MongoMatchRepository implements MatchRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async findAll(status?: MatchStatus): Promise<IMatch[]> {
    this.ensureConnected();

    const filter: Partial<Pick<IMatch, 'status'>> = {};
    if (status) {
      filter.status = status;
    }

    return Match.find(filter)
      .select(MATCH_PROJECTION)
      .sort({ createdAt: -1 })
      .lean<IMatch[]>()
      .exec();
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    this.ensureConnected();

    return Match.findOne({ matchId })
      .select(MATCH_PROJECTION)
      .lean<IMatch | null>()
      .exec();
  }

  async findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    this.ensureConnected();

    return Ball.find({
      matchId,
      seq: { $gt: sinceSeq },
    })
      .select(BALL_PROJECTION)
      .sort({ seq: 1 })
      .lean<IBall[]>()
      .exec();
  }
}

export const matchRepository = new MongoMatchRepository();
