/**
 * Frontend Environment & Backend Configuration
 * --------------------------------------------
 * Reads backend REST and WebSocket base URLs strictly from Vite environment variables:
 *   - VITE_API_BASE_URL (required, http:// or https://)
 *   - VITE_WS_BASE_URL (preferred for WebSockets, ws:// or wss://; derived from VITE_API_BASE_URL if omitted)
 *
 * Never falls back to hardcoded local URLs. When configuration is missing or invalid,
 * callers receive explicit configuration error messages.
 */

export interface ValidatedBackendConfig {
  baseUrl: string;
  wsBaseUrl: string;
  isConfigured: boolean;
  isWsConfigured: boolean;
  configError: string | null;
  wsConfigError: string | null;
}

function normalizeHttpBase(raw: string): { value: string; error: string | null } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {
      value: '',
      error:
        'Backend API URL is missing. Set VITE_API_BASE_URL (http:// or https://) in your environment configuration.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      value: '',
      error:
        'Invalid VITE_API_BASE_URL format. Expected a full http:// or https:// origin (for example, https://<your-backend-origin>).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      value: '',
      error: 'VITE_API_BASE_URL must start with http:// or https://.',
    };
  }

  return {
    value: trimmed,
    error: null,
  };
}

function normalizeWsBase(
  rawWs: string,
  httpBase: string
): { value: string; error: string | null } {
  const trimmedWs = rawWs.trim().replace(/\/+$/, '');

  if (trimmedWs) {
    let parsed: URL;
    try {
      parsed = new URL(trimmedWs);
    } catch {
      return {
        value: '',
        error:
          'Invalid VITE_WS_BASE_URL format. Expected a full ws:// or wss:// URL (for example, wss://<your-backend-origin>/ws).',
      };
    }

    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return {
        value: '',
        error: 'VITE_WS_BASE_URL must start with ws:// or wss://.',
      };
    }

    const withPath = trimmedWs.endsWith('/ws') ? trimmedWs : `${trimmedWs}/ws`;
    return { value: withPath, error: null };
  }

  if (!httpBase) {
    return {
      value: '',
      error:
        'WebSocket URL is missing. Set VITE_WS_BASE_URL (ws:// or wss://) or configure a valid VITE_API_BASE_URL.',
    };
  }

  const derived = httpBase
    .replace(/^http:\/\//i, 'ws://')
    .replace(/^https:\/\//i, 'wss://');
  return {
    value: derived.endsWith('/ws') ? derived : `${derived}/ws`,
    error: null,
  };
}

export function validateBackendConfig(
  rawApiBaseUrl: string | undefined,
  rawWsBaseUrl: string | undefined
): ValidatedBackendConfig {
  const httpResult = normalizeHttpBase(rawApiBaseUrl ?? '');
  const wsResult = normalizeWsBase(rawWsBaseUrl ?? '', httpResult.value);

  return {
    baseUrl: httpResult.value,
    wsBaseUrl: wsResult.value,
    isConfigured: httpResult.error === null && Boolean(httpResult.value),
    isWsConfigured: wsResult.error === null && Boolean(wsResult.value),
    configError: httpResult.error,
    wsConfigError: wsResult.error,
  };
}

const validated = validateBackendConfig(
  import.meta.env?.VITE_API_BASE_URL,
  import.meta.env?.VITE_WS_BASE_URL
);

export const API_CONFIG = {
  baseUrl: validated.baseUrl,
  wsBaseUrl: validated.wsBaseUrl,
  isConfigured: validated.isConfigured,
  isWsConfigured: validated.isWsConfigured,
  configError: validated.configError,
  wsConfigError: validated.wsConfigError,
  timeoutMs: 8000,
  endpoints: {
    health: '/api/health',
    matches: '/api/matches',
    matchById: (id: string) => `/api/matches/${encodeURIComponent(id)}`,
    matchBalls: (id: string) => `/api/matches/${encodeURIComponent(id)}/balls`,
    simulateMatch: (id: string) => `/api/matches/${encodeURIComponent(id)}/simulate`,
    predictionState: (id: string) => `/api/matches/${encodeURIComponent(id)}/predictions/state`,
    myPredictions: (id: string) => `/api/matches/${encodeURIComponent(id)}/predictions/me`,
    submitMatchPrediction: (id: string) => `/api/matches/${encodeURIComponent(id)}/predictions`,
    matchLeaderboard: (id: string) => `/api/matches/${encodeURIComponent(id)}/leaderboard`,
    matchChat: (id: string) => `/api/matches/${encodeURIComponent(id)}/chat`,
    askMatchById: (id: string) => `/api/matches/${encodeURIComponent(id)}/ask`,
    matchSummaries: (id: string) => `/api/matches/${encodeURIComponent(id)}/summaries`,
    predictions: '/api/predictions',
    submitPrediction: '/api/predictions/lock',
    leaderboard: '/api/leaderboard',
    askMatch: '/api/assistant/ask',
    login: '/api/auth/login',
    signup: '/api/auth/signup',
    logout: '/api/auth/logout',
    me: '/api/auth/me',
    adminOverview: '/api/admin/overview',
    adminMatches: '/api/admin/matches',
    adminMatchBalls: (id: string) => `/api/admin/matches/${encodeURIComponent(id)}/balls`,
    adminPredictions: '/api/admin/predictions',
    adminChat: '/api/admin/chat',
    adminSummaries: '/api/admin/summaries',
    adminCommentary: '/api/admin/commentary',
    adminAuditLogs: '/api/admin/audit-logs',
  },
} as const;

export function resolveWebSocketUrl(matchId: string, since: number): string | null {
  if (!API_CONFIG.isWsConfigured || !API_CONFIG.wsBaseUrl) {
    return null;
  }
  const safeSince = Math.max(0, Math.floor(since));
  const params = new URLSearchParams({
    matchId,
    since: String(safeSince),
  });
  return `${API_CONFIG.wsBaseUrl}?${params.toString()}`;
}
