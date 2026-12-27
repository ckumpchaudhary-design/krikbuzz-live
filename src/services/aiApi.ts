import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

export interface AskMatchApiResponse {
  matchId: string;
  answer: string;
  model: string;
  generatedAt: string;
}

export interface InningsSummaryDto {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: 'ai' | 'fallback';
  createdAt: string;
}

export interface MatchSummariesApiResponse {
  matchId: string;
  count: number;
  summaries: InningsSummaryDto[];
}

export async function askMatchBackend(
  matchId: string,
  question: string
): Promise<AskMatchApiResponse> {
  try {
    const response = await apiClient.post<AskMatchApiResponse>(
      API_CONFIG.endpoints.askMatchById(matchId),
      { question },
      { timeout: 15_000 }
    );
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

export async function fetchMatchSummaries(matchId: string): Promise<InningsSummaryDto[]> {
  const response = await apiClient.get<MatchSummariesApiResponse>(
    API_CONFIG.endpoints.matchSummaries(matchId)
  );
  return response.data.summaries;
}
