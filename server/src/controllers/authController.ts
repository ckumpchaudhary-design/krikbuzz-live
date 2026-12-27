import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from '../services/adminAuditService';
import { AuthService, authService as defaultAuthService } from '../services/authService';
import { clearAuthCookie, setAuthCookie } from '../utils/jwt';

export function createAuthController(
  service: AuthService = defaultAuthService,
  auditService: AdminAuditService = defaultAdminAuditService
) {
  return {
    async signup(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        // Explicitly pick only allowed fields — ignore any client-supplied "role"
        const { name, email, password } = req.body as {
          name: string;
          email: string;
          password: string;
        };

        const result = await service.signup({ name, email, password });
        setAuthCookie(res, result.token);

        res.status(201).json({
          token: result.token,
          user: result.user,
        });
      } catch (error) {
        next(error);
      }
    },

    async login(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { email, password } = req.body as {
          email: string;
          password: string;
        };

        const result = await service.login({ email, password });
        setAuthCookie(res, result.token);

        if (result.user.role === 'admin') {
          await auditService.record({
            adminId: result.user.id,
            action: 'admin_login',
            target: 'auth',
            metadata: {
              email: result.user.email,
              role: result.user.role,
            },
          });
        }

        res.status(200).json({
          token: result.token,
          user: result.user,
        });
      } catch (error) {
        next(error);
      }
    },

    async logout(_req: Request, res: Response): Promise<void> {
      clearAuthCookie(res);
      res.status(200).json({
        message: 'Signed out successfully.',
      });
    },

    async me(req: AuthenticatedRequest, res: Response): Promise<void> {
      res.status(200).json({
        user: req.user,
      });
    },
  };
}

export const authController = createAuthController(defaultAuthService);
