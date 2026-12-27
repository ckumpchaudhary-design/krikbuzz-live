import { Router } from 'express';
import { env } from '../config/env';
import { createAiController } from '../controllers/aiController';
import { createChatController } from '../controllers/chatController';
import { createMatchController } from '../controllers/matchController';
import { createPredictionController } from '../controllers/predictionController';
import {
  adminMiddleware,
  createAuthMiddleware,
  fanMiddleware,
} from '../middleware/authMiddleware';
import { createUserChatRateLimiter } from '../middleware/chatRateLimiter';
import {
  handleValidationErrors,
  validateAskBody,
  validateBallsQuery,
  validateChatBody,
  validateChatQuery,
  validateMatchesQuery,
  validateMatchIdParam,
  validatePredictionBody,
  validateSimulateBody,
} from '../middleware/validateRequest';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from '../services/adminAuditService';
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

export function createMatchRouter(
  authService: AuthService = defaultAuthService,
  matchService: MatchService = defaultMatchService,
  simulator: BallSimulatorService = defaultBallSimulator,
  predictionService: PredictionService = defaultPredictionService,
  chatService: ChatService = defaultChatService,
  aiCommentaryService: AiCommentaryService = defaultAiCommentaryService,
  adminAuditService: AdminAuditService = defaultAdminAuditService
): Router {
  const router = Router();
  const controller = createMatchController(matchService, simulator, adminAuditService);
  const predictionController = createPredictionController(predictionService);
  const chatController = createChatController(chatService);
  const aiController = createAiController(aiCommentaryService);
  const authMiddleware = createAuthMiddleware(authService);
  const chatRateLimiter = createUserChatRateLimiter({
    windowMs: env.chatRateLimitWindowMs,
    maxMessages: env.chatRateLimitMaxMessages,
  });

  router.get('/', validateMatchesQuery, handleValidationErrors, controller.listMatches);

  router.get('/:id', validateMatchIdParam, handleValidationErrors, controller.getMatchById);

  router.get(
    '/:id/balls',
    [...validateMatchIdParam, ...validateBallsQuery],
    handleValidationErrors,
    controller.getMatchBalls
  );

  // Fan Chat history & AI-moderated submission (fan-only, 5 msgs / 10s per user)
  router.get(
    '/:id/chat',
    [...validateMatchIdParam, ...validateChatQuery],
    handleValidationErrors,
    chatController.getMessages
  );

  router.post(
    '/:id/chat',
    authMiddleware,
    fanMiddleware,
    [...validateMatchIdParam, ...validateChatBody],
    handleValidationErrors,
    chatRateLimiter,
    chatController.sendMessage
  );

  // Prediction state & submission
  router.get(
    '/:id/predictions/state',
    validateMatchIdParam,
    handleValidationErrors,
    predictionController.getPredictionState
  );

  router.get(
    '/:id/predictions/me',
    authMiddleware,
    validateMatchIdParam,
    handleValidationErrors,
    predictionController.getMyPredictions
  );

  router.post(
    '/:id/predictions',
    authMiddleware,
    [...validateMatchIdParam, ...validatePredictionBody],
    handleValidationErrors,
    predictionController.submitPrediction
  );

  // Match leaderboard
  router.get(
    '/:id/leaderboard',
    validateMatchIdParam,
    handleValidationErrors,
    predictionController.getMatchLeaderboard
  );

  // Ask the Match AI assistant (strictly grounded in MongoDB match facts)
  router.post(
    '/:id/ask',
    [...validateMatchIdParam, ...validateAskBody],
    handleValidationErrors,
    aiController.askMatch
  );

  // Stored AI innings summaries
  router.get(
    '/:id/summaries',
    validateMatchIdParam,
    handleValidationErrors,
    aiController.getSummaries
  );

  // Admin-only simulation control endpoint (fans receive 403, unauthenticated receive 401)
  router.post(
    '/:id/simulate',
    authMiddleware,
    adminMiddleware,
    [...validateMatchIdParam, ...validateSimulateBody],
    handleValidationErrors,
    controller.simulateMatch
  );

  return router;
}

export default createMatchRouter();

