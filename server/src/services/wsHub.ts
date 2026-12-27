import http, { IncomingMessage } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env';
import { IBall } from '../models/Ball';
import { PublicChatMessageDto } from '../models/ChatMessage';
import { IMatch } from '../models/Match';
import { formatLegalBallsToOvers, sanitizeMatchId } from '../utils/runRate';
import {
  AiCommentaryService,
  CommentaryEventPayload,
  InningsSummaryEventPayload,
} from './aiCommentaryService';
import { BallSimulatorService } from './ballSimulator';
import { ChatBroadcastEvent, ChatService } from './chatService';
import { MatchRepository } from './matchRepository';
import { EventPubSubBridge } from './redisBridge';

const MATCH_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_INCOMING_MESSAGE_BYTES = 2048;
const MAX_INVALID_FRAMES = 5;
const RESERVED_SERVER_EVENT_TYPES = new Set([
  'ball',
  'match',
  'connected',
  'chat_message',
  'predictions_locked',
  'leaderboard',
  'commentary',
  'innings_summary',
  'admin',
  'simulator',
]);

export interface WsBallMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: 'none' | 'wide' | 'no-ball';
  isLegal?: boolean;
  wickets: number;
  dismissalType?: string;
  commentary: string;
  aiCommentary?: string;
  commentarySource?: 'pending' | 'ai' | 'fallback';
  commentaryGeneratedAt?: string;
  createdAt: string;
  match?: WsMatchSnapshot;
}

export interface WsMatchSnapshot {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: IMatch['status'];
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target?: number;
  striker?: string;
  nonStriker?: string;
  currentBowler?: string;
  firstInnings?: IMatch['firstInnings'];
  winner?: string;
  resultSummary?: string;
  lastSeq: number;
  cycleNumber?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface WsMatchMessage {
  type: 'match';
  matchId: string;
  resetSequence?: boolean;
  match: WsMatchSnapshot;
}

export interface WsConnectedMessage {
  type: 'connected';
  matchId: string;
  since: number;
  lastSeq: number;
  replayedCount: number;
  match: WsMatchSnapshot | null;
}

export interface WsChatMessage {
  type: 'chat_message';
  message: PublicChatMessageDto;
}

export interface WsCommentaryMessage extends CommentaryEventPayload {
  type: 'commentary';
}

export interface WsInningsSummaryMessage extends InningsSummaryEventPayload {
  type: 'innings_summary';
}

export interface WsHubOptions {
  server: http.Server;
  matchRepository: MatchRepository;
  simulator: BallSimulatorService;
  chatService?: ChatService;
  aiCommentaryService?: AiCommentaryService;
  bridge?: EventPubSubBridge;
  allowedOrigins?: string[];
  path?: string;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  heartbeatMs?: number;
}

interface ClientSession {
  socket: WebSocket;
  matchId: string;
  ip: string;
  isAlive: boolean;
  state: 'replaying' | 'live';
  lastSentSeq: number;
  liveBuffer: WsBallMessage[];
  lastCycleNumber?: number;
}

function serializeMatch(match: IMatch & { overs?: string }): WsMatchSnapshot {
  return {
    matchId: match.matchId,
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
    overs: match.overs ?? formatLegalBallsToOvers(match.legalBalls),
    runRate: match.runRate,
    target: match.target,
    striker: match.striker,
    nonStriker: match.nonStriker,
    currentBowler: match.currentBowler,
    firstInnings: match.firstInnings,
    winner: match.winner,
    resultSummary: match.resultSummary,
    lastSeq: match.lastSeq ?? 0,
    cycleNumber: match.cycleNumber,
    createdAt:
      match.createdAt instanceof Date
        ? match.createdAt.toISOString()
        : String(match.createdAt),
    updatedAt:
      match.updatedAt instanceof Date
        ? match.updatedAt.toISOString()
        : match.updatedAt
          ? String(match.updatedAt)
          : undefined,
  };
}

function serializeBall(ball: IBall, match?: IMatch & { overs?: string }): WsBallMessage {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    batter: ball.batter,
    bowler: ball.bowler,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    wickets: ball.wickets,
    ...(ball.dismissalType ? { dismissalType: ball.dismissalType } : {}),
    commentary: ball.commentary,
    ...(ball.aiCommentary ? { aiCommentary: ball.aiCommentary } : {}),
    ...(ball.commentarySource ? { commentarySource: ball.commentarySource } : {}),
    ...(ball.commentaryGeneratedAt
      ? {
          commentaryGeneratedAt:
            ball.commentaryGeneratedAt instanceof Date
              ? ball.commentaryGeneratedAt.toISOString()
              : String(ball.commentaryGeneratedAt),
        }
      : {}),
    createdAt:
      ball.createdAt instanceof Date
        ? ball.createdAt.toISOString()
        : String(ball.createdAt),
    ...(match ? { match: serializeMatch(match) } : {}),
  };
}

function extractClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function parseNonNegativeInt(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return 0;
  if (!/^\d+$/.test(raw.trim())) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
    return null;
  }
  return parsed;
}

/**
 * Room-isolated, sequence-ordered WebSocket broadcast hub for Krikbuzz Live.
 *
 * Atomic missed-ball recovery protocol:
 *   1. Validate `matchId`, `since`, origin, and connection limits on upgrade.
 *   2. Register client in the match room in `state = 'replaying'` BEFORE querying DB.
 *   3. Buffer any live balls arriving while DB replay is in flight.
 *   4. Synchronously drain `replayedBalls` + `liveBuffer` sorted by `seq` with strict
 *      deduplication (`seq > client.lastSentSeq`), then flip `state = 'live'`.
 */
export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly matchRepository: MatchRepository;
  private readonly simulator: BallSimulatorService;
  private readonly chatService?: ChatService;
  private readonly aiCommentaryService?: AiCommentaryService;
  private readonly bridge?: EventPubSubBridge;
  private readonly allowedOrigins: string[];
  private readonly maxConnections: number;
  private readonly maxConnectionsPerIp: number;
  private readonly heartbeatTimer: NodeJS.Timeout;

  private readonly rooms = new Map<string, Set<ClientSession>>();
  private readonly ipCounts = new Map<string, number>();
  private totalConnections = 0;

  private readonly onSimulatorBall: (event: {
    matchId: string;
    ball: IBall;
    match: IMatch & { overs: string };
  }) => void;
  private readonly onSimulatorMatchUpdated: (match: IMatch & { overs: string }) => void;
  private readonly onPredictionsLocked: (event: {
    matchId: string;
    innings: number;
    over: number;
    lockedCount: number;
  }) => void;
  private readonly onLeaderboardUpdated: (event: {
    matchId: string;
    innings: number;
    over: number;
    actualRuns: number;
    actualBucket: string;
    scoredCount: number;
    leaderboard: unknown[];
  }) => void;
  private readonly onChatMessage: (event: ChatBroadcastEvent) => void;
  private readonly onAiCommentary: (event: CommentaryEventPayload) => void;
  private readonly onInningsSummary: (event: InningsSummaryEventPayload) => void;

  constructor(options: WsHubOptions) {
    this.matchRepository = options.matchRepository;
    this.simulator = options.simulator;
    this.chatService = options.chatService;
    this.aiCommentaryService = options.aiCommentaryService;
    this.bridge = options.bridge;
    this.allowedOrigins = options.allowedOrigins ?? [...env.corsOrigins];
    this.maxConnections = options.maxConnections ?? env.wsMaxConnections;
    this.maxConnectionsPerIp = options.maxConnectionsPerIp ?? env.wsMaxConnectionsPerIp;

    const wsPath = options.path ?? env.wsPath;
    const heartbeatMs = options.heartbeatMs ?? env.wsHeartbeatMs;

    this.wss = new WebSocketServer({
      server: options.server,
      path: wsPath,
      maxPayload: MAX_INCOMING_MESSAGE_BYTES,
      verifyClient: (info, callback) => {
        const origin = info.origin;
        if (origin && !this.allowedOrigins.includes(origin)) {
          callback(false, 403, 'Origin not allowed');
          return;
        }
        callback(true);
      },
    });

    this.wss.on('connection', (socket, req) => {
      void this.handleConnection(socket, req);
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const session of clients) {
          if (!session.isAlive) {
            this.cleanupSession(session);
            session.socket.terminate();
            continue;
          }
          session.isAlive = false;
          if (session.socket.readyState === WebSocket.OPEN) {
            session.socket.ping();
          }
        }
      }
    }, heartbeatMs);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }

    // Wire local simulator events (non-blocking fan-out + optional Redis publish)
    this.onSimulatorBall = ({ matchId, ball, match }) => {
      const payload = serializeBall(ball, match);
      this.broadcastBall(matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(matchId, 'ball', payload);
      }
    };

    this.onSimulatorMatchUpdated = (match) => {
      const snapshot = serializeMatch(match);
      const resetSequence = (snapshot.lastSeq ?? 0) === 0 && snapshot.runs === 0 && snapshot.wickets === 0;
      const payload: WsMatchMessage = {
        type: 'match',
        matchId: snapshot.matchId,
        resetSequence,
        match: snapshot,
      };
      this.broadcastMatch(snapshot.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(snapshot.matchId, 'match', payload);
      }
    };

    this.onPredictionsLocked = (event) => {
      const payload = {
        type: 'predictions_locked' as const,
        ...event,
      };
      this.broadcastMatchEvent(event.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(event.matchId, 'predictions_locked', payload);
      }
    };

    this.onLeaderboardUpdated = (event) => {
      const payload = {
        type: 'leaderboard' as const,
        ...event,
        updatedAt: new Date().toISOString(),
      };
      this.broadcastMatchEvent(event.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(event.matchId, 'leaderboard', payload);
      }
    };

    this.onChatMessage = (event) => {
      const payload: WsChatMessage = {
        type: 'chat_message',
        message: event.message,
      };
      this.broadcastMatchEvent(event.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(event.matchId, 'chat_message', payload);
      }
    };

    this.onAiCommentary = (event) => {
      const payload: WsCommentaryMessage = {
        type: 'commentary',
        ...event,
      };
      this.broadcastMatchEvent(event.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(event.matchId, 'commentary', payload);
      }
    };

    this.onInningsSummary = (event) => {
      const payload: WsInningsSummaryMessage = {
        type: 'innings_summary',
        ...event,
      };
      this.broadcastMatchEvent(event.matchId, payload);
      if (this.bridge) {
        void this.bridge.publish(event.matchId, 'innings_summary', payload);
      }
    };

    this.simulator.on('ball', this.onSimulatorBall);
    this.simulator.on('matchUpdated', this.onSimulatorMatchUpdated);
    this.simulator.on('predictionsLocked', this.onPredictionsLocked);
    this.simulator.on('leaderboardUpdated', this.onLeaderboardUpdated);
    this.chatService?.on('chatMessage', this.onChatMessage);
    this.aiCommentaryService?.on('commentary', this.onAiCommentary);
    this.aiCommentaryService?.on('inningsSummary', this.onInningsSummary);

    // Relay events published by OTHER backend instances via Redis Pub/Sub
    if (this.bridge) {
      this.bridge.subscribe((envelope) => {
        if (envelope.kind === 'ball') {
          this.broadcastBall(envelope.matchId, envelope.payload as WsBallMessage);
        } else if (envelope.kind === 'match') {
          this.broadcastMatch(envelope.matchId, envelope.payload as WsMatchMessage);
        } else {
          this.broadcastMatchEvent(envelope.matchId, envelope.payload);
        }
      });
    }
  }

  getConnectionCount(matchId?: string): number {
    if (!matchId) return this.totalConnections;
    return this.rooms.get(sanitizeMatchId(matchId))?.size ?? 0;
  }

  private async handleConnection(socket: WebSocket, req: IncomingMessage): Promise<void> {
    const requestUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const rawMatchId = requestUrl.searchParams.get('matchId')?.trim() ?? '';
    const rawSince = requestUrl.searchParams.get('since');

    if (!MATCH_ID_PATTERN.test(rawMatchId)) {
      this.sendJson(socket, {
        type: 'error',
        code: 'INVALID_MATCH_ID',
        message: 'Query parameter "matchId" is required and must be alphanumeric (hyphens/underscores allowed).',
      });
      socket.close(1008, 'Invalid matchId');
      return;
    }

    const since = parseNonNegativeInt(rawSince);
    if (since === null) {
      this.sendJson(socket, {
        type: 'error',
        code: 'INVALID_SINCE',
        message: 'Query parameter "since" must be a non-negative integer.',
      });
      socket.close(1008, 'Invalid since');
      return;
    }

    const ip = extractClientIp(req);
    const currentIpCount = this.ipCounts.get(ip) ?? 0;
    if (
      this.totalConnections >= this.maxConnections ||
      currentIpCount >= this.maxConnectionsPerIp
    ) {
      this.sendJson(socket, {
        type: 'error',
        code: 'TOO_MANY_CONNECTIONS',
        message: 'WebSocket connection limit reached. Please retry shortly.',
      });
      socket.close(1013, 'Connection limit exceeded');
      return;
    }

    const matchId = sanitizeMatchId(rawMatchId);

    const session: ClientSession = {
      socket,
      matchId,
      ip,
      isAlive: true,
      state: 'replaying',
      lastSentSeq: since,
      liveBuffer: [],
    };

    // CRITICAL: Register session in room BEFORE awaiting replay query so zero live balls can slip through
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientSession>();
      this.rooms.set(matchId, room);
    }
    room.add(session);
    this.totalConnections += 1;
    this.ipCounts.set(ip, currentIpCount + 1);

    socket.on('pong', () => {
      session.isAlive = true;
    });

    socket.on('close', () => {
      this.cleanupSession(session);
    });

    socket.on('error', () => {
      this.cleanupSession(session);
    });

    // Strictly validate any incoming client message — never trust client-supplied scores or admin events
    let invalidFrameCount = 0;
    const recordInvalidFrame = (code: string, message: string): void => {
      invalidFrameCount += 1;
      this.sendJson(socket, { type: 'error', code, message });
      if (invalidFrameCount >= MAX_INVALID_FRAMES) {
        socket.close(1008, 'Too many invalid frames');
      }
    };

    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        recordInvalidFrame('UNSUPPORTED_FORMAT', 'Only JSON text frames are accepted.');
        return;
      }

      try {
        const parsed = JSON.parse(data.toString('utf8')) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          recordInvalidFrame('INVALID_JSON', 'Incoming WebSocket payload must be a JSON object.');
          return;
        }
        const msgType = (parsed as { type?: unknown }).type;
        if (msgType === 'ping') {
          this.sendJson(socket, { type: 'pong', ts: Date.now() });
          return;
        }
        if (typeof msgType === 'string' && RESERVED_SERVER_EVENT_TYPES.has(msgType)) {
          recordInvalidFrame(
            'READ_ONLY_CHANNEL',
            'Client score, chat, and administrative events are not permitted on this stream.'
          );
          return;
        }
        recordInvalidFrame(
          'READ_ONLY_CHANNEL',
          'Client score updates are not permitted on this stream.'
        );
      } catch {
        recordInvalidFrame('INVALID_JSON', 'Incoming WebSocket payload must be valid JSON.');
      }
    });

    try {
      // Query authoritative match snapshot and missed balls strictly greater than `since`
      const [matchRecord, missedBalls] = await Promise.all([
        this.matchRepository.findByMatchId(matchId),
        this.matchRepository.findBallsSince(matchId, since),
      ]);

      if (socket.readyState !== WebSocket.OPEN) {
        this.cleanupSession(session);
        return;
      }

      const matchSnapshot = matchRecord ? serializeMatch(matchRecord) : null;
      session.lastCycleNumber = matchSnapshot?.cycleNumber;

      // Synchronous atomic drain of replay + live buffer (no awaits -> zero gaps, zero duplicates)
      const combined = new Map<number, WsBallMessage>();

      for (const ball of missedBalls) {
        if (ball.seq > session.lastSentSeq) {
          combined.set(ball.seq, serializeBall(ball));
        }
      }

      for (const buffered of session.liveBuffer) {
        if (buffered.seq > session.lastSentSeq) {
          combined.set(buffered.seq, buffered);
        }
      }

      const orderedBalls = Array.from(combined.values()).sort((a, b) => a.seq - b.seq);
      for (const ballMsg of orderedBalls) {
        this.sendJson(socket, ballMsg);
        session.lastSentSeq = ballMsg.seq;
      }

      session.liveBuffer = [];
      session.state = 'live';

      const connectedMsg: WsConnectedMessage = {
        type: 'connected',
        matchId,
        since,
        lastSeq: Math.max(session.lastSentSeq, matchSnapshot?.lastSeq ?? 0),
        replayedCount: orderedBalls.length,
        match: matchSnapshot,
      };
      this.sendJson(socket, connectedMsg);
    } catch (error: unknown) {
      if (socket.readyState === WebSocket.OPEN) {
        this.sendJson(socket, {
          type: 'error',
          code: 'REPLAY_UNAVAILABLE',
          message:
            !env.isProduction && error instanceof Error
              ? error.message
              : 'Unable to load match replay history.',
        });
        socket.close(1011, 'Replay unavailable');
      }
      this.cleanupSession(session);
    }
  }

  /**
   * Non-blocking fan-out of a new ball delivery to all subscribers of `matchId`.
   */
  public broadcastBall(rawMatchId: string, payload: WsBallMessage): void {
    const matchId = sanitizeMatchId(rawMatchId);
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    const serialized = JSON.stringify(payload);
    const incomingCycle = payload.match?.cycleNumber;

    setImmediate(() => {
      const currentRoom = this.rooms.get(matchId);
      if (!currentRoom) return;

      for (const session of currentRoom) {
        if (session.socket.readyState !== WebSocket.OPEN) {
          this.cleanupSession(session);
          continue;
        }

        // If a new demo match cycle started, reset sequence tracking cleanly
        if (
          incomingCycle !== undefined &&
          session.lastCycleNumber !== undefined &&
          incomingCycle !== session.lastCycleNumber
        ) {
          session.lastCycleNumber = incomingCycle;
          session.lastSentSeq = 0;
        }

        if (session.state === 'replaying') {
          session.liveBuffer.push(payload);
          continue;
        }

        if (payload.seq <= session.lastSentSeq) {
          continue;
        }

        try {
          session.socket.send(serialized);
          session.lastSentSeq = payload.seq;
          if (incomingCycle !== undefined) {
            session.lastCycleNumber = incomingCycle;
          }
        } catch {
          this.cleanupSession(session);
        }
      }
    });
  }

  public broadcastMatch(rawMatchId: string, payload: WsMatchMessage): void {
    const matchId = sanitizeMatchId(rawMatchId);
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    const serialized = JSON.stringify(payload);
    const incomingCycle = payload.match.cycleNumber;

    setImmediate(() => {
      const currentRoom = this.rooms.get(matchId);
      if (!currentRoom) return;

      for (const session of currentRoom) {
        if (session.socket.readyState !== WebSocket.OPEN) {
          this.cleanupSession(session);
          continue;
        }

        if (payload.resetSequence) {
          session.lastSentSeq = 0;
          session.liveBuffer = [];
        }
        if (incomingCycle !== undefined) {
          session.lastCycleNumber = incomingCycle;
        }

        try {
          session.socket.send(serialized);
        } catch {
          this.cleanupSession(session);
        }
      }
    });
  }

  public broadcastMatchEvent(rawMatchId: string, payload: unknown): void {
    const matchId = sanitizeMatchId(rawMatchId);
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    const serialized = JSON.stringify(payload);
    setImmediate(() => {
      const currentRoom = this.rooms.get(matchId);
      if (!currentRoom) return;
      for (const session of currentRoom) {
        if (session.socket.readyState !== WebSocket.OPEN) {
          this.cleanupSession(session);
          continue;
        }
        try {
          session.socket.send(serialized);
        } catch {
          this.cleanupSession(session);
        }
      }
    });
  }

  private sendJson(socket: WebSocket, payload: unknown): void {
    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify(payload));
      } catch {
        // Ignore send failures on closing sockets
      }
    }
  }

  private cleanupSession(session: ClientSession): void {
    const room = this.rooms.get(session.matchId);
    if (!room || !room.has(session)) {
      return;
    }
    room.delete(session);
    if (room.size === 0) {
      this.rooms.delete(session.matchId);
    }

    this.totalConnections = Math.max(0, this.totalConnections - 1);
    const ipCount = (this.ipCounts.get(session.ip) ?? 1) - 1;
    if (ipCount <= 0) {
      this.ipCounts.delete(session.ip);
    } else {
      this.ipCounts.set(session.ip, ipCount);
    }
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    this.simulator.off('ball', this.onSimulatorBall);
    this.simulator.off('matchUpdated', this.onSimulatorMatchUpdated);
    this.simulator.off('predictionsLocked', this.onPredictionsLocked);
    this.simulator.off('leaderboardUpdated', this.onLeaderboardUpdated);
    this.chatService?.off('chatMessage', this.onChatMessage);
    this.aiCommentaryService?.off('commentary', this.onAiCommentary);
    this.aiCommentaryService?.off('inningsSummary', this.onInningsSummary);

    for (const room of this.rooms.values()) {
      for (const session of room) {
        session.socket.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    this.ipCounts.clear();
    this.totalConnections = 0;

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
