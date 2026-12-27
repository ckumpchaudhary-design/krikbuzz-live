import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { IBall } from '../models/Ball';
import { IMatch, MatchStatus } from '../models/Match';
import { BallSimulatorService } from '../services/ballSimulator';
import { MatchRepository } from '../services/matchRepository';
import { InMemoryEventBridge } from '../services/redisBridge';
import { createInitialDemoMatch, DEMO_MATCH_ID, DeliveryOutcome } from '../services/scoringEngine';
import { SimulatorRepository } from '../services/simulatorRepository';
import { MatchWebSocketHub, WsBallMessage, WsConnectedMessage } from '../services/wsHub';

/**
 * Isolated in-memory repository used ONLY in automated WebSocket tests.
 */
class TestWsStore implements SimulatorRepository, MatchRepository {
  matches = new Map<string, IMatch>();
  balls: IBall[] = [];
  private replayDelayMs = 0;

  setReplayDelay(ms: number): void {
    this.replayDelayMs = ms;
  }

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
    const dup = this.balls.some((b) => b.matchId === ball.matchId && b.seq === ball.seq);
    if (dup) throw new Error(`Duplicate (matchId, seq): (${ball.matchId}, ${ball.seq})`);
    this.balls.push(structuredClone(ball));
    this.matches.set(match.matchId, structuredClone(match));
    return { match: structuredClone(match), ball: structuredClone(ball) };
  }

  async archiveAndCreateDemoMatch(
    existingMatch: IMatch,
    nextMatch: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const archivedMatchId = `demo-history-${existingMatch.cycleNumber ?? 1}-${Date.now()}`;
    for (const ball of this.balls) {
      if (ball.matchId === existingMatch.matchId) ball.matchId = archivedMatchId;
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
    if (this.replayDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.replayDelayMs));
    }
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

interface RecordedClient {
  ws: WebSocket;
  balls: WsBallMessage[];
  connected: WsConnectedMessage | null;
  errors: Array<{ code?: string; type: string }>;
  raw: unknown[];
}

function connectClient(url: string): Promise<RecordedClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const rec: RecordedClient = { ws, balls: [], connected: null, errors: [], raw: [] };
    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
      rec.raw.push(parsed);
      if (parsed.type === 'ball') {
        rec.balls.push(parsed as unknown as WsBallMessage);
      } else if (parsed.type === 'connected') {
        rec.connected = parsed as unknown as WsConnectedMessage;
      } else if (parsed.type === 'error') {
        rec.errors.push(parsed as { code?: string; type: string });
      }
    });
    ws.once('open', () => resolve(rec));
    ws.once('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

function makeFixedPicker(outcomes: DeliveryOutcome[]) {
  let idx = 0;
  return (): DeliveryOutcome => {
    const item = outcomes[idx % outcomes.length];
    idx += 1;
    return item;
  };
}

test('WebSocket broadcasts to 10 & 50 clients, recovers missed balls without duplicates, isolates rooms, and validates input', async () => {
  const store = new TestWsStore();
  const picker = makeFixedPicker([
    { runs: 4, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'FOUR! Crisp drive.' },
    { runs: 1, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'Single taken.' },
    { runs: 6, extras: 0, extraType: 'none', isLegal: true, wickets: 0, commentary: 'SIX! Huge hit.' },
    { runs: 0, extras: 0, extraType: 'none', isLegal: true, wickets: 1, dismissalType: 'caught', commentary: 'WICKET!' },
    { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wickets: 0, commentary: 'Wide ball.' },
  ]);

  const simulator = new BallSimulatorService({
    repository: store,
    tickIntervalMs: 5000,
    deliveryPicker: picker,
  });
  await simulator.ensureDemoMatch();

  // Also seed a second match room to test match isolation
  await store.createMatch({
    ...createInitialDemoMatch(1),
    matchId: 'other-match',
    teamA: 'England',
    teamB: 'Pakistan',
  });

  const server = http.createServer();
  const hub = new MatchWebSocketHub({
    server,
    matchRepository: store,
    simulator,
    path: '/ws',
    maxConnections: 120,
    maxConnectionsPerIp: 100,
    heartbeatMs: 15_000,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const wsBase = `ws://127.0.0.1:${port}/ws`;

  const openClients: RecordedClient[] = [];

  try {
    // A. Connect 10 clients to the same match (`demo`)
    const clients10 = await Promise.all(
      Array.from({ length: 10 }, () => connectClient(`${wsBase}?matchId=demo&since=0`))
    );
    openClients.push(...clients10);
    await waitFor(() => clients10.every((c) => c.connected !== null), 3000, '10 clients connected');

    // Also connect a watcher on `other-match` (must NOT receive `demo` balls)
    const otherClient = await connectClient(`${wsBase}?matchId=other-match&since=0`);
    openClients.push(otherClient);
    await waitFor(() => otherClient.connected !== null, 3000, 'other-match connected');

    // B & C. Generate one new ball and verify all 10 clients receive identical event format
    const step1 = await simulator.stepOnce();
    assert.equal(step1.ball?.seq, 1);

    await waitFor(() => clients10.every((c) => c.balls.length === 1), 3000, 'ball 1 broadcast to 10 clients');
    for (const c of clients10) {
      const b = c.balls[0];
      assert.equal(b.type, 'ball');
      assert.equal(b.seq, 1);
      assert.equal(b.matchId, 'demo');
      assert.equal(b.innings, 1);
      assert.equal(b.over, 0);
      assert.equal(b.ball, 1);
      assert.equal(b.runs, 4);
      assert.equal(b.wickets, 0);
      assert.match(b.commentary, /FOUR!/);
    }
    assert.equal(otherClient.balls.length, 0, 'other-match subscriber must not receive demo balls');

    // D. Disconnect client #0
    const dropped = clients10[0];
    const droppedLastSeq = dropped.balls[dropped.balls.length - 1].seq;
    assert.equal(droppedLastSeq, 1);
    dropped.ws.close();
    await waitFor(() => hub.getConnectionCount('demo') === 9, 3000, 'disconnect cleanup');

    // E. Generate several more balls while client #0 is disconnected (seq 2, 3, 4, 5)
    await simulator.stepOnce(); // seq 2: 1 run
    await simulator.stepOnce(); // seq 3: 6 runs
    await simulator.stepOnce(); // seq 4: wicket
    await simulator.stepOnce(); // seq 5: wide (+1 extra, non-legal)

    await waitFor(
      () => clients10.slice(1).every((c) => c.balls.length === 5),
      3000,
      'remaining 9 clients receive seq 1..5'
    );

    // F. Reconnect using last seq (1) while artificially delaying DB replay so atomic buffering is stressed!
    store.setReplayDelay(60);
    const reconnected = await connectClient(`${wsBase}?matchId=demo&since=${droppedLastSeq}`);
    openClients.push(reconnected);
    // Fire seq 6 WHILE replay is in-flight!
    await simulator.stepOnce(); // seq 6: 4 runs
    store.setReplayDelay(0);

    await waitFor(() => reconnected.balls.length === 5 && reconnected.connected !== null, 3000, 'atomic replay + live buffer');

    // G & H. Verify every missed ball (2, 3, 4, 5, 6) arrived in exact order with zero duplicates
    assert.deepEqual(
      reconnected.balls.map((b) => b.seq),
      [2, 3, 4, 5, 6]
    );
    const uniqueSeqs = new Set(reconnected.balls.map((b) => b.seq));
    assert.equal(uniqueSeqs.size, 5, 'zero duplicate sequence numbers');

    // I. Verify authoritative score matches backend scoring engine after reconnection
    const latestMatch = reconnected.balls[reconnected.balls.length - 1].match;
    assert.ok(latestMatch);
    assert.equal(latestMatch.runs, 4 + 1 + 6 + 0 + 1 + 4); // 16 runs
    assert.equal(latestMatch.wickets, 1);
    assert.equal(latestMatch.legalBalls, 5); // wide excluded!
    assert.equal(latestMatch.overs, '0.5');

    // Validate security: reject client score spoofing attempts and invalid matchId
    reconnected.ws.send(JSON.stringify({ type: 'score_update', runs: 9999 }));
    await waitFor(() => reconnected.errors.some((e) => e.code === 'READ_ONLY_CHANNEL'), 2000, 'reject client score mutation');

    await new Promise<void>((resolve) => {
      const badWs = new WebSocket(`${wsBase}?matchId=../../evil&since=0`);
      badWs.once('close', (code) => {
        assert.equal(code, 1008);
        resolve();
      });
    });

    // 50 simultaneous clients stress test
    const clients50 = await Promise.all(
      Array.from({ length: 50 }, () => connectClient(`${wsBase}?matchId=demo&since=6`))
    );
    openClients.push(...clients50);
    await waitFor(() => clients50.every((c) => c.connected !== null), 4000, '50 clients connected');

    await simulator.stepOnce(); // seq 7
    await waitFor(
      () => clients50.every((c) => c.balls.length === 1 && c.balls[0].seq === 7),
      4000,
      '50 simultaneous clients receive seq 7'
    );
  } finally {
    for (const c of openClients) {
      if (c.ws.readyState === WebSocket.OPEN || c.ws.readyState === WebSocket.CONNECTING) {
        c.ws.close();
      }
    }
    await hub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('multi-instance Pub/Sub bridge delivers ball events from server A to clients on server B', async () => {
  const sharedBus = new Set<InMemoryEventBridge>();
  const store = new TestWsStore();

  const simA = new BallSimulatorService({
    repository: store,
    tickIntervalMs: 5000,
    deliveryPicker: () => ({
      runs: 6,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: 'SIX relayed across instances!',
    }),
  });
  await simA.ensureDemoMatch();

  const simB = new BallSimulatorService({
    repository: store,
    tickIntervalMs: 5000,
  });

  const serverA = http.createServer();
  const serverB = http.createServer();
  const bridgeA = new InMemoryEventBridge(sharedBus, 'instance-a');
  const bridgeB = new InMemoryEventBridge(sharedBus, 'instance-b');

  const hubA = new MatchWebSocketHub({
    server: serverA,
    matchRepository: store,
    simulator: simA,
    bridge: bridgeA,
  });
  const hubB = new MatchWebSocketHub({
    server: serverB,
    matchRepository: store,
    simulator: simB,
    bridge: bridgeB,
  });

  await Promise.all([
    new Promise<void>((r) => serverA.listen(0, '127.0.0.1', r)),
    new Promise<void>((r) => serverB.listen(0, '127.0.0.1', r)),
  ]);
  const portA = (serverA.address() as AddressInfo).port;
  const portB = (serverB.address() as AddressInfo).port;

  const clientOnA = await connectClient(`ws://127.0.0.1:${portA}/ws?matchId=demo&since=0`);
  const clientOnB = await connectClient(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=0`);

  try {
    await waitFor(() => clientOnA.connected !== null && clientOnB.connected !== null, 3000, 'both instances connected');
    await simA.stepOnce();
    await waitFor(() => clientOnA.balls.length === 1 && clientOnB.balls.length === 1, 3000, 'cross-instance relay');
    assert.equal(clientOnA.balls[0].seq, 1);
    assert.equal(clientOnB.balls[0].seq, 1);
    assert.equal(clientOnB.balls[0].runs, 6);
  } finally {
    clientOnA.ws.close();
    clientOnB.ws.close();
    await hubA.close();
    await hubB.close();
    await bridgeA.close();
    await bridgeB.close();
    await Promise.all([
      new Promise<void>((r) => serverA.close(() => r())),
      new Promise<void>((r) => serverB.close(() => r())),
    ]);
  }
});
