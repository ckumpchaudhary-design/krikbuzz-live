import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app';
import { CommentarySource, IBall } from '../models/Ball';
import { IInningsSummary } from '../models/InningsSummary';
import { IMatch, MatchStatus } from '../models/Match';
import {
  AiCommentaryService,
  CommentaryEventPayload,
  InningsSummaryEventPayload,
} from '../services/aiCommentaryService';
import { AiRepository, SaveInningsSummaryInput } from '../services/aiRepository';
import { BallSimulatorService } from '../services/ballSimulator';
import {
  GeminiClientError,
  GeminiGenerateRequest,
  GeminiGenerateResult,
  GeminiTextGenerator,
} from '../services/geminiClient';
import {
  buildInningsSummaryFacts,
  buildVerifiedMatchFacts,
  NO_DATA_ANSWER,
} from '../services/matchFacts';
import { MatchRepository } from '../services/matchRepository';
import { MatchService } from '../services/matchService';
import { createInitialDemoMatch } from '../services/scoringEngine';
import { SimulatorRepository } from '../services/simulatorRepository';
import { MatchWebSocketHub } from '../services/wsHub';

class InMemoryAiMatchStore implements MatchRepository, SimulatorRepository, AiRepository {
  matches = new Map<string, IMatch>();
  balls: IBall[] = [];
  summaries: IInningsSummary[] = [];

  async findAll(status?: MatchStatus): Promise<IMatch[]> {
    return Array.from(this.matches.values()).filter((m) => !status || m.status === status);
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    const found = this.matches.get(matchId);
    return found ? structuredClone(found) : null;
  }

  async findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async getMatch(matchId: string): Promise<IMatch | null> {
    return this.findByMatchId(matchId);
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    this.matches.set(match.matchId, structuredClone(match));
    return structuredClone(match);
  }

  async getMaxSeq(matchId: string): Promise<number> {
    const matchBalls = this.balls.filter((b) => b.matchId === matchId);
    return matchBalls.length === 0 ? 0 : Math.max(...matchBalls.map((b) => b.seq));
  }

  async saveMatchAndBall(match: IMatch, ball: IBall): Promise<{ match: IMatch; ball: IBall }> {
    this.matches.set(match.matchId, structuredClone(match));
    this.balls.push(structuredClone(ball));
    return { match: structuredClone(match), ball: structuredClone(ball) };
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const archivedMatchId = `demo-archive-${Date.now()}`;
    this.matches.set(archivedMatchId, { ...structuredClone(existingMatch), matchId: archivedMatchId });
    this.matches.set(nextMatch.matchId, structuredClone(nextMatch));
    return { archivedMatchId, newMatch: structuredClone(nextMatch) };
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.findBallsSince(matchId, sinceSeq);
  }

  async getBall(matchId: string, seq: number): Promise<IBall | null> {
    const found = this.balls.find((b) => b.matchId === matchId && b.seq === seq);
    return found ? structuredClone(found) : null;
  }

  async saveBallCommentaryOnce(
    matchId: string,
    seq: number,
    aiCommentary: string,
    source: Exclude<CommentarySource, 'pending'>,
    generatedAt: Date
  ): Promise<IBall | null> {
    const target = this.balls.find((b) => b.matchId === matchId && b.seq === seq);
    if (!target) return null;
    if (target.commentarySource === 'ai' || target.commentarySource === 'fallback') {
      return null;
    }
    target.aiCommentary = aiCommentary;
    target.commentarySource = source;
    target.commentaryGeneratedAt = generatedAt;
    return structuredClone(target);
  }

  async getAllBallsForMatch(matchId: string): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async getBallsForInnings(matchId: string, innings: number): Promise<IBall[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.innings === innings)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async getInningsSummary(matchId: string, innings: number): Promise<IInningsSummary | null> {
    const found = this.summaries.find((s) => s.matchId === matchId && s.innings === innings);
    return found ? structuredClone(found) : null;
  }

  async getInningsSummariesByMatch(matchId: string): Promise<IInningsSummary[]> {
    return this.summaries
      .filter((s) => s.matchId === matchId)
      .sort((a, b) => a.innings - b.innings)
      .map((s) => structuredClone(s));
  }

  async saveInningsSummaryOnce(input: SaveInningsSummaryInput): Promise<IInningsSummary | null> {
    const exists = this.summaries.some(
      (s) => s.matchId === input.matchId && s.innings === input.innings
    );
    if (exists) return null;
    const saved: IInningsSummary = {
      ...input,
      createdAt: input.createdAt ?? new Date(),
    };
    this.summaries.push(structuredClone(saved));
    return structuredClone(saved);
  }
}

class StubGeminiClient implements GeminiTextGenerator {
  calls: GeminiGenerateRequest[] = [];
  handler: (req: GeminiGenerateRequest) => Promise<GeminiGenerateResult>;

  constructor(handler: (req: GeminiGenerateRequest) => Promise<GeminiGenerateResult>) {
    this.handler = handler;
  }

  async generate(request: GeminiGenerateRequest): Promise<GeminiGenerateResult> {
    this.calls.push(request);
    return this.handler(request);
  }
}

function waitForEvent<T>(
  emitter: { once: (ev: string, fn: (arg: T) => void) => void },
  eventName: string,
  timeoutMs = 3000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${eventName}`)), timeoutMs);
    emitter.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

test('verified match facts compute top scorer, run rate, wickets, extras, and last over accurately', () => {
  const match: IMatch = {
    ...createInitialDemoMatch(1),
    innings: 1,
    runs: 21,
    wickets: 1,
    legalBalls: 6,
    runRate: 21,
    striker: 'Suryakumar Yadav',
    nonStriker: 'Shubman Gill',
    currentBowler: 'Josh Hazlewood',
    lastSeq: 7,
  };

  const balls: IBall[] = [
    { matchId: 'demo', seq: 1, innings: 1, over: 0, ball: 1, batter: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runs: 4, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'four', createdAt: new Date() },
    { matchId: 'demo', seq: 2, innings: 1, over: 0, ball: 2, batter: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runs: 0, extras: 1, extraType: 'wide', isLegal: false, wickets: 0, commentary: 'wide', createdAt: new Date() },
    { matchId: 'demo', seq: 3, innings: 1, over: 0, ball: 2, batter: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runs: 6, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'six', createdAt: new Date() },
    { matchId: 'demo', seq: 4, innings: 1, over: 0, ball: 3, batter: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'one', createdAt: new Date() },
    { matchId: 'demo', seq: 5, innings: 1, over: 0, ball: 4, batter: 'Shubman Gill', bowler: 'Mitchell Starc', runs: 2, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'two', createdAt: new Date() },
    { matchId: 'demo', seq: 6, innings: 1, over: 0, ball: 5, batter: 'Shubman Gill', bowler: 'Mitchell Starc', runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 1, dismissalType: 'bowled', commentary: 'out', createdAt: new Date() },
    { matchId: 'demo', seq: 7, innings: 1, over: 0, ball: 6, batter: 'Suryakumar Yadav', bowler: 'Mitchell Starc', runs: 4, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'four', createdAt: new Date() },
  ];

  // Wait — total runs = 4 + 1 + 6 + 1 + 2 + 0 + 4 = 18
  match.runs = 18;
  match.runRate = 18;

  const facts = buildVerifiedMatchFacts(match, balls);
  assert.equal(facts.topScorer?.name, 'Yashasvi Jaiswal');
  assert.equal(facts.topScorer?.runs, 11);
  // Wide must NOT count as ball faced
  assert.equal(facts.topScorer?.balls, 3);
  assert.equal(facts.wicketsFallen.currentInnings, 1);
  assert.equal(facts.wicketsFallen.matchTotal, 1);
  assert.equal(facts.currentScore.runRate, 18);
  assert.equal(facts.currentScore.completedOvers, 1);
  assert.equal(facts.extras.total, 1);
  assert.equal(facts.extras.wides, 1);
  assert.equal(facts.lastOver?.overNumber, 1);
  assert.equal(facts.lastOver?.runs, 18);
  assert.equal(facts.lastOver?.wickets, 1);

  const innFacts = buildInningsSummaryFacts(match, 1, balls);
  assert.equal(innFacts.runs, 18);
  assert.equal(innFacts.wickets, 1);
  assert.equal(innFacts.fours, 2);
  assert.equal(innFacts.sixes, 1);
});

test('ball commentary generates once, stores in store, prevents duplicates, and falls back without blocking simulator', async () => {
  const store = new InMemoryAiMatchStore();
  let failCommentary = false;
  const gemini = new StubGeminiClient(async (req) => {
    if (failCommentary) {
      throw new GeminiClientError('rate_limited', '429 RESOURCE_EXHAUSTED', 429);
    }
    const parsed = JSON.parse(req.input.replace('DELIVERY_DATA:\n', '')) as IBall;
    return {
      text: `Crisp ${parsed.runs} run shot by ${parsed.batter} off ${parsed.bowler}!`,
      model: req.model,
    };
  });

  const aiService = new AiCommentaryService({
    aiRepository: store,
    matchRepository: store,
    geminiClient: gemini,
    commentaryModel: 'gemini-helium',
  });

  const simulator = new BallSimulatorService({
    repository: store,
    aiCommentaryService: aiService,
    deliveryPicker: () => ({
      runs: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: 'Default four',
    }),
  });

  // 1) Normal AI commentary generation triggered asynchronously by simulator stepOnce
  const commentaryPromise = waitForEvent<CommentaryEventPayload>(aiService, 'commentary');
  const step1 = await simulator.stepOnce();
  assert.equal(step1.action, 'ball');
  assert.equal(step1.match.runs, 4);

  const ev1 = await commentaryPromise;
  assert.equal(ev1.matchId, 'demo');
  assert.equal(ev1.seq, 1);
  assert.equal(ev1.source, 'ai');
  assert.match(ev1.commentary, /4 run shot/);

  const savedBall1 = await store.getBall('demo', 1);
  assert.equal(savedBall1?.commentarySource, 'ai');
  assert.equal(savedBall1?.aiCommentary, ev1.commentary);
  assert.ok(savedBall1?.commentaryGeneratedAt instanceof Date);

  // 2) Duplicate commentary prevention: calling again must NOT invoke Gemini or emit
  const callsBefore = gemini.calls.length;
  const dupResult = await aiService.generateAndBroadcastBallCommentary(savedBall1!);
  assert.equal(dupResult, null);
  assert.equal(gemini.calls.length, callsBefore);

  // 3) Commentary failure must NOT block scoring and must store neutral fallback
  failCommentary = true;
  const fallbackPromise = waitForEvent<CommentaryEventPayload>(aiService, 'commentary');
  const step2 = await simulator.stepOnce();
  assert.equal(step2.action, 'ball');
  assert.equal(step2.match.runs, 8);
  assert.equal(step2.match.lastSeq, 2);

  const ev2 = await fallbackPromise;
  assert.equal(ev2.seq, 2);
  assert.equal(ev2.source, 'fallback');
  assert.match(ev2.commentary, /Over 0\.2: Four!/);

  const savedBall2 = await store.getBall('demo', 2);
  assert.equal(savedBall2?.commentarySource, 'fallback');
});

test('innings summary generates with 3 highlights, prevents duplicates, and falls back when Gemini fails', async () => {
  const store = new InMemoryAiMatchStore();
  const match: IMatch = {
    ...createInitialDemoMatch(1),
    oversLimit: 1,
    runs: 10,
    wickets: 0,
    legalBalls: 6,
    runRate: 10,
    innings: 2,
    firstInnings: {
      battingTeam: 'India',
      runs: 10,
      wickets: 0,
      legalBalls: 6,
      overs: '1.0',
    },
  };
  await store.createMatch(match);
  store.balls.push({
    matchId: 'demo',
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    batter: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    runs: 10,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    wickets: 0,
    commentary: '10',
    createdAt: new Date(),
  });

  const gemini = new StubGeminiClient(async (req) => ({
    text: JSON.stringify({
      summary: 'India posted 10/0 in 1.0 overs against Australia.',
      highlights: [
        'Yashasvi Jaiswal top scored with 10 runs.',
        'Zero wickets lost across the innings.',
        'Scoring rate finished at 10.00 runs per over.',
      ],
    }),
    model: req.model,
  }));

  const aiService = new AiCommentaryService({
    aiRepository: store,
    matchRepository: store,
    geminiClient: gemini,
    summaryModel: 'gemini-helium',
  });

  const emittedPromise = waitForEvent<InningsSummaryEventPayload>(aiService, 'inningsSummary');
  const first = await aiService.generateAndBroadcastInningsSummary(match, 1);
  assert.ok(first);
  assert.equal(first.source, 'ai');
  assert.equal(first.highlights.length, 3);
  const emitted = await emittedPromise;
  assert.equal(emitted.innings, 1);
  assert.equal(emitted.highlights.length, 3);

  // Duplicate prevention
  const callCount = gemini.calls.length;
  const dup = await aiService.generateAndBroadcastInningsSummary(match, 1);
  assert.equal(dup, null);
  assert.equal(gemini.calls.length, callCount);

  // Fallback on Gemini outage for innings 2
  gemini.handler = async () => {
    throw new GeminiClientError('missing_key', 'GEMINI_API_KEY missing', 503);
  };
  const fallbackSummary = await aiService.generateAndBroadcastInningsSummary(match, 2);
  assert.ok(fallbackSummary);
  assert.equal(fallbackSummary.source, 'fallback');
  assert.equal(fallbackSummary.highlights.length, 3);
});

test('POST /api/matches/:id/ask, unknown fallback, error handling, and WebSocket commentary/innings_summary events', async () => {
  const store = new InMemoryAiMatchStore();
  const demo = createInitialDemoMatch(1);
  demo.runs = 14;
  demo.wickets = 1;
  demo.legalBalls = 6;
  demo.runRate = 14;
  demo.lastSeq = 1;
  await store.createMatch(demo);
  store.balls.push({
    matchId: 'demo',
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    batter: 'Shubman Gill',
    bowler: 'Pat Cummins',
    runs: 6,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    wickets: 0,
    commentary: 'Six!',
    createdAt: new Date(),
  });

  let mode: 'score' | 'unknown' | 'rate_limit' | 'missing_key' | 'timeout' = 'score';
  const gemini = new StubGeminiClient(async (req) => {
    if (mode === 'rate_limit') {
      throw new GeminiClientError('rate_limited', '429 quota exceeded', 429);
    }
    if (mode === 'missing_key') {
      throw new GeminiClientError('missing_key', 'GEMINI_API_KEY not set', 503);
    }
    if (mode === 'timeout') {
      throw new GeminiClientError('timeout', 'timed out', 504);
    }
    if (mode === 'unknown') {
      return { text: NO_DATA_ANSWER, model: req.model };
    }
    if (req.input.startsWith('VERIFIED_MATCH_DATA:')) {
      assert.match(req.input, /"runs":14/);
      assert.match(req.input, /"Shubman Gill"/);
      return { text: 'India are 14/1 after 1.0 overs with a run rate of 14.', model: req.model };
    }
    if (req.input.startsWith('VERIFIED_INNINGS_DATA:')) {
      return {
        text: JSON.stringify({
          summary: 'India reached 14/1.',
          highlights: ['Six hit in over 1.', 'One wicket fell.', 'Run rate stood at 14.'],
        }),
        model: req.model,
      };
    }
    return { text: 'Shubman Gill drives for six!', model: req.model };
  });

  const aiService = new AiCommentaryService({
    aiRepository: store,
    matchRepository: store,
    geminiClient: gemini,
    askModel: 'gemini-helium',
    commentaryModel: 'gemini-helium',
    summaryModel: 'gemini-helium',
  });

  const simulator = new BallSimulatorService({
    repository: store,
    aiCommentaryService: aiService,
  });

  const app = createApp({
    matchService: new MatchService(store),
    ballSimulator: simulator,
    aiCommentaryService: aiService,
  });

  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub({
    server,
    matchRepository: store,
    simulator,
    aiCommentaryService: aiService,
    allowedOrigins: ['http://localhost:3000'],
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1) Validation error on empty question
    const emptyRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '   ' }),
    });
    assert.equal(emptyRes.status, 400);

    // 2) Verified score answer
    const scoreRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(scoreRes.status, 200);
    const scoreJson = (await scoreRes.json()) as { answer: string; matchId: string };
    assert.equal(scoreJson.matchId, 'demo');
    assert.match(scoreJson.answer, /14\/1/);

    // 3) Unknown question returns exact fallback sentence
    mode = 'unknown';
    const unknownRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the captain favorite food?' }),
    });
    assert.equal(unknownRes.status, 200);
    const unknownJson = (await unknownRes.json()) as { answer: string };
    assert.equal(unknownJson.answer, NO_DATA_ANSWER);

    // 4) Gemini error mappings
    mode = 'rate_limit';
    const rlRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Current score?' }),
    });
    assert.equal(rlRes.status, 429);

    mode = 'missing_key';
    const mkRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Current score?' }),
    });
    assert.equal(mkRes.status, 503);

    mode = 'timeout';
    const toRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Current score?' }),
    });
    assert.equal(toRes.status, 504);

    // 5) WebSocket delivery for commentary + innings_summary without disturbing ball seq recovery
    mode = 'score';
    const receivedEvents: Array<{ type: string; seq?: number; innings?: number; commentary?: string }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    ws.on('message', (data) => {
      receivedEvents.push(JSON.parse(data.toString('utf8')) as { type: string; seq?: number; innings?: number; commentary?: string });
    });

    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });

    // Wait briefly for initial replay + connected frame
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(receivedEvents.some((e) => e.type === 'ball' && e.seq === 1));
    assert.ok(receivedEvents.some((e) => e.type === 'connected'));

    await aiService.generateAndBroadcastBallCommentary(store.balls[0]);
    await aiService.generateAndBroadcastInningsSummary(demo, 1);

    await new Promise((r) => setTimeout(r, 120));
    const commEvent = receivedEvents.find((e) => e.type === 'commentary' && e.seq === 1);
    assert.ok(commEvent);
    assert.equal(commEvent.commentary, 'Shubman Gill drives for six!');

    const summaryEvent = receivedEvents.find((e) => e.type === 'innings_summary' && e.innings === 1);
    assert.ok(summaryEvent);

    // GET /api/matches/:id/summaries returns persisted summary
    const summariesRes = await fetch(`${baseUrl}/api/matches/demo/summaries`);
    assert.equal(summariesRes.status, 200);
    const summariesJson = (await summariesRes.json()) as { count: number; summaries: IInningsSummary[] };
    assert.equal(summariesJson.count, 1);
    assert.equal(summariesJson.summaries[0].highlights.length, 3);

    ws.close();
  } finally {
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
