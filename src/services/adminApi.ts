import {
  AdminAuditLogEntry,
  AdminBallRecord,
  AdminChatRecord,
  AdminMatchSummary,
  AdminOverviewResponse,
  AdminPredictionRecord,
  AdminSimulatorStatus,
  AdminSummaryRecord,
  CommentaryStatusCounts,
} from '../types/auth';
import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  try {
    const response = await apiClient.get<AdminOverviewResponse>(API_CONFIG.endpoints.adminOverview);
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminMatches(limit = 50): Promise<{
  count: number;
  simulator: AdminSimulatorStatus;
  matches: AdminMatchSummary[];
}> {
  try {
    const response = await apiClient.get<{
      count: number;
      simulator: AdminSimulatorStatus;
      matches: AdminMatchSummary[];
    }>(API_CONFIG.endpoints.adminMatches, { params: { limit } });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminMatchBalls(
  matchId: string,
  limit = 40
): Promise<{ matchId: string; count: number; balls: AdminBallRecord[] }> {
  try {
    const response = await apiClient.get<{
      matchId: string;
      count: number;
      balls: AdminBallRecord[];
    }>(API_CONFIG.endpoints.adminMatchBalls(matchId), { params: { limit } });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminPredictions(
  params: { matchId?: string; limit?: number } = {}
): Promise<{ count: number; predictions: AdminPredictionRecord[] }> {
  try {
    const response = await apiClient.get<{
      count: number;
      predictions: AdminPredictionRecord[];
    }>(API_CONFIG.endpoints.adminPredictions, { params });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminChatMessages(
  params: { matchId?: string; limit?: number } = {}
): Promise<{ count: number; messages: AdminChatRecord[] }> {
  try {
    const response = await apiClient.get<{
      count: number;
      messages: AdminChatRecord[];
    }>(API_CONFIG.endpoints.adminChat, { params });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminSummaries(
  params: { matchId?: string; limit?: number } = {}
): Promise<{ count: number; summaries: AdminSummaryRecord[] }> {
  try {
    const response = await apiClient.get<{
      count: number;
      summaries: AdminSummaryRecord[];
    }>(API_CONFIG.endpoints.adminSummaries, { params });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminCommentary(
  params: { matchId?: string; source?: 'ai' | 'fallback' | 'pending'; limit?: number } = {}
): Promise<{ counts: CommentaryStatusCounts; count: number; balls: AdminBallRecord[] }> {
  try {
    const response = await apiClient.get<{
      counts: CommentaryStatusCounts;
      count: number;
      balls: AdminBallRecord[];
    }>(API_CONFIG.endpoints.adminCommentary, { params });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchAdminAuditLogs(
  params: { action?: string; limit?: number } = {}
): Promise<{ count: number; logs: AdminAuditLogEntry[] }> {
  try {
    const response = await apiClient.get<{
      count: number;
      logs: AdminAuditLogEntry[];
    }>(API_CONFIG.endpoints.adminAuditLogs, { params });
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}
