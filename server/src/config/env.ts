import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseAllowedOrigins = (raw: string | undefined): string[] => {
  if (!raw || !raw.trim()) {
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        '[env] CORS_ORIGIN is not set in production; cross-origin cookie requests will be rejected.'
      );
      return [];
    }
    return ['http://localhost:3000', 'http://127.0.0.1:3000'];
  }
  const origins = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (process.env.NODE_ENV === 'production' && origins.includes('*')) {
    throw new Error('CORS_ORIGIN must not contain "*" in production when credentials are enabled.');
  }

  return origins;
};

// Keep secrets strictly in process.env; fall back to an ephemeral in-memory key in dev/test only
// so no hardcoded secret literal exists in source code.
const resolveJwtSecret = (): string => {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set to at least 16 characters in production.');
  }

  return crypto.randomBytes(48).toString('hex');
};

export const env = {
  port: parsePositiveInt(process.env.PORT, 5000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',
  mongoUri: process.env.MONGODB_URI ?? '',
  corsOrigins: parseAllowedOrigins(process.env.CORS_ORIGIN),
  rateLimitWindowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  rateLimitMaxRequests: parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 120),
  authRateLimitWindowMs: parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60_000),
  authRateLimitMaxRequests: parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS, 20),
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '7d',
  authCookieName: process.env.AUTH_COOKIE_NAME?.trim() || 'kb_auth',
  authCookieMaxAgeMs: parsePositiveInt(process.env.AUTH_COOKIE_MAX_AGE_MS, 7 * 24 * 60 * 60 * 1000),
  adminName: process.env.ADMIN_NAME?.trim() || 'Krikbuzz Admin',
  adminEmail: process.env.ADMIN_EMAIL?.trim() || '',
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  redisUrl: process.env.REDIS_URL?.trim() || '',
  redisChannel: process.env.REDIS_CHANNEL?.trim() || 'krikbuzz:match-events',
  wsPath: '/ws',
  wsMaxConnections: parsePositiveInt(process.env.WS_MAX_CONNECTIONS, 500),
  wsMaxConnectionsPerIp: parsePositiveInt(process.env.WS_MAX_CONNECTIONS_PER_IP, 100),
  wsHeartbeatMs: parsePositiveInt(process.env.WS_HEARTBEAT_MS, 30_000),
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-helium',
  geminiModerationModel:
    process.env.GEMINI_MODERATION_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    'gemini-helium',
  geminiCommentaryModel:
    process.env.GEMINI_COMMENTARY_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    'gemini-helium',
  geminiAskModel:
    process.env.GEMINI_ASK_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    'gemini-helium',
  geminiSummaryModel:
    process.env.GEMINI_SUMMARY_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    'gemini-helium',
  geminiTimeoutMs: parsePositiveInt(process.env.GEMINI_TIMEOUT_MS, 10_000),
  geminiMaxRetries: (() => {
    const raw = process.env.GEMINI_MAX_RETRIES;
    if (raw === undefined || raw.trim() === '') return 1;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? Math.min(3, Math.max(0, parsed)) : 1;
  })(),
  chatModerationTimeoutMs: parsePositiveInt(process.env.CHAT_MODERATION_TIMEOUT_MS, 8_000),
  chatRateLimitWindowMs: parsePositiveInt(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10_000),
  chatRateLimitMaxMessages: parsePositiveInt(process.env.CHAT_RATE_LIMIT_MAX_MESSAGES, 5),
} as const;
