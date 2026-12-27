import mongoose, { Document, Model, Schema } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'open' | 'locked' | 'scored';

export interface IPrediction {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number;
  status: PredictionStatus;
  actualRuns?: number;
  createdAt: Date;
  scoredAt?: Date;
}

export interface IPredictionDocument extends Omit<IPrediction, 'id'>, Document {}

const predictionSchema = new Schema<IPredictionDocument>(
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
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
    over: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
    },
    bucket: {
      type: String,
      enum: ['0-5', '6-10', '11+'],
      required: true,
    },
    points: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 10,
    },
    status: {
      type: String,
      enum: ['open', 'locked', 'scored'],
      required: true,
      default: 'open',
      index: true,
    },
    actualRuns: {
      type: Number,
      min: 0,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    scoredAt: {
      type: Date,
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

// Strictly prevent a user from submitting multiple predictions for the same over
predictionSchema.index({ userId: 1, matchId: 1, innings: 1, over: 1 }, { unique: true });
predictionSchema.index({ matchId: 1, innings: 1, over: 1, status: 1 });

export const Prediction: Model<IPredictionDocument> =
  (mongoose.models.Prediction as Model<IPredictionDocument>) ||
  mongoose.model<IPredictionDocument>('Prediction', predictionSchema);
