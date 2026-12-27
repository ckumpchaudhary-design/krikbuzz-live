import { isDatabaseConnected } from '../config/database';
import { Ball, CommentarySource } from '../models/Ball';
import { ChatMessage } from '../models/ChatMessage';
import { InningsSummary } from '../models/InningsSummary';
import { Match } from '../models/Match';
import { Prediction } from '../models/Prediction';
import { User } from '../models/User';
import { AppError } from '../utils/errors';
import { formatLegalBallsToOvers, sanitizeMatchId } from '../utils/runRate';
import { DEMO_MATCH_ID } from './scoringEngine';

export interface CommentaryStatusCounts {
  ai: number;
  fallback: number;
  pending: number;
}

export interface AdminSystemCounts {
  totalUsers: number;
  totalMatches: number;
  totalDeliveries: number;
  totalPredictions: number;
  totalChatMessages: number;
  totalSummaries: number;
  commentaryStatus: CommentaryStatusCounts;
}

export interface AdminMatchSummaryDto {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: string;
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target?: number;
  lastSeq: number;
  cycleNumber?: number;
  winner?: string;
  resultSummary?: string;
  updatedAt?: string;
}

export interface AdminBallRecordDto {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: string;
  wickets: number;
  commentary: string;
  aiCommentary?: string;
  commentarySource: CommentarySource;
  commentaryGeneratedAt?: string;
  createdAt: string;
}

export interface AdminPredictionRecordDto {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: string;
  points: number;
  status: string;
  actualRuns?: number;
  createdAt: string;
  scoredAt?: string;
}

export interface AdminChatRecordDto {
  id: string;
  matchId: string;
  username: string;
  text: string;
  moderationStatus: string;
  createdAt: string;
}

export interface AdminSummaryRecordDto {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: string;
  createdAt: string;
}

export interface AdminSystemRepository {
  getCounts(): Promise<AdminSystemCounts>;
  findDemoMatch(): Promise<AdminMatchSummaryDto | null>;
  listMatches(limit: number): Promise<AdminMatchSummaryDto[]>;
  listBalls(matchId: string, limit: number): Promise<AdminBallRecordDto[]>;
  listPredictions(filter: { matchId?: string; limit: number }): Promise<AdminPredictionRecordDto[]>;
  listChatMessages(filter: { matchId?: string; limit: number }): Promise<AdminChatRecordDto[]>;
  listSummaries(filter: { matchId?: string; limit: number }): Promise<AdminSummaryRecordDto[]>;
  listCommentaryBalls(filter: {
    matchId?: string;
    source?: CommentarySource;
    limit: number;
  }): Promise<AdminBallRecordDto[]>;
}

function toIso(value: Date | string | undefined): string | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapMatchDoc(doc: {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: string;
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  runRate: number;
  target?: number;
  lastSeq?: number;
  cycleNumber?: number;
  winner?: string;
  resultSummary?: string;
  updatedAt?: Date;
}): AdminMatchSummaryDto {
  return {
    matchId: doc.matchId,
    teamA: doc.teamA,
    teamB: doc.teamB,
    ...(doc.matchType ? { matchType: doc.matchType } : {}),
    ...(doc.oversLimit !== undefined ? { oversLimit: doc.oversLimit } : {}),
    status: doc.status,
    innings: doc.innings,
    ...(doc.battingTeam ? { battingTeam: doc.battingTeam } : {}),
    ...(doc.bowlingTeam ? { bowlingTeam: doc.bowlingTeam } : {}),
    runs: doc.runs,
    wickets: doc.wickets,
    legalBalls: doc.legalBalls,
    overs: formatLegalBallsToOvers(doc.legalBalls),
    runRate: doc.runRate,
    ...(doc.target !== undefined ? { target: doc.target } : {}),
    lastSeq: doc.lastSeq ?? 0,
    ...(doc.cycleNumber !== undefined ? { cycleNumber: doc.cycleNumber } : {}),
    ...(doc.winner ? { winner: doc.winner } : {}),
    ...(doc.resultSummary ? { resultSummary: doc.resultSummary } : {}),
    ...(doc.updatedAt ? { updatedAt: toIso(doc.updatedAt) } : {}),
  };
}

function mapBallDoc(doc: {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: string;
  wickets: number;
  commentary: string;
  aiCommentary?: string;
  commentarySource?: CommentarySource;
  commentaryGeneratedAt?: Date;
  createdAt: Date;
}): AdminBallRecordDto {
  return {
    matchId: doc.matchId,
    seq: doc.seq,
    innings: doc.innings,
    over: doc.over,
    ball: doc.ball,
    batter: doc.batter,
    bowler: doc.bowler,
    runs: doc.runs,
    extras: doc.extras,
    ...(doc.extraType ? { extraType: doc.extraType } : {}),
    wickets: doc.wickets,
    commentary: doc.commentary,
    ...(doc.aiCommentary ? { aiCommentary: doc.aiCommentary } : {}),
    commentarySource: doc.commentarySource ?? 'pending',
    ...(doc.commentaryGeneratedAt
      ? { commentaryGeneratedAt: toIso(doc.commentaryGeneratedAt) }
      : {}),
    createdAt: toIso(doc.createdAt) ?? new Date().toISOString(),
  };
}

export class MongoAdminSystemRepository implements AdminSystemRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw new AppError(
        'Database connection is not configured. Set MONGODB_URI on the server.',
        503,
        'DATABASE_UNAVAILABLE'
      );
    }
  }

  async getCounts(): Promise<AdminSystemCounts> {
    this.ensureConnected();

    const [
      totalUsers,
      totalMatches,
      totalDeliveries,
      totalPredictions,
      totalChatMessages,
      totalSummaries,
      aiCount,
      fallbackCount,
      pendingCount,
    ] = await Promise.all([
      User.countDocuments().exec(),
      Match.countDocuments().exec(),
      Ball.countDocuments().exec(),
      Prediction.countDocuments().exec(),
      ChatMessage.countDocuments().exec(),
      InningsSummary.countDocuments().exec(),
      Ball.countDocuments({ commentarySource: 'ai' }).exec(),
      Ball.countDocuments({ commentarySource: 'fallback' }).exec(),
      Ball.countDocuments({
        $or: [{ commentarySource: 'pending' }, { commentarySource: { $exists: false } }],
      }).exec(),
    ]);

    return {
      totalUsers,
      totalMatches,
      totalDeliveries,
      totalPredictions,
      totalChatMessages,
      totalSummaries,
      commentaryStatus: {
        ai: aiCount,
        fallback: fallbackCount,
        pending: pendingCount,
      },
    };
  }

  async findDemoMatch(): Promise<AdminMatchSummaryDto | null> {
    this.ensureConnected();
    const doc = await Match.findOne({ matchId: DEMO_MATCH_ID })
      .select(
        'matchId teamA teamB matchType oversLimit status innings battingTeam bowlingTeam runs wickets legalBalls runRate target lastSeq cycleNumber winner resultSummary updatedAt -_id'
      )
      .lean()
      .exec();
    return doc ? mapMatchDoc(doc) : null;
  }

  async listMatches(limit: number): Promise<AdminMatchSummaryDto[]> {
    this.ensureConnected();
    const docs = await Match.find()
      .select(
        'matchId teamA teamB matchType oversLimit status innings battingTeam bowlingTeam runs wickets legalBalls runRate target lastSeq cycleNumber winner resultSummary updatedAt -_id'
      )
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map(mapMatchDoc);
  }

  async listBalls(matchId: string, limit: number): Promise<AdminBallRecordDto[]> {
    this.ensureConnected();
    const docs = await Ball.find({ matchId: sanitizeMatchId(matchId) })
      .select(
        'matchId seq innings over ball batter bowler runs extras extraType wickets commentary aiCommentary commentarySource commentaryGeneratedAt createdAt -_id'
      )
      .sort({ seq: -1 })
      .limit(limit)
      .lean()
      .exec();
    return docs.map(mapBallDoc);
  }

  async listPredictions(filter: {
    matchId?: string;
    limit: number;
  }): Promise<AdminPredictionRecordDto[]> {
    this.ensureConnected();
    const query: Record<string, unknown> = {};
    if (filter.matchId) {
      query.matchId = sanitizeMatchId(filter.matchId);
    }

    const docs = await Prediction.find(query)
      .select('userId matchId innings over bucket points status actualRuns createdAt scoredAt')
      .sort({ createdAt: -1 })
      .limit(filter.limit)
      .lean()
      .exec();

    return docs.map((doc) => ({
      id: String(doc._id),
      userId: doc.userId,
      matchId: doc.matchId,
      innings: doc.innings,
      over: doc.over,
      bucket: doc.bucket,
      points: doc.points,
      status: doc.status,
      ...(doc.actualRuns !== undefined ? { actualRuns: doc.actualRuns } : {}),
      createdAt: toIso(doc.createdAt) ?? new Date().toISOString(),
      ...(doc.scoredAt ? { scoredAt: toIso(doc.scoredAt) } : {}),
    }));
  }

  async listChatMessages(filter: {
    matchId?: string;
    limit: number;
  }): Promise<AdminChatRecordDto[]> {
    this.ensureConnected();
    const query: Record<string, unknown> = {};
    if (filter.matchId) {
      query.matchId = sanitizeMatchId(filter.matchId);
    }

    // Minimal projection — excludes userId/email/private fields
    const docs = await ChatMessage.find(query)
      .select('matchId username text moderationStatus createdAt')
      .sort({ createdAt: -1 })
      .limit(filter.limit)
      .lean()
      .exec();

    return docs.map((doc) => ({
      id: String(doc._id),
      matchId: doc.matchId,
      username: doc.username,
      text: doc.text,
      moderationStatus: doc.moderationStatus,
      createdAt: toIso(doc.createdAt) ?? new Date().toISOString(),
    }));
  }

  async listSummaries(filter: {
    matchId?: string;
    limit: number;
  }): Promise<AdminSummaryRecordDto[]> {
    this.ensureConnected();
    const query: Record<string, unknown> = {};
    if (filter.matchId) {
      query.matchId = sanitizeMatchId(filter.matchId);
    }

    const docs = await InningsSummary.find(query)
      .select(
        'matchId innings battingTeam bowlingTeam runs wickets overs summary highlights source createdAt -_id'
      )
      .sort({ createdAt: -1 })
      .limit(filter.limit)
      .lean()
      .exec();

    return docs.map((doc) => ({
      matchId: doc.matchId,
      innings: doc.innings,
      battingTeam: doc.battingTeam,
      bowlingTeam: doc.bowlingTeam,
      runs: doc.runs,
      wickets: doc.wickets,
      overs: doc.overs,
      summary: doc.summary,
      highlights: doc.highlights,
      source: doc.source,
      createdAt: toIso(doc.createdAt) ?? new Date().toISOString(),
    }));
  }

  async listCommentaryBalls(filter: {
    matchId?: string;
    source?: CommentarySource;
    limit: number;
  }): Promise<AdminBallRecordDto[]> {
    this.ensureConnected();
    const query: Record<string, unknown> = {};
    if (filter.matchId) {
      query.matchId = sanitizeMatchId(filter.matchId);
    }
    if (filter.source === 'pending') {
      query.$or = [{ commentarySource: 'pending' }, { commentarySource: { $exists: false } }];
    } else if (filter.source) {
      query.commentarySource = filter.source;
    }

    const docs = await Ball.find(query)
      .select(
        'matchId seq innings over ball batter bowler runs extras extraType wickets commentary aiCommentary commentarySource commentaryGeneratedAt createdAt -_id'
      )
      .sort({ createdAt: -1, seq: -1 })
      .limit(filter.limit)
      .lean()
      .exec();

    return docs.map(mapBallDoc);
  }
}

export class AdminSystemService {
  constructor(private readonly repository: AdminSystemRepository) {}

  async getSystemCounts(): Promise<AdminSystemCounts> {
    return this.repository.getCounts();
  }

  async getDemoMatch(): Promise<AdminMatchSummaryDto | null> {
    return this.repository.findDemoMatch();
  }

  async listMatches(limit = 50): Promise<AdminMatchSummaryDto[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));
    return this.repository.listMatches(safeLimit);
  }

  async listBalls(matchId: string, limit = 50): Promise<AdminBallRecordDto[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));
    return this.repository.listBalls(matchId, safeLimit);
  }

  async listPredictions(filter: {
    matchId?: string;
    limit?: number;
  }): Promise<AdminPredictionRecordDto[]> {
    const safeLimit = Math.min(100, Math.max(1, filter.limit ?? 50));
    return this.repository.listPredictions({ matchId: filter.matchId, limit: safeLimit });
  }

  async listChatMessages(filter: {
    matchId?: string;
    limit?: number;
  }): Promise<AdminChatRecordDto[]> {
    const safeLimit = Math.min(100, Math.max(1, filter.limit ?? 50));
    return this.repository.listChatMessages({ matchId: filter.matchId, limit: safeLimit });
  }

  async listSummaries(filter: {
    matchId?: string;
    limit?: number;
  }): Promise<AdminSummaryRecordDto[]> {
    const safeLimit = Math.min(100, Math.max(1, filter.limit ?? 50));
    return this.repository.listSummaries({ matchId: filter.matchId, limit: safeLimit });
  }

  async listCommentaryStatus(filter: {
    matchId?: string;
    source?: CommentarySource;
    limit?: number;
  }): Promise<{ counts: CommentaryStatusCounts; balls: AdminBallRecordDto[] }> {
    const safeLimit = Math.min(100, Math.max(1, filter.limit ?? 50));
    const [counts, balls] = await Promise.all([
      this.repository.getCounts(),
      this.repository.listCommentaryBalls({
        matchId: filter.matchId,
        source: filter.source,
        limit: safeLimit,
      }),
    ]);
    return {
      counts: counts.commentaryStatus,
      balls,
    };
  }
}

export const adminSystemRepository = new MongoAdminSystemRepository();
export const adminSystemService = new AdminSystemService(adminSystemRepository);
