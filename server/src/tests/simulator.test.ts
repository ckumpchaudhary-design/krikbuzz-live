import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../app';
import { IBall } from '../models/Ball';
import { IMatch, MatchStatus } from '../models/Match';
import { IUser } from '../models/User';
import { AuthService } from '../services/authService';
import { BallSimulatorService } from '../services/ballSimulator';
import { MatchRepository } from '../services/matchRepository';
import { MatchService } from '../services/matchService';
import {
  applyDelivery,
  createInitialDemoMatch,
  DEMO_MATCH_ID,
  DEMO_TEAM_A,
  DEMO_TEAM_B,
  DeliveryOutcome,
} from '../services/scoringEngine';
import { SimulatorRepository } from '../services/simulatorRepository';
import { CreateUserInput, UserRepository } from '../services/userRepository';
import { calculateRunRateFromLegalBalls, formatLegalBallsToOvers } from '../utils/runRate';

/**
 * Isolated in-memory repository mirroring MongoDB unique (matchId, seq) constraints
 * and match archiving — used ONLY inside automated tests.
 */
class TestMatchStore implements SimulatorRepository, MatchRepository {
  matches = new Map<string, IMatch>();
  balls: IBall[] = [];

  async getMatch(matchId: string): Promise<IMatch | null> {
    const found = this.matches.get(matchId);
    return found ? structuredClone(found) : null;
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    if (this.matches.has(match.matchId)) {
      throw new Error(`Duplicate matchId: ${match.matchId}`);
    }
    const copy = structuredClone(match);
    this.matches.set(match.matchId, copy);
    return structuredClone(copy);
  }

  async getMaxSeq(matchId: string): Promise<number> {
    let max = 0;
    for (const ball of this.balls) {
      if (ball.matchId === matchId && ball.seq > max) {
        max = ball.seq;
      }
    }
    return max;
  }

  async saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }> {
    const duplicate = this.balls.some(
      (existing) => existing.matchId === ball.matchId && existing.seq === ball.seq
    );
    if (duplicate) {
      throw new Error(`Duplicate (matchId, seq): (${ball.matchId}, ${ball.seq})`);
    }
    this.balls.push(structuredClone(ball));
    this.matches.set(match.matchId, structuredClone(match));
    return { match: structuredClone(match), ball: structuredClone(ball) };
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const archivedMatchId = `demo-history-${existingMatch.cycleNumber ?? 1}-${Date.now()}-${this.matches.size}`;
    for (const ball of this.balls) {
      if (ball.matchId === existingMatch.matchId) {
        ball.matchId = archivedMatchId;
      }
    }
    this.matches.set(archivedMatchId, {
      ...structuredClone(existingMatch),
      matchId: archivedMatchId,
      status: 'completed',
    });
    this.matches.delete(existingMatch.matchId);
    const created = await this.createMatch(nextMatch);
    return { archivedMatchId, newMatch: created };
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async findAll(status?: MatchStatus): Promise<IMatch[]> {
    const all = Array.from(this.matches.values());
    const filtered = status ? all.filter((m) => m.status === status) : all;
    return filtered.map((m) => structuredClone(m));
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    return this.getMatch(matchId);
  }

  async findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.getBallsSince(matchId, sinceSeq);
  }
}

class TestUserRepository implements UserRepository {
  private users: IUser[] = [];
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

test('scoring engine enforces legal balls, extras, overs formatting, and run rate', () => {
  let match = createInitialDemoMatch(1);
  assert.equal(match.matchId, DEMO_MATCH_ID);
  assert.equal(match.teamA, DEMO_TEAM_A);
  assert.equal(match.teamB, DEMO_TEAM_B);
  assert.equal(match.matchType, 'T20');
  assert.equal(match.status, 'live');
  assert.equal(match.innings, 1);
  assert.equal(match.oversLimit, 20);

  // Legal dot -> single -> four -> six -> wicket
  const outcomes: DeliveryOutcome[] = [
    { runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Dot.' },
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Single.' },
    { runs: 4, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Four!' },
    // Wide: does NOT advance legalBalls, adds 1 extra run
    { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wickets: 0, commentary: 'Wide.' },
    // No-ball with boundary off the bat: does NOT advance legalBalls, adds 5 total runs
    {
      runs: 4,
      extras: 1,
      extraType: 'no-ball',
      isLegal: false,
      wickets: 0,
      commentary: 'No-ball four!',
    },
    { runs: 6, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Six!' },
    {
      runs: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 1,
      dismissalType: 'caught',
      commentary: 'Wicket!',
    },
  ];

  const opener = match.striker;
  const seqs: number[] = [];

  for (const outcome of outcomes) {
    const res = applyDelivery(match, outcome);
    seqs.push(res.ball.seq);
    assert.ok(res.ball.ball >= 1 && res.ball.ball <= 6);
    match = res.updatedMatch;
  }

  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(match.runs, 17); // 0 + 1 + 4 + 1 + (4+1) + 6 + 0
  assert.equal(match.wickets, 1);
  assert.equal(match.legalBalls, 5); // wide and no-ball excluded
  assert.equal(formatLegalBallsToOvers(match.legalBalls), '0.5');
  assert.equal(match.runRate, calculateRunRateFromLegalBalls(17, 5));
  assert.notEqual(match.striker, opener);

  // Overs formatting spot checks
  assert.equal(formatLegalBallsToOvers(32), '5.2');
  assert.equal(formatLegalBallsToOvers(76), '12.4');
});

test('scoring engine handles innings transition (all out & 20 overs), win, and tie', () => {
  // All out at 10 wickets transitions from innings 1 to innings 2 with target = runs + 1
  let match = createInitialDemoMatch(1);
  for (let i = 0; i < 10; i++) {
    const step = applyDelivery(match, {
      runs: i === 0 ? 6 : 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 1,
      dismissalType: 'bowled',
      commentary: 'Out!',
    });
    match = step.updatedMatch;
    if (i === 9) {
      assert.equal(step.inningsTransitioned, true);
      assert.equal(match.innings, 2);
      assert.equal(match.battingTeam, 'Australia');
      assert.equal(match.bowlingTeam, 'India');
      assert.equal(match.target, 7);
      assert.equal(match.runs, 0);
      assert.equal(match.wickets, 0);
    }
  }

  // Exact chase win
  const chaseWin = applyDelivery(
    { ...match, runs: 6, legalBalls: 5 },
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Winning run!' }
  );
  assert.equal(chaseWin.matchCompleted, true);
  assert.equal(chaseWin.updatedMatch.status, 'completed');
  assert.equal(chaseWin.updatedMatch.winner, 'Australia');

  // Exact tie when innings 2 ends on target - 1
  const tieMatch = applyDelivery(
    { ...match, runs: 6, legalBalls: 119 },
    { runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Dot to tie!' }
  );
  assert.equal(tieMatch.matchCompleted, true);
  assert.equal(tieMatch.updatedMatch.winner, 'TIE');

  // Defending team wins when innings 2 ends below target - 1
  const defendWin = applyDelivery(
    { ...match, runs: 4, legalBalls: 119 },
    { runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Defended!' }
  );
  assert.equal(defendWin.matchCompleted, true);
  assert.equal(defendWin.updatedMatch.winner, 'India');
  assert.match(defendWin.updatedMatch.resultSummary ?? '', /2 runs/);

  // 20 overs completion in innings 1 transitions cleanly to innings 2
  const nearOverEnd = { ...createInitialDemoMatch(1), runs: 180, legalBalls: 119 };
  const inningsEnd = applyDelivery(nearOverEnd, {
    runs: 4,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    wickets: 0,
    commentary: 'Final ball four!',
  });
  assert.equal(inningsEnd.inningsTransitioned, true);
  assert.equal(inningsEnd.updatedMatch.innings, 2);
  assert.equal(inningsEnd.updatedMatch.target, 185);
});

test('ball simulator prevents duplicate loops, persists across restarts, archives history, and serves protected APIs', async () => {
  const store = new TestMatchStore();
  const emittedBalls: number[] = [];

  const sim1 = new BallSimulatorService({
    repository: store,
    tickIntervalMs: 80,
    completedPauseTicks: 0,
    deliveryPicker: () => ({
      runs: 2,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: 'Two runs driven cleanly.',
    }),
  });
  sim1.on('ball', (evt: { ball: IBall }) => emittedBalls.push(evt.ball.seq));

  // Calling start() twice must NOT spawn duplicate loops
  await Promise.all([sim1.start(), sim1.start()]);
  assert.equal(sim1.isRunning(), true);

  await new Promise<void>((resolve) => setTimeout(resolve, 290));
  sim1.stop();
  assert.equal(sim1.isRunning(), false);

  const countAfterRun1 = (await store.getBallsSince(DEMO_MATCH_ID, 0)).length;
  assert.ok(countAfterRun1 >= 2, `expected >= 2 deliveries, got ${countAfterRun1}`);

  // Simulate server restart with brand new BallSimulatorService instance over the same DB
  const sim2 = new BallSimulatorService({
    repository: store,
    tickIntervalMs: 3000,
    completedPauseTicks: 0,
    deliveryPicker: () => ({
      runs: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: 'Four after restart!',
    }),
  });

  const restored = await sim2.ensureDemoMatch();
  assert.equal(restored.runs, countAfterRun1 * 2);
  assert.equal(restored.lastSeq, countAfterRun1);

  const stepAfterRestart = await sim2.stepOnce();
  assert.equal(stepAfterRestart.ball?.seq, countAfterRun1 + 1);
  assert.equal(stepAfterRestart.match.runs, countAfterRun1 * 2 + 4);
  assert.ok(emittedBalls.length >= 2);

  // Verify HTTP routes + admin protection on POST /api/matches/demo/simulate
  const userRepo = new TestUserRepository();
  const authService = new AuthService(userRepo);
  const matchService = new MatchService(store);
  const app = createApp({ authService, matchService, ballSimulator: sim2 });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Public GET /api/matches/demo
    const matchRes = await fetch(`${baseUrl}/api/matches/demo`);
    assert.equal(matchRes.status, 200);
    const matchBody = (await matchRes.json()) as {
      match: { matchId: string; teamA: string; teamB: string; runs: number; overs: string; lastSeq: number };
    };
    assert.equal(matchBody.match.matchId, 'demo');
    assert.equal(matchBody.match.teamA, 'India');
    assert.equal(matchBody.match.teamB, 'Australia');
    assert.equal(matchBody.match.lastSeq, countAfterRun1 + 1);

    // Incremental GET /api/matches/demo/balls?since=<countAfterRun1>
    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=${countAfterRun1}`);
    assert.equal(ballsRes.status, 200);
    const ballsBody = (await ballsRes.json()) as { count: number; balls: IBall[]; lastSeq: number };
    assert.equal(ballsBody.count, 1);
    assert.equal(ballsBody.balls[0].seq, countAfterRun1 + 1);
    assert.equal(ballsBody.balls[0].runs, 4);

    // Unauthenticated POST /api/matches/demo/simulate -> 401
    const unauthRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(unauthRes.status, 401);

    // Sign up a fan -> 403 on simulate
    const fanSignup = await authService.signup({
      name: 'Cricket Fan',
      email: 'fan@example.com',
      password: 'FanPassword123',
    });
    const fanSimRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanSignup.token}`,
      },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(fanSimRes.status, 403);

    // Admin -> 200 on step and restart (archiving previous cycle)
    await authService.provisionAdmin({
      name: 'Sim Admin',
      email: 'sim-admin@example.com',
      password: 'AdminPassword123',
    });
    const adminLogin = await authService.login({
      email: 'sim-admin@example.com',
      password: 'AdminPassword123',
    });

    const adminStepRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(adminStepRes.status, 200);
    const adminStepBody = (await adminStepRes.json()) as { ball: IBall; match: { lastSeq: number } };
    assert.equal(adminStepBody.ball.seq, countAfterRun1 + 2);

    // Unsupported match ID -> 400
    const badMatchRes = await fetch(`${baseUrl}/api/matches/other-match/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(badMatchRes.status, 400);

    // Restart archives history without deleting past balls
    const adminRestartRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ action: 'restart' }),
    });
    assert.equal(adminRestartRes.status, 200);
    const restartBody = (await adminRestartRes.json()) as {
      archivedMatchId: string;
      match: { cycleNumber: number; runs: number; lastSeq: number };
    };
    assert.equal(restartBody.match.cycleNumber, 2);
    assert.equal(restartBody.match.runs, 0);
    assert.equal(restartBody.match.lastSeq, 0);
    assert.ok(store.matches.has(restartBody.archivedMatchId));
    assert.equal(
      (await store.getBallsSince(restartBody.archivedMatchId, 0)).length,
      countAfterRun1 + 2
    );
  } finally {
    sim2.stop();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});
