import { AdminOverviewResponse, AuthResponse, AuthUser } from '../types/auth';
import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

/**
 * Auth API Service
 * ----------------
 * Communicates with the Express backend using Axios with HttpOnly cookies
 * (withCredentials: true). Never stores tokens or passwords in localStorage.
 */

export async function signupUser(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthUser> {
  try {
    const response = await apiClient.post<AuthResponse>(API_CONFIG.endpoints.signup, payload);
    return response.data.user;
  } catch (error) {
    const parsed = extractApiError(error);
    throw new Error(parsed.message);
  }
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  try {
    const response = await apiClient.post<AuthResponse>(API_CONFIG.endpoints.login, payload);
    return response.data.user;
  } catch (error) {
    const parsed = extractApiError(error);
    throw new Error(parsed.message);
  }
}

export async function logoutUser(): Promise<void> {
  try {
    await apiClient.post(API_CONFIG.endpoints.logout, {}, {
      headers: { 'X-Requested-With': 'KrikbuzzLive' },
    });
  } catch {
    // Even if network fails, clear client React session state cleanly
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const response = await apiClient.get<{ user: AuthUser }>(API_CONFIG.endpoints.me);
    return response.data.user;
  } catch {
    return null;
  }
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  try {
    const response = await apiClient.get<AdminOverviewResponse>(
      API_CONFIG.endpoints.adminOverview
    );
    return response.data;
  } catch (error) {
    const parsed = extractApiError(error);
    throw new Error(parsed.message);
  }
}
