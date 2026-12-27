import mongoose, { Document, Model, Schema } from 'mongoose';

export type BallExtraType = 'none' | 'wide' | 'no-ball';

export type CommentarySource = 'pending' | 'ai' | 'fallback';

export interface IBall {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: BallExtraType;
  isLegal?: boolean;
  wickets: number;
  dismissalType?: string;
  commentary: string;
  aiCommentary?: string;
  commentarySource?: CommentarySource;
  commentaryGeneratedAt?: Date;
  createdAt: Date;
}

export interface IBallDocument extends IBall, Document {}

const ballSchema = new Schema<IBallDocument>(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
    over: {
      type: Number,
      required: true,
      min: 0,
    },
    ball: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
    },
    batter: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    bowler: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    runs: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    extras: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    extraType: {
      type: String,
      enum: ['none', 'wide', 'no-ball'],
      default: 'none',
    },
    isLegal: {
      type: Boolean,
      default: true,
    },
    wickets: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
      default: 0,
    },
    dismissalType: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    commentary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },
    aiCommentary: {
      type: String,
      trim: true,
      maxlength: 400,
    },
    commentarySource: {
      type: String,
      enum: ['pending', 'ai', 'fallback'],
      default: 'pending',
    },
    commentaryGeneratedAt: {
      type: Date,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret._id;
        return ret;
      },
    },
  }
);

// Enforce unique ball sequence number per match
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

export const Ball: Model<IBallDocument> =
  (mongoose.models.Ball as Model<IBallDocument>) ||
  mongoose.model<IBallDocument>('Ball', ballSchema);
