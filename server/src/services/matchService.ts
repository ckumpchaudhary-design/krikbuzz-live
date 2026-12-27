import { IBall } from '../models/Ball';
import { IMatch, MatchStatus } from '../models/Match';
import { createNotFoundError } from '../utils/errors';
import { formatLegalBallsToOvers, sanitizeMatchId } from '../utils/runRate';
import { matchRepository, MatchRepository } from './matchRepository';

export interface MatchSummaryResponse extends IMatch {
  overs: string;
}

export interface MatchBallsResponse {
  matchId: string;
  since: number;
  count: number;
  lastSeq: number;
  balls: IBall[];
}

export class MatchService {
  constructor(private readonly repository: MatchRepository) {}

  private formatMatch(match: IMatch): MatchSummaryResponse {
    return {
      ...match,
      lastSeq: match.lastSeq ?? 0,
      overs: formatLegalBallsToOvers(match.legalBalls),
    };
  }

  async listMatches(status?: MatchStatus): Promise<MatchSummaryResponse[]> {
    const matches = await this.repository.findAll(status);
    return matches.map((match) => this.formatMatch(match));
  }

  async getMatchById(rawMatchId: string): Promise<MatchSummaryResponse> {
    const matchId = sanitizeMatchId(rawMatchId);
    const match = await this.repository.findByMatchId(matchId);

    if (!match) {
      throw createNotFoundError(`Match "${matchId}"`);
    }

    return this.formatMatch(match);
  }

  async getMatchBalls(rawMatchId: string, sinceSeq = 0): Promise<MatchBallsResponse> {
    const matchId = sanitizeMatchId(rawMatchId);
    const match = await this.repository.findByMatchId(matchId);

    if (!match) {
      throw createNotFoundError(`Match "${matchId}"`);
    }

    const balls = await this.repository.findBallsSince(matchId, sinceSeq);
    const lastSeq = balls.length > 0 ? balls[balls.length - 1].seq : sinceSeq;

    return {
      matchId,
      since: sinceSeq,
      count: balls.length,
      lastSeq,
      balls,
    };
  }
}

export const matchService = new MatchService(matchRepository);
