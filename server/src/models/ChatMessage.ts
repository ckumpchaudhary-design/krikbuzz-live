import mongoose, { Document, Model, Schema } from 'mongoose';

export type ChatModerationStatus = 'approved' | 'rejected';

export interface IChatMessage {
  id: string;
  userId: string;
  matchId: string;
  username: string;
  text: string;
  moderationStatus: ChatModerationStatus;
  createdAt: Date;
}

/**
 * Public-facing chat DTO — strictly omits userId, email, role, and internal metadata.
 */
export interface PublicChatMessageDto {
  id: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface IChatMessageDocument extends Omit<IChatMessage, 'id'>, Document {}

const chatMessageSchema = new Schema<IChatMessageDocument>(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'rejected'],
      required: true,
      default: 'approved',
      index: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
      index: true,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        delete ret._id;
        return ret;
      },
    },
  }
);

// Compound index for fast latest-50 retrieval and cursor pagination per match
chatMessageSchema.index({ matchId: 1, moderationStatus: 1, createdAt: -1, _id: -1 });
chatMessageSchema.index({ userId: 1, createdAt: -1 });

export function toPublicChatMessage(message: IChatMessage): PublicChatMessageDto {
  return {
    id: message.id,
    username: message.username,
    text: message.text,
    createdAt:
      message.createdAt instanceof Date
        ? message.createdAt.toISOString()
        : String(message.createdAt),
  };
}

export const ChatMessage: Model<IChatMessageDocument> =
  (mongoose.models.ChatMessage as Model<IChatMessageDocument>) ||
  mongoose.model<IChatMessageDocument>('ChatMessage', chatMessageSchema);
