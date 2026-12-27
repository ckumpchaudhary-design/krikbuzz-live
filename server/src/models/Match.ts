import mongoose, { Document, Model, Schema } from 'mongoose';

export type MatchStatus = 'upcoming' | 'live' | 'completed';

export interface FirstInningsSnapshot {
  battingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
}

export interface IMatch {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: MatchStatus;
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  runRate: number;
  target?: number;
  striker?: string;
  nonStriker?: string;
  currentBowler?: string;
  nextBatterIndex?: number;
  bowlerIndex?: number;
  firstInnings?: FirstInningsSnapshot;
  winner?: string;
  resultSummary?: string;
  lastSeq?: number;
  cycleNumber?: number;
  createdAt: Date;
  updatedAt?: Date;
}

export interface IMatchDocument extends IMatch, Document {}

const firstInningsSchema = new Schema<FirstInningsSnapshot>(
  {
    battingTeam: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0 },
    overs: { type: String, required: true },
  },
  { _id: false }
);

const matchSchema = new Schema<IMatchDocument>(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    teamA: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    teamB: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    matchType: {
      type: String,
      default: 'T20',
      trim: true,
    },
    oversLimit: {
      type: Number,
      default: 20,
      min: 1,
      max: 50,
    },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'completed'],
      default: 'upcoming',
      required: true,
      index: true,
    },
    innings: {
      type: Number,
      required: true,
      min: 0,
      max: 4,
      default: 0,
    },
    battingTeam: {
      type: String,
      trim: true,
    },
    bowlingTeam: {
      type: String,
      trim: true,
    },
    runs: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    wickets: {
      type: Number,
      required: true,
      min: 0,
      max: 10,
      default: 0,
    },
    legalBalls: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    runRate: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    target: {
      type: Number,
      min: 1,
    },
    striker: {
      type: String,
      trim: true,
    },
    nonStriker: {
      type: String,
      trim: true,
    },
    currentBowler: {
      type: String,
      trim: true,
    },
    nextBatterIndex: {
      type: Number,
      min: 0,
      max: 11,
      default: 2,
    },
    bowlerIndex: {
      type: Number,
      min: 0,
      max: 10,
      default: 0,
    },
    firstInnings: {
      type: firstInningsSchema,
    },
    winner: {
      type: String,
      trim: true,
    },
    resultSummary: {
      type: String,
      trim: true,
      maxlength: 240,
    },
    lastSeq: {
      type: Number,
      min: 0,
      default: 0,
    },
    cycleNumber: {
      type: Number,
      min: 1,
      default: 1,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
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

export const Match: Model<IMatchDocument> =
  (mongoose.models.Match as Model<IMatchDocument>) ||
  mongoose.model<IMatchDocument>('Match', matchSchema);
