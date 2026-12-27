import { Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { IUser, SafeUserDto, UserRole } from '../models/User';
import { AppError } from './errors';

export interface AuthTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
}

export function signAuthToken(user: Pick<IUser, 'id' | 'role' | 'email'>): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
  };

  const options: SignOptions = {
    expiresIn: env.jwtExpiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };

  return jwt.sign(payload, env.jwtSecret, options);
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;

    if (
      typeof decoded.sub !== 'string' ||
      (decoded.role !== 'fan' && decoded.role !== 'admin') ||
      typeof decoded.email !== 'string'
    ) {
      throw new AppError('Invalid authentication token payload.', 401, 'INVALID_TOKEN');
    }

    return {
      sub: decoded.sub,
      role: decoded.role,
      email: decoded.email,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError('Authentication token has expired.', 401, 'TOKEN_EXPIRED');
    }
    throw new AppError('Invalid authentication token.', 401, 'INVALID_TOKEN');
  }
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(value);
      } catch {
        cookies[key] = value;
      }
    }
  }
  return cookies;
}

export function setAuthCookie(res: Response, token: string): void {
  const baseCookie = {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    maxAge: env.authCookieMaxAgeMs,
    path: '/',
  };

  if (env.isProduction) {
    // Express 4 doesn't type partitioned yet; append attribute explicitly for iframe compatibility
    res.cookie(env.authCookieName, token, baseCookie);
    const existing = res.getHeader('Set-Cookie');
    if (typeof existing === 'string' && !existing.includes('Partitioned')) {
      res.setHeader('Set-Cookie', `${existing}; Partitioned`);
    } else if (Array.isArray(existing)) {
      res.setHeader(
        'Set-Cookie',
        existing.map((c) =>
          c.startsWith(`${env.authCookieName}=`) && !c.includes('Partitioned')
            ? `${c}; Partitioned`
            : c
        )
      );
    }
    return;
  }

  res.cookie(env.authCookieName, token, baseCookie);
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(env.authCookieName, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  });
}

export function toSafeUserDto(user: Omit<IUser, 'password'> & { password?: string }): SafeUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.avatar ? { avatar: user.avatar } : {}),
    totalPoints: user.totalPoints,
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : String(user.createdAt),
  };
}
