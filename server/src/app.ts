import cors, { CorsOptions } from 'cors';
import express, { Express, NextFunction, Request, Response } from 'express';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRateLimiter } from './middleware/rateLimiter';
import { rejectUnsafeInput } from './middleware/sanitizeInput';
import { createApiRouter } from './routes';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from './services/adminAuditService';
import {
  AdminSystemService,
  adminSystemService as defaultAdminSystemService,
} from './services/adminSystemService';
import { AuthService, authService as defaultAuthService } from './services/authService';
import {
  ballSimulator as defaultBallSimulator,
  BallSimulatorService,
} from './services/ballSimulator';
import {
  AiCommentaryService,
  aiCommentaryService as defaultAiCommentaryService,
} from './services/aiCommentaryService';
import { chatService as defaultChatService, ChatService } from './services/chatService';
import { matchService as defaultMatchService, MatchService } from './services/matchService';
import {
  predictionService as defaultPredictionService,
  PredictionService,
} from './services/predictionService';
import { AppError } from './utils/errors';

export interface CreateAppOptions {
  authService?: AuthService;
  matchService?: MatchService;
  ballSimulator?: BallSimulatorService;
  predictionService?: PredictionService;
  chatService?: ChatService;
  aiCommentaryService?: AiCommentaryService;
  adminSystemService?: AdminSystemService;
  adminAuditService?: AdminAuditService;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const resolvedAuthService = options.authService ?? defaultAuthService;
  const resolvedMatchService = options.matchService ?? defaultMatchService;
  const resolvedSimulator = options.ballSimulator ?? defaultBallSimulator;
  const resolvedPredictionService = options.predictionService ?? defaultPredictionService;
  const resolvedChatService = options.chatService ?? defaultChatService;
  const resolvedAiCommentaryService =
    options.aiCommentaryService ?? defaultAiCommentaryService;
  const resolvedAdminSystemService = options.adminSystemService ?? defaultAdminSystemService;
  const resolvedAdminAuditService = options.adminAuditService ?? defaultAdminAuditService;

  // Disable framework fingerprint header
  app.disable('x-powered-by');

  // Hardened security headers for JSON API responses
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (env.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict allowlist CORS configuration (required for HttpOnly cookie credentials)
  const corsOptions: CorsOptions = {
    origin: (origin, callback) => {
      if (!origin || env.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError('Origin not allowed by CORS policy.', 403, 'CORS_ORIGIN_DENIED'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    credentials: true,
    maxAge: 600,
  };
  app.use(cors(corsOptions));

  // Stricter payload caps for Fan Chat and Ask the Match submissions
  app.use('/api/matches/:id/chat', express.json({ limit: '4kb' }));
  app.use('/api/matches/:id/ask', express.json({ limit: '4kb' }));

  // Parse JSON payloads with strict body size cap
  app.use(express.json({ limit: '100kb' }));

  // Block MongoDB operator injection ($gt/$ne/dotted keys) and prototype pollution keys
  app.use(rejectUnsafeInput);

  // Rate limit all /api routes
  const apiRateLimiter = createRateLimiter({
    windowMs: env.rateLimitWindowMs,
    maxRequests: env.rateLimitMaxRequests,
  });
  app.use('/api', apiRateLimiter);

  // Mount REST API routes
  app.use(
    '/api',
    createApiRouter(
      resolvedAuthService,
      resolvedMatchService,
      resolvedSimulator,
      resolvedPredictionService,
      resolvedChatService,
      resolvedAiCommentaryService,
      resolvedAdminSystemService,
      resolvedAdminAuditService
    )
  );

  // Centralized 404 and error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
