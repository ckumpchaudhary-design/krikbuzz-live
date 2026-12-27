import { Router } from 'express';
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
import {
  AiCommentaryService,
  aiCommentaryService as defaultAiCommentaryService,
} from '../services/aiCommentaryService';
import { chatService as defaultChatService, ChatService } from '../services/chatService';
import { matchService as defaultMatchService, MatchService } from '../services/matchService';
import {
  predictionService as defaultPredictionService,
  PredictionService,
} from '../services/predictionService';
import { createAdminRouter } from './adminRoutes';
import { createAuthRouter } from './authRoutes';
import healthRoutes from './healthRoutes';
import { createMatchRouter } from './matchRoutes';

export function createApiRouter(
  service: AuthService = defaultAuthService,
  matchService: MatchService = defaultMatchService,
  simulator: BallSimulatorService = defaultBallSimulator,
  predictionService: PredictionService = defaultPredictionService,
  chatService: ChatService = defaultChatService,
  aiCommentaryService: AiCommentaryService = defaultAiCommentaryService,
  adminSystemService: AdminSystemService = defaultAdminSystemService,
  adminAuditService: AdminAuditService = defaultAdminAuditService
): Router {
  const router = Router();

  router.use('/health', healthRoutes);
  router.use('/auth', createAuthRouter(service, adminAuditService));
  router.use('/admin', createAdminRouter(service, adminSystemService, adminAuditService, simulator));
  router.use(
    '/matches',
    createMatchRouter(
      service,
      matchService,
      simulator,
      predictionService,
      chatService,
      aiCommentaryService,
      adminAuditService
    )
  );

  return router;
}

export default createApiRouter(defaultAuthService);
