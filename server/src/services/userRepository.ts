import { isDatabaseConnected } from '../config/database';
import { IUser, IUserDocument, User, UserRole } from '../models/User';
import { createDatabaseUnavailableError } from '../utils/errors';

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  avatar?: string;
}

export interface UserRepository {
  findByEmail(email: string, includePassword?: boolean): Promise<IUser | null>;
  findById(id: string): Promise<IUser | null>;
  create(input: CreateUserInput): Promise<IUser>;
  countAll(): Promise<number>;
}

function mapDocToUser(doc: IUserDocument): IUser {
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    password: doc.password,
    role: doc.role,
    ...(doc.avatar ? { avatar: doc.avatar } : {}),
    totalPoints: doc.totalPoints,
    createdAt: doc.createdAt,
  };
}

export class MongoUserRepository implements UserRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw createDatabaseUnavailableError();
    }
  }

  async findByEmail(email: string, includePassword = false): Promise<IUser | null> {
    this.ensureConnected();
    const normalized = email.trim().toLowerCase();
    const query = User.findOne({ email: normalized });
    if (includePassword) {
      query.select('+password');
    }
    const doc = await query.exec();
    return doc ? mapDocToUser(doc) : null;
  }

  async findById(id: string): Promise<IUser | null> {
    this.ensureConnected();
    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      return null;
    }
    const doc = await User.findById(id).exec();
    return doc ? mapDocToUser(doc) : null;
  }

  async create(input: CreateUserInput): Promise<IUser> {
    this.ensureConnected();
    const doc = await User.create({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
      role: input.role,
      ...(input.avatar ? { avatar: input.avatar } : {}),
      totalPoints: 0,
    });
    return mapDocToUser(doc);
  }

  async countAll(): Promise<number> {
    this.ensureConnected();
    return User.countDocuments().exec();
  }
}

export const userRepository = new MongoUserRepository();
