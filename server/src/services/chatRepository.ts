import mongoose from 'mongoose';
import { isDatabaseConnected } from '../config/database';
import {
  ChatMessage,
  ChatModerationStatus,
  IChatMessage,
} from '../models/ChatMessage';
import { createDatabaseUnavailableError } from '../utils/errors';

export interface CreateChatMessageInput {
  userId: string;
  matchId: string;
  username: string;
  text: string;
  moderationStatus: ChatModerationStatus;
}

export interface ChatHistoryQuery {
  limit: number;
  before?: string;
}

export interface ChatHistoryPage {
  messages: IChatMessage[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ChatRepository {
  create(input: CreateChatMessageInput): Promise<IChatMessage>;
  findApprovedByMatch(matchId: string, query: ChatHistoryQuery): Promise<ChatHistoryPage>;
}

/**
 * MongoDB repository for Fan Chat messages.
 * Supports deterministic reverse-chronological cursor pagination returning up
 * to 50 approved messages ordered oldest -> newest for chat rendering.
 */
export class MongoChatRepository implements ChatRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async create(input: CreateChatMessageInput): Promise<IChatMessage> {
    this.ensureConnected();
    const doc = await ChatMessage.create({
      userId: input.userId,
      matchId: input.matchId,
      username: input.username,
      text: input.text,
      moderationStatus: input.moderationStatus,
    });

    return {
      id: String(doc._id),
      userId: doc.userId,
      matchId: doc.matchId,
      username: doc.username,
      text: doc.text,
      moderationStatus: doc.moderationStatus,
      createdAt: doc.createdAt,
    };
  }

  async findApprovedByMatch(
    matchId: string,
    query: ChatHistoryQuery
  ): Promise<ChatHistoryPage> {
    this.ensureConnected();
    const limit = Math.min(50, Math.max(1, Math.floor(query.limit)));
    const filter: Record<string, unknown> = {
      matchId,
      moderationStatus: 'approved',
    };

    if (query.before) {
      const trimmed = query.before.trim();
      if (mongoose.Types.ObjectId.isValid(trimmed) && /^[a-fA-F0-9]{24}$/.test(trimmed)) {
        const cursorDoc = await ChatMessage.findOne({ _id: trimmed, matchId })
          .select('createdAt _id')
          .lean<{ _id: mongoose.Types.ObjectId; createdAt: Date } | null>()
          .exec();
        if (cursorDoc) {
          filter.$or = [
            { createdAt: { $lt: cursorDoc.createdAt } },
            { createdAt: cursorDoc.createdAt, _id: { $lt: cursorDoc._id } },
          ];
        }
      } else {
        const parsedDate = new Date(trimmed);
        if (!Number.isNaN(parsedDate.getTime())) {
          filter.createdAt = { $lt: parsedDate };
        }
      }
    }

    const docs = await ChatMessage.find(filter)
      .select('userId matchId username text moderationStatus createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean<Array<Omit<IChatMessage, 'id'> & { _id: mongoose.Types.ObjectId }>>()
      .exec();

    const hasMore = docs.length > limit;
    const pageDocs = hasMore ? docs.slice(0, limit) : docs;

    // Reverse to chronological order (oldest -> newest) for display
    const messages: IChatMessage[] = pageDocs.reverse().map((doc) => ({
      id: String(doc._id),
      userId: doc.userId,
      matchId: doc.matchId,
      username: doc.username,
      text: doc.text,
      moderationStatus: doc.moderationStatus,
      createdAt: doc.createdAt,
    }));

    const nextCursor = hasMore && messages.length > 0 ? messages[0].id : null;

    return {
      messages,
      hasMore,
      nextCursor,
    };
  }
}

export const mongoChatRepository = new MongoChatRepository();
