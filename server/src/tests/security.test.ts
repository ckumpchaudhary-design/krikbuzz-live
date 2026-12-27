import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { createApp } from '../app';
import { env } from '../config/env';
import { IAdminAuditLog } from '../models/AdminAuditLog';
import { IBall } from '../models/Ball';
import { IMatch } from '../models/Match';
import { IUser } from '../models/User';
import {
  AdminAuditRepository,
  AdminAuditService,
  CreateAuditLogInput,
  ListAuditLogsFilter,
} from '../services/adminAuditService';
import {
  AdminBallRecordDto,
  AdminChatRecordDto,
  AdminMatchSummaryDto,
  AdminPredictionRecordDto,
  AdminSummaryRecordDto,
  AdminSystemCounts,
  AdminSystemRepository,
  AdminSystemService,
} from '../services/adminSystemService';
import { AuthService } from '../services/authService';
import { BallSimulatorService } from '../services/ballSimulator';
import { MatchRepository } from '../services/matchRepository';
import { MatchService } from '../services/matchService';
import { createInitialDemoMatch, DEMO_MATCH_ID } from '../services/scoringEngine';
import { SimulatorRepository } from '../services/simulatorRepository';
import { UserRepository } from '../services/userRepository';
import { MatchWebSocketHub } from '../services/wsHub';

class InMemoryUserRepo implements UserRepository {
  private users: IUser[] = [];
  private seq = 1;

  async findByEmail(email: string, includePassword = false): Promise<IUser | null> {
    const found = this.users.find((u) => u.email === email.toLowerCase());
    if (!found) return null;
    if (includePassword) return { ...found };
    const { password: _pw, ...safe } = found;
    return { ...safe, password: '' };
  }

  async findById(id: string): Promise<IUser | null> {
    const found = this.users.find((u) => u.id === id);
    if (!found) return null;
    return { ...found, password: '' };
  }

  async create(input: {
    name: string;
    email: string;
    password: string;
    role: 'fan' | 'admin';
    avatar?: string;
  }): Promise<IUser> {
    const user: IUser = {
      id: `user-${this.seq++}`,
      name: input.name,
      email: input.email.toLowerCase(),
      password: input.password,
      role: input.role,
      avatar: input.avatar,
      totalPoints: 0,
      createdAt: new Date(),
    };
    this.users.push(user);
    return { ...user, password: '' };
  }

  async countAll(): Promise<number> {
    return this.users.length;
  }
}

class InMemoryAuditRepo implements AdminAuditRepository {
  public entries: IAdminAuditLog[] = [];
  private seq = 1;

  async create(entry: CreateAuditLogInput): Promise<IAdminAuditLog> {
    const created: IAdminAuditLog = {
      id: `audit-${this.seq++}`,
      adminId: entry.adminId,
      action: entry.action,
      target: entry.target,
      metadata: entry.metadata,
      timestamp: entry.timestamp ?? new Date(),
    };
    this.entries.push(created);
    return created;
  }

  async list(filter: ListAuditLogsFilter): Promise<IAdminAuditLog[]> {
    let items = [...this.entries].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    if (filter.action) {
      items = items.filter((i) => i.action === filter.action);
    }
    return items.slice(0, filter.limit ?? 50);
  }

  async countAll(): Promise<number> {
    return this.entries.length;
  }
}

class InMemoryMatchAndSimRepo implements MatchRepository, SimulatorRepository {
  public matches = new Map<string, IMatch>();
  public balls: IBall[] = [];

  constructor() {
    this.matches.set(DEMO_MATCH_ID, createInitialDemoMatch(1));
  }

  async findAll(status?: IMatch['status']): Promise<IMatch[]> {
    const all = Array.from(this.matches.values());
    return status ? all.filter((m) => m.status === status) : all;
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    return this.matches.get(matchId) ?? null;
  }

  async findBallsSince(matchId: string, since: number): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > since)
      .sort((a, b) => a.seq - b.seq);
  }

  async getMatch(matchId: string): Promise<IMatch | null> {
    return this.matches.get(matchId) ?? null;
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    const copy = { ...match };
    this.matches.set(match.matchId, copy);
    return copy;
  }

  async saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }> {
    const savedMatch = { ...match, updatedAt: new Date() };
    const savedBall = { ...ball };
    this.matches.set(match.matchId, savedMatch);
    this.balls.push(savedBall);
    return { match: savedMatch, ball: savedBall };
  }

  async getMaxSeq(matchId: string): Promise<number> {
    const filtered = this.balls.filter((b) => b.matchId === matchId);
    return filtered.length ? Math.max(...filtered.map((b) => b.seq)) : 0;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.findBallsSince(matchId, sinceSeq);
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const archivedMatchId = `demo-archive-${existingMatch.cycleNumber ?? 1}-${Date.now()}`;
    this.matches.set(archivedMatchId, {
      ...existingMatch,
      matchId: archivedMatchId,
      status: 'completed',
    });
    this.balls = this.balls.map((b) =>
      b.matchId === DEMO_MATCH_ID ? { ...b, matchId: archivedMatchId } : b
    );
    const newMatch = { ...nextMatch };
    this.matches.set(DEMO_MATCH_ID, newMatch);
    return { archivedMatchId, newMatch };
  }
}

class InMemoryAdminSystemRepo implements AdminSystemRepository {
  constructor(
    private readonly userRepo: InMemoryUserRepo,
    private readonly matchRepo: InMemoryMatchAndSimRepo
  ) {}

  async getCounts(): Promise<AdminSystemCounts> {
    const totalUsers = await this.userRepo.countAll();
    const totalDeliveries = this.matchRepo.balls.length;
    return {
      totalUsers,
      totalMatches: this.matchRepo.matches.size,
      totalDeliveries,
      totalPredictions: 2,
      totalChatMessages: 1,
      totalSummaries: 1,
      commentaryStatus: { ai: 0, fallback: 0, pending: totalDeliveries },
    };
  }

  async findDemoMatch(): Promise<AdminMatchSummaryDto | null> {
    const match = await this.matchRepo.getMatch(DEMO_MATCH_ID);
    if (!match) return null;
    return {
      matchId: match.matchId,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      innings: match.innings,
      runs: match.runs,
      wickets: match.wickets,
      legalBalls: match.legalBalls,
      overs: `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`,
      runRate: match.runRate,
      lastSeq: match.lastSeq ?? 0,
      cycleNumber: match.cycleNumber,
    };
  }

  async listMatches(limit: number): Promise<AdminMatchSummaryDto[]> {
    return Array.from(this.matchRepo.matches.values())
      .slice(0, limit)
      .map((m) => ({
        matchId: m.matchId,
        teamA: m.teamA,
        teamB: m.teamB,
        status: m.status,
        innings: m.innings,
        runs: m.runs,
        wickets: m.wickets,
        legalBalls: m.legalBalls,
        overs: `${Math.floor(m.legalBalls / 6)}.${m.legalBalls % 6}`,
        runRate: m.runRate,
        lastSeq: m.lastSeq ?? 0,
        cycleNumber: m.cycleNumber,
      }));
  }

  async listBalls(matchId: string, limit: number): Promise<AdminBallRecordDto[]> {
    return this.matchRepo.balls
      .filter((b) => b.matchId === matchId)
      .slice(-limit)
      .reverse()
      .map((b) => ({
        matchId: b.matchId,
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        batter: b.batter,
        bowler: b.bowler,
        runs: b.runs,
        extras: b.extras,
        extraType: b.extraType,
        wickets: b.wickets,
        commentary: b.commentary,
        commentarySource: b.commentarySource ?? 'pending',
        createdAt: b.createdAt.toISOString(),
      }));
  }

  async listPredictions(): Promise<AdminPredictionRecordDto[]> {
    return [
      {
        id: 'pred-1',
        userId: 'user-1',
        matchId: DEMO_MATCH_ID,
        innings: 1,
        over: 1,
        bucket: '6-10',
        points: 10,
        status: 'scored',
        actualRuns: 8,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  async listChatMessages(): Promise<AdminChatRecordDto[]> {
    return [
      {
        id: 'chat-1',
        matchId: DEMO_MATCH_ID,
        username: 'CricketFan',
        text: 'What a cover drive!',
        moderationStatus: 'approved',
        createdAt: new Date().toISOString(),
      },
    ];
  }

  async listSummaries(): Promise<AdminSummaryRecordDto[]> {
    return [
      {
        matchId: DEMO_MATCH_ID,
        innings: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        runs: 162,
        wickets: 6,
        overs: '20.0',
        summary: 'India reached 162/6 in 20.0 overs.',
        highlights: ['Final score 162/6'],
        source: 'fallback',
        createdAt: new Date().toISOString(),
      },
    ];
  }

  async listCommentaryBalls(): Promise<AdminBallRecordDto[]> {
    return this.listBalls(DEMO_MATCH_ID, 20);
  }
}

async function createTestHarness() {
  const userRepo = new InMemoryUserRepo();
  const auditRepo = new InMemoryAuditRepo();
  const matchRepo = new InMemoryMatchAndSimRepo();
  const systemRepo = new InMemoryAdminSystemRepo(userRepo, matchRepo);

  const authService = new AuthService(userRepo);
  const auditService = new AdminAuditService(auditRepo);
  const systemService = new AdminSystemService(systemRepo);
  const matchService = new MatchService(matchRepo);
  const simulator = new BallSimulatorService({
    repository: matchRepo,
    tickIntervalMs: 60_000,
    deliveryPicker: () => ({
      runs: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: 'FOUR! Timed through the covers.',
    }),
  });

  const adminProvisioned = await authService.provisionAdmin({
    name: 'Test Admin',
    email: 'admin@krikbuzz.test',
    password: 'AdminStrongPassword!123',
  });

  const app = createApp({
    authService,
    matchService,
    ballSimulator: simulator,
    adminSystemService: systemService,
    adminAuditService: auditService,
  });

  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub({
    server,
    matchRepository: matchRepo,
    simulator,
    allowedOrigins: ['http://localhost:3000'],
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const cleanup = async () => {
    simulator.stop();
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return {
    baseUrl,
    wsUrl,
    authService,
    auditService,
    auditRepo,
    simulator,
    adminUser: adminProvisioned.user,
    cleanup,
  };
}

function assertNoSensitiveKeys(payload: unknown, path = 'root'): void {
  const forbidden = new Set(['password', 'jwtSecret', 'GEMINI_API_KEY', 'apiKey', 'adminPassword']);
  if (!payload || typeof payload !== 'object') return;
  if (Array.isArray(payload)) {
    payload.forEach((item, idx) => assertNoSensitiveKeys(item, `${path}[${idx}]`));
    return;
  }
  for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
    assert.equal(forbidden.has(key), false, `Sensitive key "${key}" leaked at ${path}`);
    assertNoSensitiveKeys(value, `${path}.${key}`);
  }
}

const ADMIN_GET_ROUTES = [
  '/api/admin/overview',
  '/api/admin/matches',
  '/api/admin/matches/demo/balls',
  '/api/admin/predictions',
  '/api/admin/chat',
  '/api/admin/summaries',
  '/api/admin/commentary',
  '/api/admin/audit-logs',
];

test('RBAC: public signup never grants admin; unauth gets 401; fan gets 403; admin gets 200', async () => {
  const h = await createTestHarness();
  try {
    // 1. Public signup attempting role escalation must remain 'fan'
    const signupRes = await fetch(`${h.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Hopeful Fan',
        email: 'fan@krikbuzz.test',
        password: 'FanStrongPassword!123',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const signupBody = (await signupRes.json()) as { token: string; user: { role: string } };
    assert.equal(signupBody.user.role, 'fan');
    assertNoSensitiveKeys(signupBody);
    const fanToken = signupBody.token;

    // 2. Unauthenticated requests receive 401 on all admin APIs + simulate
    for (const route of ADMIN_GET_ROUTES) {
      const res = await fetch(`${h.baseUrl}${route}`);
      assert.equal(res.status, 401, `Expected 401 unauth for ${route}`);
    }
    const unauthSim = await fetch(`${h.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(unauthSim.status, 401);

    // 3. Fan receives 403 on all admin APIs + simulate
    for (const route of ADMIN_GET_ROUTES) {
      const res = await fetch(`${h.baseUrl}${route}`, {
        headers: { Authorization: `Bearer ${fanToken}` },
      });
      assert.equal(res.status, 403, `Expected 403 for fan on ${route}`);
    }
    const fanSim = await fetch(`${h.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(fanSim.status, 403);

    // 4. Provisioned admin logs in, audit log recorded, all admin APIs return 200 without sensitive keys
    const adminLoginRes = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@krikbuzz.test',
        password: 'AdminStrongPassword!123',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLoginBody = (await adminLoginRes.json()) as {
      token: string;
      user: { role: string };
    };
    assert.equal(adminLoginBody.user.role, 'admin');
    assertNoSensitiveKeys(adminLoginBody);
    const adminToken = adminLoginBody.token;

    for (const route of ADMIN_GET_ROUTES) {
      const res = await fetch(`${h.baseUrl}${route}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200, `Expected 200 for admin on ${route}`);
      const json = await res.json();
      assertNoSensitiveKeys(json);
    }

    // Verify admin_login audit event was written
    assert.ok(h.auditRepo.entries.some((e) => e.action === 'admin_login'));
  } finally {
    await h.cleanup();
  }
});

test('JWT validation rejects tampered, expired, and wrong-secret tokens', async () => {
  const h = await createTestHarness();
  try {
    const forgedToken = jwt.sign(
      { sub: h.adminUser.id, role: 'admin', email: h.adminUser.email },
      'wrong-secret-key-not-server-secret',
      { algorithm: 'HS256' }
    );
    const expiredToken = jwt.sign(
      { sub: h.adminUser.id, role: 'admin', email: h.adminUser.email },
      env.jwtSecret,
      { algorithm: 'HS256', expiresIn: -10 }
    );
    const malformedToken = 'not.a.valid.jwt';

    for (const token of [forgedToken, expiredToken, malformedToken]) {
      const res = await fetch(`${h.baseUrl}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 401);
    }
  } finally {
    await h.cleanup();
  }
});

test('Input validation, NoSQL key blocking, CORS policy, and security headers enforced', async () => {
  const h = await createTestHarness();
  try {
    // Disallowed CORS origin returns 403 JSON without stack trace
    const corsRes = await fetch(`${h.baseUrl}/api/health`, {
      headers: { Origin: 'https://malicious.example.com' },
    });
    assert.equal(corsRes.status, 403);
    const corsJson = (await corsRes.json()) as { error?: { code?: string; stack?: unknown } };
    assert.equal(corsJson.error?.code, 'CORS_ORIGIN_DENIED');
    assert.equal(corsJson.error?.stack, undefined);

    // Security headers present on JSON API response
    const healthRes = await fetch(`${h.baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('x-powered-by'), null);

    // NoSQL operator key in body rejected with 400
    const nosqlBodyRes = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: { $ne: '' },
        password: { $gt: '' },
      }),
    });
    assert.equal(nosqlBodyRes.status, 400);

    // Prototype pollution key rejected with 400
    const protoRes = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"__proto__":{"polluted":true},"email":"a@b.com","password":"Password123"}',
    });
    assert.equal(protoRes.status, 400);

    // Invalid matchId parameter rejected with 400
    const badMatchRes = await fetch(`${h.baseUrl}/api/matches/demo;drop/balls`);
    assert.equal(badMatchRes.status, 400);
  } finally {
    await h.cleanup();
  }
});

test('Simulator prevents duplicate loops and records audit logs with redacted secrets', async () => {
  const h = await createTestHarness();
  try {
    const loginRes = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@krikbuzz.test',
        password: 'AdminStrongPassword!123',
      }),
    });
    const { token: adminToken } = (await loginRes.json()) as { token: string };

    // Concurrent simulator.start() calls never spawn duplicate loops
    const [s1, s2, s3] = await Promise.all([
      h.simulator.start(),
      h.simulator.start(),
      h.simulator.start(),
    ]);
    assert.equal(s1.running, true);
    assert.equal(s2.running, true);
    assert.equal(s3.running, true);

    // Trigger all admin simulator actions via HTTP
    for (const action of ['start', 'step', 'stop', 'restart']) {
      const res = await fetch(`${h.baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ action }),
      });
      assert.equal(res.status, 200, `Expected 200 for simulator action ${action}`);
    }

    const actions = h.auditRepo.entries.map((e) => e.action);
    assert.ok(actions.includes('simulator_start'));
    assert.ok(actions.includes('simulator_step'));
    assert.ok(actions.includes('simulator_stop'));
    assert.ok(actions.includes('simulator_restart'));

    // Explicit secret redaction test in audit metadata
    const saved = await h.auditService.record({
      adminId: h.adminUser.id,
      action: 'security_config_change',
      target: 'settings',
      metadata: {
        password: 'plain-secret-password',
        token: 'raw-jwt-token',
        apiKey: 'secret-api-key',
        note: 'safe-note',
      },
    });
    assert.equal(saved?.metadata?.password, '[redacted]');
    assert.equal(saved?.metadata?.token, '[redacted]');
    assert.equal(saved?.metadata?.apiKey, '[redacted]');
    assert.equal(saved?.metadata?.note, 'safe-note');
  } finally {
    await h.cleanup();
  }
});

test('WebSocket rejects unauthorized origin, bad params, binary frames, and spoofed admin events', async () => {
  const h = await createTestHarness();
  try {
    // 1. Disallowed origin gets rejected during upgrade
    const originRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`${h.wsUrl}?matchId=demo&since=0`, {
        origin: 'https://evil.example.com',
      });
      ws.on('error', () => resolve(true));
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
    });
    assert.equal(originRejected, true);

    // 2. Invalid matchId closes with 1008
    const badMatchClose = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${h.wsUrl}?matchId=bad$id&since=0`, {
        origin: 'http://localhost:3000',
      });
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(badMatchClose, 1008);

    // 3. Invalid since closes with 1008
    const badSinceClose = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${h.wsUrl}?matchId=demo&since=-5`, {
        origin: 'http://localhost:3000',
      });
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(badSinceClose, 1008);

    // 4. Valid connection rejects binary, malformed JSON, and spoofed server/admin frames, closing after 5
    const result = await new Promise<{ errors: string[]; closeCode: number }>((resolve) => {
      const errors: string[] = [];
      const ws = new WebSocket(`${h.wsUrl}?matchId=demo&since=0`, {
        origin: 'http://localhost:3000',
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString('utf8')) as { type: string; code?: string };
        if (parsed.type === 'error' && parsed.code) {
          errors.push(parsed.code);
        }
      });
      ws.on('open', () => {
        ws.send(Buffer.from([0x01, 0x02])); // binary -> UNSUPPORTED_FORMAT (1)
        ws.send('not-json'); // malformed -> INVALID_JSON (2)
        ws.send(JSON.stringify({ type: 'ball', runs: 6 })); // spoof -> READ_ONLY_CHANNEL (3)
        ws.send(JSON.stringify({ type: 'admin', action: 'stop' })); // spoof -> READ_ONLY_CHANNEL (4)
        ws.send(JSON.stringify({ type: 'leaderboard', leaderboard: [] })); // spoof -> READ_ONLY_CHANNEL (5 -> close 1008)
      });
      ws.on('close', (code) => resolve({ errors, closeCode: code }));
    });

    assert.equal(result.closeCode, 1008);
    assert.deepEqual(result.errors, [
      'UNSUPPORTED_FORMAT',
      'INVALID_JSON',
      'READ_ONLY_CHANNEL',
      'READ_ONLY_CHANNEL',
      'READ_ONLY_CHANNEL',
    ]);
  } finally {
    await h.cleanup();
  }
});
