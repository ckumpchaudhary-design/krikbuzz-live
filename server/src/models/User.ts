import mongoose, { Document, Model, Schema } from 'mongoose';

export type UserRole = 'fan' | 'admin';

export interface IUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: UserRole;
  avatar?: string;
  totalPoints: number;
  createdAt: Date;
}

export interface SafeUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar?: string;
  totalPoints: number;
  createdAt: string;
}

export interface IUserDocument extends Omit<IUser, 'id'>, Document {}

const userSchema = new Schema<IUserDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true,
      maxlength: 160,
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['fan', 'admin'],
      default: 'fan',
      required: true,
    },
    avatar: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    totalPoints: {
      type: Number,
      default: 0,
      min: 0,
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
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.password;
        return ret;
      },
    },
  }
);

export const User: Model<IUserDocument> =
  (mongoose.models.User as Model<IUserDocument>) ||
  mongoose.model<IUserDocument>('User', userSchema);
