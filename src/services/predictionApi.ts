import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'open' | 'locked' | 'scored';

export interface BackendPredictionDto {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number;
  status: PredictionStatus;
  actualRuns?: number;
  createdAt: string;
  scoredAt?: string;
}

export interface MatchOverStateDto {
  matchId: string;
  innings: number;
  status: 'upcoming' | 'live' | 'completed';
  oversLimit: number;
  currentOver: number;
  upcomingOver: number | null;
  hasCurrentOverStarted: boolean;
  ballsBowledInCurrentOver: number;
  ballsRemainingInCurrentOver: number;
  isCurrentOverLocked: boolean;
}

export interface LiveLeaderboardEntryDto {
  rank: number;
  userId: string;
  name: string;
  avatar?: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
  accuracyPercent: number;
}

export interface MatchLeaderboardResponseDto {
  matchId: string;
  updatedAt: string;
  count: number;
  leaderboard: LiveLeaderboardEntryDto[];
}

export interface UserPredictionStatsDto {
  totalPoints: number;
  totalPredictions: number;
  correctPredictions: number;
  accuracyPercent: number;
  rank: number | null;
}

export interface MyPredictionsResponseDto {
  matchId: string;
  predictions: BackendPredictionDto[];
  stats: UserPredictionStatsDto;
  overState: MatchOverStateDto;
}

export async function fetchPredictionState(matchId: string): Promise<MatchOverStateDto> {
  try {
    const response = await apiClient.get<MatchOverStateDto>(
      API_CONFIG.endpoints.predictionState(matchId)
    );
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchMyPredictions(matchId: string): Promise<MyPredictionsResponseDto> {
  try {
    const response = await apiClient.get<MyPredictionsResponseDto>(
      API_CONFIG.endpoints.myPredictions(matchId)
    );
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function submitMatchPrediction(
  matchId: string,
  payload: { innings: number; over: number; bucket: PredictionBucket }
): Promise<BackendPredictionDto> {
  try {
    const response = await apiClient.post<{ prediction: BackendPredictionDto }>(
      API_CONFIG.endpoints.submitMatchPrediction(matchId),
      payload,
      { headers: { 'X-Requested-With': 'KrikbuzzLive' } }
    );
    return response.data.prediction;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchMatchLeaderboard(
  matchId: string
): Promise<MatchLeaderboardResponseDto> {
  try {
    const response = await apiClient.get<MatchLeaderboardResponseDto>(
      API_CONFIG.endpoints.matchLeaderboard(matchId)
    );
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}
