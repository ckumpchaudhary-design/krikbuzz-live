import bcrypt from 'bcryptjs';
import { SafeUserDto } from '../models/User';
import { AppError } from '../utils/errors';
import { signAuthToken, toSafeUserDto } from '../utils/jwt';
import { userRepository, UserRepository } from './userRepository';

const BCRYPT_SALT_ROUNDS = 12;

export interface SignupPayload {
  name: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface AuthResult {
  token: string;
  user: SafeUserDto;
}

export class AuthService {
  constructor(private readonly repository: UserRepository) {}

  /**
   * Public user registration. ALWAYS assigns role: 'fan' — never trusts client role.
   */
  async signup(payload: SignupPayload): Promise<AuthResult> {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const existing = await this.repository.findByEmail(normalizedEmail, false);

    if (existing) {
      throw new AppError(
        'An account with this email address already exists.',
        409,
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const hashedPassword = await bcrypt.hash(payload.password, BCRYPT_SALT_ROUNDS);
    const created = await this.repository.create({
      name: payload.name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'fan',
    });

    const token = signAuthToken(created);
    return {
      token,
      user: toSafeUserDto(created),
    };
  }

  async login(payload: LoginPayload): Promise<AuthResult> {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const user = await this.repository.findByEmail(normalizedEmail, true);

    if (!user || !user.password) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const matches = await bcrypt.compare(payload.password, user.password);
    if (!matches) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const token = signAuthToken(user);
    return {
      token,
      user: toSafeUserDto(user),
    };
  }

  async getUserById(userId: string): Promise<SafeUserDto> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new AppError('User account not found.', 401, 'UNAUTHORIZED');
    }
    return toSafeUserDto(user);
  }

  async getUserCount(): Promise<number> {
    return this.repository.countAll();
  }

  /**
   * Internal admin provisioning helper for seed script only.
   * Never exposed via any public HTTP endpoint.
   */
  async provisionAdmin(payload: SignupPayload): Promise<{ created: boolean; user: SafeUserDto }> {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const existing = await this.repository.findByEmail(normalizedEmail, false);
    if (existing) {
      return { created: false, user: toSafeUserDto(existing) };
    }

    const hashedPassword = await bcrypt.hash(payload.password, BCRYPT_SALT_ROUNDS);
    const admin = await this.repository.create({
      name: payload.name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'admin',
    });

    return { created: true, user: toSafeUserDto(admin) };
  }
}

export const authService = new AuthService(userRepository);
