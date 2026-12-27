import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from './authMiddleware';

export interface UserChatRateLimiterOptions {
  windowMs: number;
  maxMessages: number;
  now?: () => number;
}

/**
 * Sliding-window per-user rate limiter for fan chat submissions.
 * Enforces max `maxMessages` per authenticated user ID inside `windowMs`
 * (default: 5 messages within 10 seconds) and responds with HTTP 429.
 */
export function createUserChatRateLimiter(options: UserChatRateLimiterOptions) {
  const getNow = options.now ?? (() => Date.now());
  const userTimestamps = new Map<string, number[]>();

  const cleanupTimer = setInterval(() => {
    const cutoff = getNow() - options.windowMs;
    for (const [userId, timestamps] of userTimestamps.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        userTimestamps.delete(userId);
      } else {
        userTimestamps.set(userId, recent);
      }
    }
  }, Math.max(options.windowMs, 30_000));
  cleanupTimer.unref?.();

  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required.',
        },
      });
      return;
    }

    const now = getNow();
    const cutoff = now - options.windowMs;
    const recent = (userTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= options.maxMessages) {
      const oldestInWindow = recent[0];
      const retryAfterMs = Math.max(1000, oldestInWindow + options.windowMs - now);
      const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);

      res.setHeader('X-RateLimit-Limit', String(options.maxMessages));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(Math.ceil((oldestInWindow + options.windowMs) / 1000)));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: {
          code: 'CHAT_RATE_LIMITED',
          message: `You are sending messages too quickly. Limit is ${options.maxMessages} messages per ${Math.round(options.windowMs / 1000)} seconds. Please wait ${retryAfterSeconds}s.`,
        },
      });
      return;
    }

    recent.push(now);
    userTimestamps.set(userId, recent);

    const remaining = Math.max(0, options.maxMessages - recent.length);
    const resetAt = recent[0] + options.windowMs;
    res.setHeader('X-RateLimit-Limit', String(options.maxMessages));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAt / 1000)));
    next();
  };
}
