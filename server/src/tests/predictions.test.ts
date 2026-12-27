import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app';
import { IBall } from '../models/Ball';
import { IMatch, MatchStatus } from '../models/Match';
import { IPrediction } from '../models/Prediction';
import { IUser } from '../models/User';
import { AuthService } from '../services/authService';
import { BallSimulatorService } from '../services/ballSimulator';
import { MatchRepository } from '../services/matchRepository';
import { MatchService } from '../services/matchService';
import {
  CreatePredictionInput,
  LeaderboardAggregateRow,
  PredictionRepository,
} from '../services/predictionRepository';
import { calculateOverRuns, scorePredictionBucket } from '../services/predictionScoring';
import { PredictionService } from '../services/predictionService';
import { DeliveryOutcome } from '../services/scoringEngine';
import { SimulatorRepository } from '../services/simulatorRepository';
import { CreateUserInput, UserRepository } from '../services/userRepository';
import { MatchWebSocketHub } from '../services/wsHub';
import { AppError } from '../utils/errors';

class TestUserStore implements UserRepository {
  users: IUser[] = [];
  private seq = 1;

  async findByEmail(email: string, includePassword = false): Promise<IUser | null> {
    const found = this.users.find((u) => u.email === email.trim().toLowerCase());
    if (!found) return null;
    return includePassword ? { ...found } : { ...found, password: '' };
  }

  async findById(id: string): Promise<IUser | null> {
    const found = this.users.find((u) => u.id === id);
    return found ? { ...found, password: '' } : null;
  }

  async create(input: CreateUserInput): Promise<IUser> {
    const user: IUser = {
      id: `user-${this.seq++}`,
      name: input.name,
      email: input.email.trim().toLowerCase(),
      password: input.password,
      role: input.role,
      totalPoints: 0,
      createdAt: new Date(),
    };
    this.users.push(user);
    return { ...user };
  }

  async countAll(): Promise<number> {
    return this.users.length;
  }
}

class TestMatchStore implements SimulatorRepository, MatchRepository {
  matches = new Map<string, IMatch>();
  balls: IBall[] = [];

  async getMatch(matchId: string): Promise<IMatch | null> {
    const found = this.matches.get(matchId);
    return found ? structuredClone(found) : null;
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    const copy = structuredClone(match);
    this.matches.set(match.matchId, copy);
    return structuredClone(copy);
  }

  async getMaxSeq(matchId: string): Promise<number> {
    return this.balls.reduce((max, b) => (b.matchId === matchId && b.seq > max ? b.seq : max), 0);
  }

  async saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }> {
    this.balls.push(structuredClone(ball));
    this.matches.set(match.matchId, structuredClone(match));
    return { match: structuredClone(match), ball: structuredClone(ball) };
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const archivedMatchId = `demo-history-${existingMatch.cycleNumber ?? 1}-${Date.now()}`;
    this.matches.set(archivedMatchId, { ...structuredClone(existingMatch), matchId: archivedMatchId });
    this.matches.delete(existingMatch.matchId);
    return { archivedMatchId, newMatch: await this.createMatch(nextMatch) };
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async findAll(status?: MatchStatus): Promise<IMatch[]> {
    return Array.from(this.matches.values())
      .filter((m) => !status || m.status === status)
      .map((m) => structuredClone(m));
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    return this.getMatch(matchId);
  }

  async findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.getBallsSince(matchId, sinceSeq);
  }
}

class TestPredictionStore implements PredictionRepository {
  predictions: IPrediction[] = [];
  private seq = 1;

  constructor(private readonly userStore: TestUserStore) {}

  async create(input: CreatePredictionInput): Promise<IPrediction> {
    const dup = this.predictions.some(
      (p) =>
        p.userId === input.userId &&
        p.matchId === input.matchId &&
        p.innings === input.innings &&
        p.over === input.over
    );
    if (dup) {
      throw new AppError('Duplicate prediction.', 409, 'DUPLICATE_PREDICTION');
    }

    const pred: IPrediction = {
      id: `pred-${this.seq++}`,
      userId: input.userId,
      matchId: input.matchId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      points: 0,
      status: 'open',
      createdAt: new Date(),
    };
    this.predictions.push(pred);
    return structuredClone(pred);
  }

  async findByUserAndMatch(userId: string, matchId: string): Promise<IPrediction[]> {
    return this.predictions
      .filter((p) => p.userId === userId && p.matchId === matchId)
      .map((p) => structuredClone(p));
  }

  async findByMatchAndOver(
    matchId: string,
    innings: number,
    over: number
  ): Promise<IPrediction[]> {
    return this.predictions
      .filter((p) => p.matchId === matchId && p.innings === innings && p.over === over)
      .map((p) => structuredClone(p));
  }

  async lockOpenPredictions(matchId: string, innings: number, over: number): Promise<number> {
    let count = 0;
    for (const p of this.predictions) {
      if (p.matchId === matchId && p.innings === innings && p.over === over && p.status === 'open') {
        p.status = 'locked';
        count += 1;
      }
    }
    return count;
  }

  async markScoredOnce(
    predictionId: string,
    points: number,
    actualRuns: number,
    scoredAt: Date
  ): Promise<IPrediction | null> {
    const found = this.predictions.find((p) => p.id === predictionId);
    if (!found || found.status === 'scored') {
      return null;
    }
    found.status = 'scored';
    found.points = points;
    found.actualRuns = actualRuns;
    found.scoredAt = scoredAt;
    return structuredClone(found);
  }

  async incrementUserTotalPoints(userId: string, deltaPoints: number): Promise<void> {
    const user = this.userStore.users.find((u) => u.id === userId);
    if (user) user.totalPoints += deltaPoints;
  }

  async getLeaderboardForMatch(matchId: string): Promise<LeaderboardAggregateRow[]> {
    const map = new Map<string, LeaderboardAggregateRow>();
    for (const p of this.predictions) {
      if (p.matchId !== matchId) continue;
      let row = map.get(p.userId);
      if (!row) {
        const user = this.userStore.users.find((u) => u.id === p.userId);
        row = {
          userId: p.userId,
          name: user?.name ?? 'Fan',
          ...(user?.avatar ? { avatar: user.avatar } : {}),
          totalPoints: 0,
          correctPredictions: 0,
          totalPredictions: 0,
        };
        map.set(p.userId, row);
      }
      row.totalPredictions += 1;
      if (p.status === 'scored') {
        row.totalPoints += p.points;
        if (p.points === 10) row.correctPredictions += 1;
      }
    }
    return Array.from(map.values());
  }

  async archiveMatchPredictions(fromMatchId: string, toMatchId: string): Promise<void> {
    for (const p of this.predictions) {
      if (p.matchId === fromMatchId) p.matchId = toMatchId;
    }
  }
}

test('prediction scoring engine handles exact (10), adjacent (3), miss (0), extras, and wickets', () => {
  assert.deepEqual(scorePredictionBucket('6-10', 8), { actualBucket: '6-10', points: 10, isCorrect: true });
  assert.deepEqual(scorePredictionBucket('0-5', 8), { actualBucket: '6-10', points: 3, isCorrect: false });
  assert.deepEqual(scorePredictionBucket('11+', 8), { actualBucket: '6-10', points: 3, isCorrect: false });
  assert.deepEqual(scorePredictionBucket('0-5', 14), { actualBucket: '11+', points: 0, isCorrect: false });
  assert.deepEqual(scorePredictionBucket('11+', 3), { actualBucket: '0-5', points: 0, isCorrect: false });

  // Over runs include batter runs + extras (wides/no-balls), wickets add 0 runs
  const runs = calculateOverRuns([
    { matchId: 'demo', seq: 1, innings: 1, over: 0, ball: 1, batter: 'A', bowler: 'B', runs: 2, extras: 0, wickets: 0, commentary: '', createdAt: new Date() },
    { matchId: 'demo', seq: 2, innings: 1, over: 0, ball: 2, batter: 'A', bowler: 'B', runs: 0, extras: 1, extraType: 'wide', isLegal: false, wickets: 0, commentary: '', createdAt: new Date() },
    { matchId: 'demo', seq: 3, innings: 1, over: 0, ball: 2, batter: 'A', bowler: 'B', runs: 4, extras: 1, extraType: 'no-ball', isLegal: false, wickets: 0, commentary: '', createdAt: new Date() },
    { matchId: 'demo', seq: 4, innings: 1, over: 0, ball: 2, batter: 'A', bowler: 'B', runs: 0, extras: 0, wickets: 1, commentary: '', createdAt: new Date() },
  ]);
  assert.equal(runs, 8); // 2 + 1 + 4 + 1 + 0
});

test('complete prediction & live leaderboard workflow (all 10 required scenarios)', async () => {
  const userStore = new TestUserStore();
  const matchStore = new TestMatchStore();
  const predStore = new TestPredictionStore(userStore);

  const authService = new AuthService(userStore);
  const matchService = new MatchService(matchStore);
  const predictionService = new PredictionService(predStore, matchStore);

  // Over 1 deliveries: 1 + 1 + 2 + 1 (wide) + 2 + 1 + 0 = 8 runs total (bucket: 6-10)
  const over1Plan: DeliveryOutcome[] = [
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: '1 run.' },
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: '1 run.' },
    { runs: 2, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: '2 runs.' },
    { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wickets: 0, commentary: 'Wide (+1).' },
    { runs: 2, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: '2 runs.' },
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: '1 run.' },
    { runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 1, dismissalType: 'caught', commentary: 'Wicket!' },
  ];
  let ballIdx = 0;
  const simulator = new BallSimulatorService({
    repository: matchStore,
    tickIntervalMs: 5000,
    predictionService,
    deliveryPicker: () => over1Plan[ballIdx++] ?? { runs: 4, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'FOUR!' },
  });
  await simulator.ensureDemoMatch();

  const app = createApp({ authService, matchService, ballSimulator: simulator, predictionService });
  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub({ server, matchRepository: matchStore, simulator });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsEvents: Array<{ type: string; actualRuns?: number; leaderboard?: unknown[] }> = [];

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
  ws.on('message', (data) => {
    wsEvents.push(JSON.parse(data.toString('utf8')) as { type: string; actualRuns?: number; leaderboard?: unknown[] });
  });
  await new Promise<void>((r) => ws.once('open', () => r()));

  try {
    const fanA = await authService.signup({ name: 'Aarav', email: 'aarav@example.com', password: 'Password123' });
    const fanB = await authService.signup({ name: 'Bhavna', email: 'bhavna@example.com', password: 'Password123' });
    const fanC = await authService.signup({ name: 'Chloe', email: 'chloe@example.com', password: 'Password123' });
    const fanD = await authService.signup({ name: 'Dev', email: 'dev@example.com', password: 'Password123' });
    await authService.provisionAdmin({ name: 'Admin', email: 'admin@example.com', password: 'AdminPassword123' });
    const admin = await authService.login({ email: 'admin@example.com', password: 'AdminPassword123' });

    // Unauthenticated rejected (401) & admin rejected (403)
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
      })).status,
      401
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
      })).status,
      403
    );

    // Scenario 1 & 10: Multiple fans submit valid predictions for Over 1 independently
    // Also verify client-supplied `points: 999` is completely ignored!
    const pA = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanA.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10', points: 999 }),
    });
    assert.equal(pA.status, 201);
    const pABody = (await pA.json()) as { prediction: IPrediction };
    assert.equal(pABody.prediction.points, 0);
    assert.equal(pABody.prediction.status, 'open');

    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanB.token}` },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
      })).status,
      201
    );

    // Fan C predicts 0-5 for Over 1, then we'll test non-adjacent miss (0 pts) on Over 2 (which scores 24 runs -> 11+)!
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanC.token}` },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
      })).status,
      201
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanD.token}` },
        body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
      })).status,
      201
    );

    // Scenario 2: Duplicate prediction rejected with 409
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanA.token}` },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
      })).status,
      409
    );

    // Bowl first ball of Over 1 -> Scenario 4: predictions lock automatically
    await simulator.stepOnce();
    const afterBall1 = await predStore.findByMatchAndOver('demo', 1, 1);
    assert.ok(afterBall1.every((p) => p.status === 'locked'));

    // Scenario 3: Trying to predict Over 1 after it started -> rejected (409)
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanD.token}` },
        body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
      })).status,
      409
    );

    // Finish Over 1 (6 more deliveries including wide + wicket = 8 total runs)
    for (let i = 0; i < 6; i++) {
      await simulator.stepOnce();
    }

    // Scenarios 5, 6, 8: Aarav (6-10 exact) = 10, Bhavna (0-5 adjacent) = 3, Chloe (11+ adjacent) = 3
    const scoredOver1 = await predStore.findByMatchAndOver('demo', 1, 1);
    assert.equal(scoredOver1.find((p) => p.userId === fanA.user.id)?.points, 10);
    assert.equal(scoredOver1.find((p) => p.userId === fanB.user.id)?.points, 3);
    assert.equal(scoredOver1.find((p) => p.userId === fanC.user.id)?.points, 3);
    assert.equal(scoredOver1.every((p) => p.status === 'scored' && p.actualRuns === 8), true);

    // Scenario 8: Calling scoreCompletedOver again must NOT award points twice!
    const rerun = await predictionService.scoreCompletedOver('demo', 1, 1);
    assert.equal(rerun.scoredCount, 0);
    assert.equal(userStore.users.find((u) => u.id === fanA.user.id)?.totalPoints, 10);
    assert.equal(userStore.users.find((u) => u.id === fanB.user.id)?.totalPoints, 3);

    // Complete Over 2 (6 balls × 4 runs = 24 runs -> bucket 11+). Dev predicted 0-5 -> Scenario 7: 0 pts
    for (let i = 0; i < 6; i++) {
      await simulator.stepOnce();
    }
    const scoredOver2 = await predStore.findByMatchAndOver('demo', 1, 2);
    assert.equal(scoredOver2.find((p) => p.userId === fanD.user.id)?.points, 0);
    assert.equal(scoredOver2.find((p) => p.userId === fanD.user.id)?.actualRuns, 24);

    // Scenario 9: Verify deterministic leaderboard sorting via API
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lbBody = (await lbRes.json()) as {
      leaderboard: Array<{ rank: number; name: string; totalPoints: number; correctPredictions: number; accuracyPercent: number }>;
    };
    assert.deepEqual(
      lbBody.leaderboard.map((e) => ({ rank: e.rank, name: e.name, pts: e.totalPoints, correct: e.correctPredictions })),
      [
        { rank: 1, name: 'Aarav', pts: 10, correct: 1 },
        { rank: 2, name: 'Bhavna', pts: 3, correct: 0 },
        { rank: 3, name: 'Chloe', pts: 3, correct: 0 },
        { rank: 4, name: 'Dev', pts: 0, correct: 0 },
      ]
    );

    // Verify user profile stats endpoint (/predictions/me)
    const mePredRes = await fetch(`${baseUrl}/api/matches/demo/predictions/me`, {
      headers: { Authorization: `Bearer ${fanA.token}` },
    });
    assert.equal(mePredRes.status, 200);
    const mePredBody = (await mePredRes.json()) as {
      stats: { totalPoints: number; totalPredictions: number; correctPredictions: number; rank: number };
    };
    assert.equal(mePredBody.stats.totalPoints, 10);
    assert.equal(mePredBody.stats.totalPredictions, 1);
    assert.equal(mePredBody.stats.correctPredictions, 1);
    assert.equal(mePredBody.stats.rank, 1);

    // Verify WebSocket broadcast leaderboard event arrived
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(wsEvents.some((e) => e.type === 'predictions_locked'));
    assert.ok(wsEvents.some((e) => e.type === 'leaderboard' && e.actualRuns === 8));
  } finally {
    ws.close();
    await wsHub.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
