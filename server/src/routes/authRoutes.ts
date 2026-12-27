import { Router } from 'express';
import { env } from '../config/env';
import { createAuthController } from '../controllers/authController';
import { createAuthMiddleware } from '../middleware/authMiddleware';
import { createRateLimiter } from '../middleware/rateLimiter';
import {
  handleValidationErrors,
  validateLoginBody,
  validateSignupBody,
} from '../middleware/validateRequest';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from '../services/adminAuditService';
import { AuthService, authService as defaultAuthService } from '../services/authService';

export function createAuthRouter(
  service: AuthService = defaultAuthService,
  auditService: AdminAuditService = defaultAdminAuditService
): Router {
  const router = Router();
  const controller = createAuthController(service, auditService);
  const authGuard = createAuthMiddleware(service);

  const authRateLimiter = createRateLimiter({
    windowMs: env.authRateLimitWindowMs,
    maxRequests: env.authRateLimitMaxRequests,
  });

  router.post(
    '/signup',
    authRateLimiter,
    validateSignupBody,
    handleValidationErrors,
    controller.signup
  );

  router.post(
    '/login',
    authRateLimiter,
    validateLoginBody,
    handleValidationErrors,
    controller.login
  );

  router.post('/logout', controller.logout);

  router.get('/me', authGuard, controller.me);

  return router;
}

export default createAuthRouter(defaultAuthService, defaultAdminAuditService);
