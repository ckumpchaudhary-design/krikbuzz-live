import crypto from 'node:crypto';
import { createClient, RedisClientType } from 'redis';

export type RealTimeEventKind =
  | 'ball'
  | 'match'
  | 'leaderboard'
  | 'predictions_locked'
  | 'chat_message'
  | 'commentary'
  | 'innings_summary';

export interface RealTimePubSubEnvelope {
  sourceInstanceId: string;
  matchId: string;
  kind: RealTimeEventKind;
  payload: unknown;
}

export interface EventPubSubBridge {
  publish(matchId: string, kind: RealTimeEventKind, payload: unknown): Promise<void>;
  subscribe(handler: (event: RealTimePubSubEnvelope) => void): void;
  close(): Promise<void>;
  isRedisActive(): boolean;
  getInstanceId(): string;
}

/**
 * Optional Redis Pub/Sub bridge enabling horizontal scaling across multiple
 * Krikbuzz Live backend instances. Falls back silently to local-only delivery
 * when REDIS_URL is not configured or Redis is unavailable in development.
 */
export class RedisEventBridge implements EventPubSubBridge {
  private readonly instanceId: string;
  private readonly redisUrl: string;
  private readonly channel: string;
  private publisher: RedisClientType | null = null;
  private subscriber: RedisClientType | null = null;
  private active = false;
  private handlers: Array<(event: RealTimePubSubEnvelope) => void> = [];

  constructor(redisUrl = '', channel = 'krikbuzz:match-events', instanceId?: string) {
    this.redisUrl = redisUrl.trim();
    this.channel = channel.trim() || 'krikbuzz:match-events';
    this.instanceId = instanceId ?? crypto.randomUUID();
  }

  async connect(): Promise<boolean> {
    if (!this.redisUrl) {
      return false;
    }

    try {
      const pub: RedisClientType = createClient({ url: this.redisUrl });
      const sub: RedisClientType = pub.duplicate();

      pub.on('error', (err) => {
        console.warn(`[redis] Publisher error: ${err instanceof Error ? err.message : String(err)}`);
      });
      sub.on('error', (err) => {
        console.warn(`[redis] Subscriber error: ${err instanceof Error ? err.message : String(err)}`);
      });

      await Promise.all([pub.connect(), sub.connect()]);

      await sub.subscribe(this.channel, (rawMessage) => {
        try {
          const parsed = JSON.parse(rawMessage) as RealTimePubSubEnvelope;
          if (!parsed || parsed.sourceInstanceId === this.instanceId) {
            return;
          }
          if (
            typeof parsed.matchId !== 'string' ||
            (parsed.kind !== 'ball' &&
              parsed.kind !== 'match' &&
              parsed.kind !== 'leaderboard' &&
              parsed.kind !== 'predictions_locked' &&
              parsed.kind !== 'chat_message' &&
              parsed.kind !== 'commentary' &&
              parsed.kind !== 'innings_summary')
          ) {
            return;
          }
          for (const handler of this.handlers) {
            handler(parsed);
          }
        } catch {
          // Ignore malformed Redis payloads
        }
      });

      this.publisher = pub;
      this.subscriber = sub;
      this.active = true;
      console.log(`[redis] Pub/Sub bridge connected on channel "${this.channel}".`);
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `[redis] Unavailable (${message}). Continuing with local WebSocket broadcasting.`
      );
      await this.close();
      return false;
    }
  }

  async publish(matchId: string, kind: RealTimeEventKind, payload: unknown): Promise<void> {
    if (!this.active || !this.publisher) {
      return;
    }

    const envelope: RealTimePubSubEnvelope = {
      sourceInstanceId: this.instanceId,
      matchId,
      kind,
      payload,
    };

    try {
      await this.publisher.publish(this.channel, JSON.stringify(envelope));
    } catch (error: unknown) {
      console.warn(
        `[redis] Failed to publish event: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  subscribe(handler: (event: RealTimePubSubEnvelope) => void): void {
    this.handlers.push(handler);
  }

  async close(): Promise<void> {
    this.active = false;
    const tasks: Array<Promise<unknown>> = [];
    if (this.subscriber) {
      const sub = this.subscriber;
      this.subscriber = null;
      tasks.push(sub.quit().catch(() => sub.disconnect()));
    }
    if (this.publisher) {
      const pub = this.publisher;
      this.publisher = null;
      tasks.push(pub.quit().catch(() => pub.disconnect()));
    }
    await Promise.all(tasks);
  }

  isRedisActive(): boolean {
    return this.active;
  }

  getInstanceId(): string {
    return this.instanceId;
  }
}

/**
 * In-memory Pub/Sub helper used by multi-instance tests to verify that two
 * independent WebSocket hubs receive each other's published ball events without
 * requiring a live Redis server.
 */
export class InMemoryEventBridge implements EventPubSubBridge {
  private readonly instanceId: string;
  private readonly handlers: Array<(event: RealTimePubSubEnvelope) => void> = [];

  constructor(
    private readonly bus: Set<InMemoryEventBridge>,
    instanceId?: string
  ) {
    this.instanceId = instanceId ?? crypto.randomUUID();
    this.bus.add(this);
  }

  async publish(matchId: string, kind: RealTimeEventKind, payload: unknown): Promise<void> {
    const envelope: RealTimePubSubEnvelope = {
      sourceInstanceId: this.instanceId,
      matchId,
      kind,
      payload,
    };
    for (const peer of this.bus) {
      if (peer.instanceId === this.instanceId) continue;
      for (const handler of peer.handlers) {
        handler(envelope);
      }
    }
  }

  subscribe(handler: (event: RealTimePubSubEnvelope) => void): void {
    this.handlers.push(handler);
  }

  async close(): Promise<void> {
    this.bus.delete(this);
  }

  isRedisActive(): boolean {
    return true;
  }

  getInstanceId(): string {
    return this.instanceId;
  }
}
