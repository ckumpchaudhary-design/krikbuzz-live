import mongoose, { Document, Model, Schema } from 'mongoose';

export type InningsSummarySource = 'ai' | 'fallback';

export interface IInningsSummary {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: InningsSummarySource;
  createdAt: Date;
}

export interface IInningsSummaryDocument extends IInningsSummary, Document {}

const inningsSummarySchema = new Schema<IInningsSummaryDocument>(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
    battingTeam: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    bowlingTeam: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    runs: {
      type: Number,
      required: true,
      min: 0,
    },
    wickets: {
      type: Number,
      required: true,
      min: 0,
      max: 10,
    },
    overs: {
      type: String,
      required: true,
      trim: true,
      maxlength: 16,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 800,
    },
    highlights: {
      type: [String],
      required: true,
      validate: {
        validator: (items: string[]) => Array.isArray(items) && items.length >= 1 && items.length <= 5,
        message: 'Innings summary must contain between 1 and 5 highlights.',
      },
    },
    source: {
      type: String,
      enum: ['ai', 'fallback'],
      required: true,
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

// Guarantee strictly one stored innings summary per (matchId, innings)
inningsSummarySchema.index({ matchId: 1, innings: 1 }, { unique: true });

export const InningsSummary: Model<IInningsSummaryDocument> =
  (mongoose.models.InningsSummary as Model<IInningsSummaryDocument>) ||
  mongoose.model<IInningsSummaryDocument>('InningsSummary', inningsSummarySchema);
