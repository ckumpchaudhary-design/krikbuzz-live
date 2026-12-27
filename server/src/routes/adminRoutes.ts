import { Router } from 'express';
import { createAdminController } from '../controllers/adminController';
import { adminMiddleware, createAuthMiddleware } from '../middleware/authMiddleware';
import {
  handleValidationErrors,
  validateAdminAuditQuery,
  validateAdminCommentaryQuery,
  validateAdminListQuery,
  validateMatchIdParam,
} from '../middleware/validateRequest';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from '../services/adminAuditService';
import {
  AdminSystemService,
  adminSystemService as defaultAdminSystemService,
} from '../services/adminSystemService';
import { AuthService, authService as defaultAuthService } from '../services/authService';
import {
  ballSimulator as defaultBallSimulator,
  BallSimulatorService,
} from '../services/ballSimulator';

export function createAdminRouter(
  service: AuthService = defaultAuthService,
  systemService: AdminSystemService = defaultAdminSystemService,
  auditService: AdminAuditService = defaultAdminAuditService,
  simulator: BallSimulatorService = defaultBallSimulator
): Router {
  const router = Router();
  const controller = createAdminController(service, systemService, auditService, simulator);
  const authGuard = createAuthMiddleware(service);

  // Strictly protect every admin endpoint with JWT auth + DB-verified admin role
  router.use(authGuard, adminMiddleware);

  router.get('/overview', controller.getOverview);

  router.get(
    '/matches',
    validateAdminListQuery,
    handleValidationErrors,
    controller.listMatches
  );

  router.get(
    '/matches/:id/balls',
    [...validateMatchIdParam, ...validateAdminListQuery],
    handleValidationErrors,
    controller.getMatchBalls
  );

  router.get(
    '/predictions',
    validateAdminListQuery,
    handleValidationErrors,
    controller.listPredictions
  );

  router.get(
    '/chat',
    validateAdminListQuery,
    handleValidationErrors,
    controller.listChatMessages
  );

  router.get(
    '/summaries',
    validateAdminListQuery,
    handleValidationErrors,
    controller.listSummaries
  );

  router.get(
    '/commentary',
    validateAdminCommentaryQuery,
    handleValidationErrors,
    controller.getCommentaryStatus
  );

  router.get(
    '/audit-logs',
    validateAdminAuditQuery,
    handleValidationErrors,
    controller.listAuditLogs
  );

  return router;
}

export default createAdminRouter(
  defaultAuthService,
  defaultAdminSystemService,
  defaultAdminAuditService,
  defaultBallSimulator
);
