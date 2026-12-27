import { isDatabaseConnected } from '../config/database';
import { Ball, IBall } from '../models/Ball';
import { ChatMessage } from '../models/ChatMessage';
import { InningsSummary } from '../models/InningsSummary';
import { IMatch, Match } from '../models/Match';
import { Prediction } from '../models/Prediction';
import { createDatabaseUnavailableError } from '../utils/errors';

export interface SimulatorRepository {
  getMatch(matchId: string): Promise<IMatch | null>;
  createMatch(match: IMatch): Promise<IMatch>;
  getMaxSeq(matchId: string): Promise<number>;
  saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }>;
  archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }>;
  getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]>;
}

const MATCH_PROJECTION =
  'matchId teamA teamB matchType oversLimit status innings battingTeam bowlingTeam runs wickets legalBalls runRate target striker nonStriker currentBowler nextBatterIndex bowlerIndex firstInnings winner resultSummary lastSeq cycleNumber createdAt updatedAt -_id';

const BALL_PROJECTION =
  'matchId seq innings over ball batter bowler runs extras extraType isLegal wickets dismissalType commentary aiCommentary commentarySource commentaryGeneratedAt createdAt -_id';

function buildArchiveMatchId(cycleNumber: number, now: Date): string {
  const safeCycle = Math.max(1, cycleNumber);
  return `demo-history-${safeCycle}-${now.getTime()}`;
}

/**
 * MongoDB-backed persistence layer for the automatic ball simulator.
 * All writes enforce unique (matchId, seq) via the Ball collection index
 * and preserve historical demo matches by archiving before starting a new cycle.
 */
export class MongoSimulatorRepository implements SimulatorRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async getMatch(matchId: string): Promise<IMatch | null> {
    this.ensureConnected();
    return Match.findOne({ matchId }).select(MATCH_PROJECTION).lean<IMatch | null>().exec();
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    this.ensureConnected();
    const doc = await Match.create(match);
    const created = await Match.findOne({ matchId: doc.matchId })
      .select(MATCH_PROJECTION)
      .lean<IMatch | null>()
      .exec();
    return created ?? match;
  }

  async getMaxSeq(matchId: string): Promise<number> {
    this.ensureConnected();
    const latest = await Ball.findOne({ matchId })
      .select('seq -_id')
      .sort({ seq: -1 })
      .lean<{ seq: number } | null>()
      .exec();
    return latest?.seq ?? 0;
  }

  async saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }> {
    this.ensureConnected();

    await Ball.create(ball);

    const updated = await Match.findOneAndUpdate(
      { matchId: match.matchId },
      {
        $set: {
          teamA: match.teamA,
          teamB: match.teamB,
          matchType: match.matchType,
          oversLimit: match.oversLimit,
          status: match.status,
          innings: match.innings,
          battingTeam: match.battingTeam,
          bowlingTeam: match.bowlingTeam,
          runs: match.runs,
          wickets: match.wickets,
          legalBalls: match.legalBalls,
          runRate: match.runRate,
          target: match.target,
          striker: match.striker,
          nonStriker: match.nonStriker,
          currentBowler: match.currentBowler,
          nextBatterIndex: match.nextBatterIndex,
          bowlerIndex: match.bowlerIndex,
          firstInnings: match.firstInnings,
          winner: match.winner,
          resultSummary: match.resultSummary,
          lastSeq: match.lastSeq,
          cycleNumber: match.cycleNumber,
          updatedAt: match.updatedAt ?? new Date(),
        },
      },
      { new: true }
    )
      .select(MATCH_PROJECTION)
      .lean<IMatch | null>()
      .exec();

    if (!updated) {
      throw new Error(`Failed to persist match update for "${match.matchId}".`);
    }

    return { match: updated, ball };
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    this.ensureConnected();

    const now = new Date();
    const archivedMatchId = buildArchiveMatchId(existingMatch.cycleNumber ?? 1, now);

    // Preserve historical ball-by-ball, prediction, and chat records by re-tagging them to the archive match ID
    await Promise.all([
      Ball.updateMany(
        { matchId: existingMatch.matchId },
        { $set: { matchId: archivedMatchId } }
      ).exec(),
      Prediction.updateMany(
        { matchId: existingMatch.matchId },
        { $set: { matchId: archivedMatchId } }
      ).exec(),
      ChatMessage.updateMany(
        { matchId: existingMatch.matchId },
        { $set: { matchId: archivedMatchId } }
      ).exec(),
      InningsSummary.updateMany(
        { matchId: existingMatch.matchId },
        { $set: { matchId: archivedMatchId } }
      ).exec(),
    ]);

    // Archive the completed match document under the historical ID
    const archivedSnapshot: IMatch = {
      ...existingMatch,
      matchId: archivedMatchId,
      status: 'completed',
      updatedAt: now,
    };
    await Match.create(archivedSnapshot);

    // Remove the old active 'demo' pointer document and insert the fresh cycle
    await Match.deleteOne({ matchId: existingMatch.matchId }).exec();
    const created = await this.createMatch(nextMatch);

    return {
      archivedMatchId,
      newMatch: created,
    };
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    this.ensureConnected();
    return Ball.find({ matchId, seq: { $gt: sinceSeq } })
      .select(BALL_PROJECTION)
      .sort({ seq: 1 })
      .lean<IBall[]>()
      .exec();
  }
}

export const mongoSimulatorRepository = new MongoSimulatorRepository();
