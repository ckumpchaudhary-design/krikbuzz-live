import axios, { AxiosError } from 'axios';
import { API_CONFIG } from './apiConfig';

export const BACKEND_NOT_CONFIGURED_CODE = 'BACKEND_NOT_CONFIGURED';

export class BackendConfigError extends Error {
  public readonly code = BACKEND_NOT_CONFIGURED_CODE;

  constructor(message: string) {
    super(message);
    this.name = 'BackendConfigError';
  }
}

export const apiClient = axios.create({
  baseURL: API_CONFIG.baseUrl || undefined,
  timeout: API_CONFIG.timeoutMs,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  withCredentials: true,
});

// Fail fast with a clear configuration error instead of sending requests to a wrong origin
apiClient.interceptors.request.use((config) => {
  if (!API_CONFIG.isConfigured || !API_CONFIG.baseUrl) {
    return Promise.reject(
      new BackendConfigError(
        API_CONFIG.configError ??
          'Backend API URL is missing. Set VITE_API_BASE_URL in your environment configuration.'
      )
    );
  }
  config.baseURL = API_CONFIG.baseUrl;
  return config;
});

export interface BackendErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export function extractApiError(error: unknown): {
  status?: number;
  code?: string;
  message: string;
} {
  if (error instanceof BackendConfigError) {
    return {
      code: error.code,
      message: error.message,
    };
  }

  if (axios.isAxiosError<BackendErrorPayload>(error)) {
    const axiosErr = error as AxiosError<BackendErrorPayload>;
    const status = axiosErr.response?.status;
    const code = axiosErr.response?.data?.error?.code;
    const message =
      axiosErr.response?.data?.error?.message ||
      (axiosErr.code === 'ERR_NETWORK'
        ? API_CONFIG.baseUrl
          ? `Unable to reach backend API at ${API_CONFIG.baseUrl}. Check CORS_ORIGIN and backend availability.`
          : 'Backend API URL is not configured. Set VITE_API_BASE_URL in your environment configuration.'
        : axiosErr.message);

    return { status, code, message };
  }

  return {
    message: error instanceof Error ? error.message : 'Unexpected network error',
  };
}
