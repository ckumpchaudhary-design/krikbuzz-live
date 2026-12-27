import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { SafeUserDto } from '../models/User';
import { AuthService, authService as defaultAuthService } from '../services/authService';
import { AppError } from '../utils/errors';
import { parseCookieHeader, verifyAuthToken } from '../utils/jwt';

export interface AuthenticatedRequest extends Request {
  user?: SafeUserDto;
}

function extractToken(req: Request): { token: string | null; fromCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) {
      return { token: bearerToken, fromCookie: false };
    }
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[env.authCookieName];
  if (cookieToken) {
    return { token: cookieToken, fromCookie: true };
  }

  return { token: null, fromCookie: false };
}

/**
 * Verifies Origin header on cookie-authenticated state-changing requests.
 */
function verifyOriginForCookieMutation(req: Request): boolean {
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (!mutating) return true;

  const origin = req.headers.origin;
  if (origin && env.corsOrigins.includes(origin)) {
    return true;
  }

  // Allow explicit custom header for same-origin/API tools
  if (req.headers['x-requested-with'] === 'KrikbuzzLive') {
    return true;
  }

  return false;
}

export function createAuthMiddleware(service: AuthService = defaultAuthService) {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const { token, fromCookie } = extractToken(req);
      if (!token) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      if (fromCookie && !verifyOriginForCookieMutation(req)) {
        throw new AppError('Invalid request origin.', 403, 'CSRF_ORIGIN_MISMATCH');
      }

      const payload = verifyAuthToken(token);
      // Always fetch authoritative user & role from DB — never trust client-supplied roles
      const safeUser = await service.getUserById(payload.sub);
      req.user = safeUser;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const authMiddleware = createAuthMiddleware(defaultAuthService);

export function adminMiddleware(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    return;
  }

  if (req.user.role !== 'admin') {
    next(new AppError('Administrator access required.', 403, 'FORBIDDEN'));
    return;
  }

  next();
}

export function fanMiddleware(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    return;
  }

  if (req.user.role !== 'fan') {
    next(new AppError('Only fan accounts can post messages in Fan Chat.', 403, 'FORBIDDEN'));
    return;
  }

  next();
}
