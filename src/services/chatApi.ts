import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

export interface ChatMessageDto {
  id: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface ChatHistoryResponseDto {
  matchId: string;
  messages: ChatMessageDto[];
  count: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export class ChatApiError extends Error {
  public readonly status?: number;
  public readonly code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ChatApiError';
    this.status = status;
    this.code = code;
  }
}

export async function fetchMatchChat(
  matchId: string,
  options: { limit?: number; before?: string } = {}
): Promise<ChatHistoryResponseDto> {
  try {
    const params: Record<string, string | number> = {};
    if (options.limit !== undefined) {
      params.limit = options.limit;
    }
    if (options.before) {
      params.before = options.before;
    }

    const response = await apiClient.get<ChatHistoryResponseDto>(
      API_CONFIG.endpoints.matchChat(matchId),
      { params }
    );
    return response.data;
  } catch (error) {
    const parsed = extractApiError(error);
    throw new ChatApiError(parsed.message, parsed.status, parsed.code);
  }
}

export async function sendMatchChatMessage(
  matchId: string,
  text: string
): Promise<ChatMessageDto> {
  try {
    const response = await apiClient.post<{ message: ChatMessageDto }>(
      API_CONFIG.endpoints.matchChat(matchId),
      { text },
      { headers: { 'X-Requested-With': 'KrikbuzzLive' } }
    );
    return response.data.message;
  } catch (error) {
    const parsed = extractApiError(error);
    throw new ChatApiError(parsed.message, parsed.status, parsed.code);
  }
}
