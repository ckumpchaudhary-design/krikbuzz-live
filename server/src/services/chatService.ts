import { EventEmitter } from 'node:events';
import {
  PublicChatMessageDto,
  toPublicChatMessage,
} from '../models/ChatMessage';
import { SafeUserDto } from '../models/User';
import { AppError, createNotFoundError } from '../utils/errors';
import { sanitizeMatchId } from '../utils/runRate';
import { ChatRepository, mongoChatRepository } from './chatRepository';
import { matchRepository as defaultMatchRepository, MatchRepository } from './matchRepository';
import {
  moderationService as defaultModerationService,
  ModerationService,
} from './moderationService';

export const CHAT_MAX_MESSAGE_LENGTH = 500;
export const CHAT_DEFAULT_PAGE_LIMIT = 50;

export interface ChatBroadcastEvent {
  matchId: string;
  message: PublicChatMessageDto;
}

export interface SendChatMessageInput {
  user: SafeUserDto;
  rawMatchId: string;
  text: string;
}

export interface ChatHistoryResponse {
  matchId: string;
  messages: PublicChatMessageDto[];
  count: number;
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Strips non-printable control characters while preserving standard spacing/punctuation.
 * Note: React renders message strings safely as plain text (no HTML interpretation).
 */
export function normalizeChatText(rawText: string): string {
  // eslint-disable-next-line no-control-regex
  return rawText.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export class ChatService extends EventEmitter {
  private readonly chatRepository: ChatRepository;
  private readonly matchRepository: MatchRepository;
  private readonly moderationService: ModerationService;

  constructor(
    chatRepository: ChatRepository = mongoChatRepository,
    matchRepository: MatchRepository = defaultMatchRepository,
    moderationService: ModerationService = defaultModerationService
  ) {
    super();
    this.chatRepository = chatRepository;
    this.matchRepository = matchRepository;
    this.moderationService = moderationService;
  }

  async sendMessage(input: SendChatMessageInput): Promise<PublicChatMessageDto> {
    if (input.user.role !== 'fan') {
      throw new AppError(
        'Only fan accounts can post messages in Fan Chat.',
        403,
        'FORBIDDEN'
      );
    }

    const matchId = sanitizeMatchId(input.rawMatchId);
    const cleanedText = normalizeChatText(input.text);

    if (!cleanedText) {
      throw new AppError('Message text cannot be empty.', 400, 'VALIDATION_ERROR');
    }

    if (cleanedText.length > CHAT_MAX_MESSAGE_LENGTH) {
      throw new AppError(
        `Message must be ${CHAT_MAX_MESSAGE_LENGTH} characters or fewer.`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const match = await this.matchRepository.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError('Match');
    }

    // Run Gemini AI moderation BEFORE saving to MongoDB or broadcasting via WebSocket
    const moderation = await this.moderationService.moderateMessage(cleanedText);
    if (!moderation.allowed) {
      throw new AppError(
        moderation.reason ||
          'Your message violates community guidelines and was not posted.',
        422,
        'MESSAGE_MODERATED'
      );
    }

    const saved = await this.chatRepository.create({
      userId: input.user.id,
      matchId,
      username: input.user.name,
      text: cleanedText,
      moderationStatus: 'approved',
    });

    const publicMessage = toPublicChatMessage(saved);
    const event: ChatBroadcastEvent = { matchId, message: publicMessage };
    this.emit('chatMessage', event);

    return publicMessage;
  }

  async getMessages(
    rawMatchId: string,
    options: { limit?: number; before?: string } = {}
  ): Promise<ChatHistoryResponse> {
    const matchId = sanitizeMatchId(rawMatchId);
    const match = await this.matchRepository.findByMatchId(matchId);
    if (!match) {
      throw createNotFoundError('Match');
    }

    const limit = Math.min(
      CHAT_DEFAULT_PAGE_LIMIT,
      Math.max(1, Math.floor(options.limit ?? CHAT_DEFAULT_PAGE_LIMIT))
    );
    const page = await this.chatRepository.findApprovedByMatch(matchId, {
      limit,
      before: options.before,
    });

    const messages = page.messages.map(toPublicChatMessage);

    return {
      matchId,
      messages,
      count: messages.length,
      hasMore: page.hasMore,
      nextCursor: page.nextCursor,
    };
  }
}

export const chatService = new ChatService();
