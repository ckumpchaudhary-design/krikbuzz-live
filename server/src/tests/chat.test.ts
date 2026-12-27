import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app';
import { IBall } from '../models/Ball';
import { IChatMessage } from '../models/ChatMessage';
import { IMatch, MatchStatus } from '../models/Match';
import { IUser } from '../models/User';
import { AuthService } from '../services/authService';
import { BallSimulatorService } from '../services/ballSimulator';
import {
  ChatHistoryPage,
  ChatHistoryQuery,
  ChatRepository,
  CreateChatMessageInput,
} from '../services/chatRepository';
import { ChatService } from '../services/chatService';
import { MatchRepository } from '../services/matchRepository';
import { MatchService } from '../services/matchService';
import {
  GeminiModerationService,
  ModerationResult,
  ModerationService,
} from '../services/moderationService';
import { SimulatorRepository } from '../services/simulatorRepository';
import { CreateUserInput, UserRepository } from '../services/userRepository';
import { MatchWebSocketHub } from '../services/wsHub';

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

class TestMatchStore implements MatchRepository, SimulatorRepository {
  matches = new Map<string, IMatch>();
  balls: IBall[] = [];

  async findAll(status?: MatchStatus): Promise<IMatch[]> {
    return Array.from(this.matches.values()).filter((m) => !status || m.status === status);
  }

  async findByMatchId(matchId: string): Promise<IMatch | null> {
    return this.matches.get(matchId) ?? null;
  }

  async findBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.balls.filter((b) => b.matchId === matchId && b.seq > sinceSeq);
  }

  async getMatch(matchId: string): Promise<IMatch | null> {
    return this.findByMatchId(matchId);
  }

  async createMatch(match: IMatch): Promise<IMatch> {
    this.matches.set(match.matchId, structuredClone(match));
    return structuredClone(match);
  }

  async getMaxSeq(): Promise<number> {
    return 0;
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
    this.matches.set(archivedMatchId, { ...existingMatch, matchId: archivedMatchId });
    this.matches.set(nextMatch.matchId, structuredClone(nextMatch));
    return { archivedMatchId, newMatch: structuredClone(nextMatch) };
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<IBall[]> {
    return this.findBallsSince(matchId, sinceSeq);
  }
}

class TestChatStore implements ChatRepository {
  messages: IChatMessage[] = [];
  private seq = 1;
  private clock = Date.now();

  async create(input: CreateChatMessageInput): Promise<IChatMessage> {
    this.clock += 10;
    const msg: IChatMessage = {
      id: `msg-${this.seq++}`,
      userId: input.userId,
      matchId: input.matchId,
      username: input.username,
      text: input.text,
      moderationStatus: input.moderationStatus,
      createdAt: new Date(this.clock),
    };
    this.messages.push(msg);
    return { ...msg };
  }

  async findApprovedByMatch(matchId: string, query: ChatHistoryQuery): Promise<ChatHistoryPage> {
    const limit = Math.min(50, Math.max(1, Math.floor(query.limit)));
    let filtered = this.messages.filter(
      (m) => m.matchId === matchId && m.moderationStatus === 'approved'
    );

    // Sort newest -> oldest for slicing
    filtered = filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (query.before) {
      const idx = filtered.findIndex((m) => m.id === query.before);
      if (idx >= 0) {
        filtered = filtered.slice(idx + 1);
      } else {
        const dt = new Date(query.before);
        if (!Number.isNaN(dt.getTime())) {
          filtered = filtered.filter((m) => m.createdAt.getTime() < dt.getTime());
        }
      }
    }

    const hasMore = filtered.length > limit;
    const page = (hasMore ? filtered.slice(0, limit) : filtered).reverse();
    const nextCursor = hasMore && page.length > 0 ? page[0].id : null;

    return {
      messages: page.map((m) => ({ ...m })),
      hasMore,
      nextCursor,
    };
  }
}

class TestModerationService implements ModerationService {
  private readonly blockedTerms = ['idiot', 'hate you', 'kill you', 'trash slur'];

  async moderateMessage(text: string): Promise<ModerationResult> {
    const lowered = text.toLowerCase();
    for (const term of this.blockedTerms) {
      if (lowered.includes(term)) {
        return {
          allowed: false,
          category: 'abusive_language',
          reason: 'Message blocked due to abusive or harassing language.',
        };
      }
    }
    return { allowed: true, category: 'safe' };
  }
}

test('GeminiModerationService fails closed with 503 when GEMINI_API_KEY is not configured', async () => {
  const moderator = new GeminiModerationService({ apiKey: '' });
  await assert.rejects(
    () => moderator.moderateMessage('What a cover drive!'),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      const appErr = error as { statusCode?: number; code?: string };
      assert.equal(appErr.statusCode, 503);
      assert.equal(appErr.code, 'MODERATION_UNAVAILABLE');
      return true;
    }
  );
});

test('fan chat REST API, AI moderation, rate limiting, persistence, pagination, and WebSocket isolation', async () => {
  const userStore = new TestUserStore();
  const matchStore = new TestMatchStore();
  const chatStore = new TestChatStore();
  const moderationService = new TestModerationService();

  const authService = new AuthService(userStore);
  const matchService = new MatchService(matchStore);
  const chatService = new ChatService(chatStore, matchStore, moderationService);
  const simulator = new BallSimulatorService({ repository: matchStore, tickIntervalMs: 60_000 });

  await matchStore.createMatch({
    matchId: 'demo',
    teamA: 'India',
    teamB: 'Australia',
    status: 'live',
    innings: 1,
    runs: 10,
    wickets: 0,
    legalBalls: 6,
    runRate: 10,
    lastSeq: 0,
    createdAt: new Date(),
  });

  await matchStore.createMatch({
    matchId: 'other-match',
    teamA: 'England',
    teamB: 'South Africa',
    status: 'live',
    innings: 1,
    runs: 20,
    wickets: 1,
    legalBalls: 12,
    runRate: 10,
    lastSeq: 0,
    createdAt: new Date(),
  });

  const app = createApp({
    authService,
    matchService,
    ballSimulator: simulator,
    chatService,
  });
  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub({
    server,
    matchRepository: matchStore,
    simulator,
    chatService,
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const demoEvents: Array<{ type: string; message?: { id: string; username: string; text: string; createdAt: string } }> = [];
  const otherEvents: Array<{ type: string; message?: { id: string; username: string; text: string; createdAt: string } }> = [];

  const wsDemo = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
  const wsOther = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=other-match&since=0`);

  wsDemo.on('message', (data) => {
    demoEvents.push(JSON.parse(data.toString('utf8')));
  });
  wsOther.on('message', (data) => {
    otherEvents.push(JSON.parse(data.toString('utf8')));
  });

  await Promise.all([
    new Promise<void>((r) => wsDemo.once('open', () => r())),
    new Promise<void>((r) => wsOther.once('open', () => r())),
  ]);

  try {
    const fan1 = await authService.signup({
      name: 'Riya',
      email: 'riya@example.com',
      password: 'Password123',
    });
    const fan2 = await authService.signup({
      name: 'Kabir',
      email: 'kabir@example.com',
      password: 'Password123',
    });
    await authService.provisionAdmin({
      name: 'Admin',
      email: 'admin@example.com',
      password: 'AdminPassword123',
    });
    const admin = await authService.login({
      email: 'admin@example.com',
      password: 'AdminPassword123',
    });

    // 1. Unauthenticated request returns 401
    const unauthRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello everyone!' }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Admin cannot send messages (returns 403)
    const adminRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ text: 'Admin checking chat' }),
    });
    assert.equal(adminRes.status, 403);

    // 3. Empty / whitespace message rejected (returns 400)
    const emptyRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan1.token}`,
      },
      body: JSON.stringify({ text: '    ' }),
    });
    assert.equal(emptyRes.status, 400);

    // 4. 500-character validation (501 rejected with 400, 500 accepted with 201)
    const overLimitRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan1.token}`,
      },
      body: JSON.stringify({ text: 'A'.repeat(501) }),
    });
    assert.equal(overLimitRes.status, 400);

    // Oversized JSON body > 4kb returns 413
    const hugeRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan1.token}`,
      },
      body: JSON.stringify({ text: 'X'.repeat(6000) }),
    });
    assert.equal(hugeRes.status, 413);

    // 5. Abusive message returns 422, is NOT saved, and is NOT broadcast
    const abusiveRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan1.token}`,
      },
      body: JSON.stringify({ text: 'You are an idiot player!' }),
    });
    assert.equal(abusiveRes.status, 422);
    const abusiveBody = (await abusiveRes.json()) as { error: { code: string } };
    assert.equal(abusiveBody.error.code, 'MESSAGE_MODERATED');
    assert.equal(chatStore.messages.length, 0);

    // 6. Valid fan message (with client-spoofed userId/username ignored) -> 201 & safe DTO
    const okRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan1.token}`,
      },
      body: JSON.stringify({
        text: 'What a great shot!',
        userId: 'spoofed-id',
        username: 'SpoofedUser',
      }),
    });
    assert.equal(okRes.status, 201);
    const okBody = (await okRes.json()) as { message: Record<string, unknown> };
    assert.equal(okBody.message.username, 'Riya');
    assert.equal(okBody.message.text, 'What a great shot!');
    assert.equal('userId' in okBody.message, false);
    assert.equal('email' in okBody.message, false);
    assert.equal(chatStore.messages.length, 1);

    // 500-char exact boundary accepted
    const exact500Res = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({ text: 'B'.repeat(500) }),
    });
    assert.equal(exact500Res.status, 201);

    // Wait briefly for WebSocket setImmediate delivery
    await new Promise((r) => setTimeout(r, 60));

    // Verify WebSocket broadcast delivered ONLY to `demo` room, NOT `other-match`, and NO rejected message
    const demoChatEvents = demoEvents.filter((e) => e.type === 'chat_message');
    const otherChatEvents = otherEvents.filter((e) => e.type === 'chat_message');
    assert.equal(demoChatEvents.length, 2);
    assert.equal(otherChatEvents.length, 0);
    assert.equal(demoChatEvents[0].message?.username, 'Riya');
    assert.equal(demoChatEvents[0].message?.text, 'What a great shot!');
    assert.equal('userId' in (demoChatEvents[0].message ?? {}), false);

    // 7. Rate limit: fan1 already sent 2 messages (abusive counted? Yes, 5 total max per 10s).
    // Send messages until 429 is returned for fan1 within 10s window.
    const statusesForFan1: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fan1.token}`,
        },
        body: JSON.stringify({ text: `Cheer ${i + 1}! Go India!` }),
      });
      statusesForFan1.push(r.status);
    }
    assert.ok(statusesForFan1.includes(429), `Expected 429 in ${JSON.stringify(statusesForFan1)}`);
    assert.equal(statusesForFan1[statusesForFan1.length - 1], 429);

    // fan2 is unaffected by fan1's per-user rate limit
    const fan2StillOk = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({ text: 'Great energy in the stadium!' }),
    });
    assert.equal(fan2StillOk.status, 201);

    // 8. History retrieval & pagination (latest 50, no private user info)
    const histAll = await fetch(`${baseUrl}/api/matches/demo/chat`);
    assert.equal(histAll.status, 200);
    const histAllBody = (await histAll.json()) as {
      messages: Array<Record<string, unknown>>;
      count: number;
      hasMore: boolean;
      nextCursor: string | null;
    };
    assert.ok(histAllBody.count >= 3);
    assert.equal('userId' in histAllBody.messages[0], false);
    assert.equal(histAllBody.messages[0].text, 'What a great shot!');

    // Paginate limit=2 + before=nextCursor
    const page1 = await fetch(`${baseUrl}/api/matches/demo/chat?limit=2`);
    assert.equal(page1.status, 200);
    const page1Body = (await page1.json()) as {
      messages: Array<{ id: string; text: string }>;
      hasMore: boolean;
      nextCursor: string | null;
    };
    assert.equal(page1Body.messages.length, 2);
    assert.equal(page1Body.hasMore, true);
    assert.ok(page1Body.nextCursor);

    const page2 = await fetch(
      `${baseUrl}/api/matches/demo/chat?limit=2&before=${encodeURIComponent(page1Body.nextCursor!)}`
    );
    assert.equal(page2.status, 200);
    const page2Body = (await page2.json()) as { messages: Array<{ id: string }> };
    assert.ok(page2Body.messages.length >= 1);
    const overlap = page2Body.messages.filter((m) =>
      page1Body.messages.some((p) => p.id === m.id)
    );
    assert.equal(overlap.length, 0);
  } finally {
    wsDemo.close();
    wsOther.close();
    await wsHub.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
