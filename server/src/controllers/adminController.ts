import { NextFunction, Response } from 'express';
import { isDatabaseConnected } from '../config/database';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { CommentarySource } from '../models/Ball';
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

function parseLimit(raw: unknown, fallback = 50): number {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return Math.min(100, Math.max(1, raw));
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    return Math.min(100, Math.max(1, Number.parseInt(raw, 10)));
  }
  return fallback;
}

function parseOptionalString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

export function createAdminController(
  authService: AuthService = defaultAuthService,
  systemService: AdminSystemService = defaultAdminSystemService,
  auditService: AdminAuditService = defaultAdminAuditService,
  simulator: BallSimulatorService = defaultBallSimulator
) {
  return {
    async getOverview(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const simulatorStatus = simulator.getStatus();
        const dbConnected = isDatabaseConnected();
        const fallbackUserCount = await authService.getUserCount();

        let counts = {
          totalUsers: fallbackUserCount,
          totalMatches: 0,
          totalDeliveries: 0,
          totalPredictions: 0,
          totalChatMessages: 0,
          totalSummaries: 0,
          commentaryStatus: { ai: 0, fallback: 0, pending: 0 },
        };
        let demoMatch = null;
        let recentActivity: Awaited<ReturnType<AdminAuditService['listLogs']>> = [];

        if (dbConnected) {
          const [loadedCounts, loadedDemoMatch, loadedActivity] = await Promise.all([
            systemService.getSystemCounts(),
            systemService.getDemoMatch(),
            auditService.listLogs({ limit: 15 }),
          ]);
          counts = {
            ...loadedCounts,
            totalUsers: loadedCounts.totalUsers ?? fallbackUserCount,
          };
          demoMatch = loadedDemoMatch;
          recentActivity = loadedActivity;
        } else {
          // Support injected in-memory test repositories when MongoDB is disconnected
          try {
            const loadedCounts = await systemService.getSystemCounts();
            counts = {
              ...loadedCounts,
              totalUsers: loadedCounts.totalUsers ?? fallbackUserCount,
            };
          } catch (err) {
            if ((err as { code?: string })?.code !== 'DATABASE_UNAVAILABLE') {
              throw err;
            }
          }
          try {
            demoMatch = await systemService.getDemoMatch();
          } catch (err) {
            if ((err as { code?: string })?.code !== 'DATABASE_UNAVAILABLE') {
              throw err;
            }
          }
          try {
            recentActivity = await auditService.listLogs({ limit: 15 });
          } catch (err) {
            if ((err as { code?: string })?.code !== 'DATABASE_UNAVAILABLE') {
              throw err;
            }
          }
        }

        res.status(200).json({
          admin: req.user,
          databaseConnected: dbConnected,
          stats: counts,
          demoMatch,
          simulator: simulatorStatus,
          simulationStatus: simulatorStatus.running ? 'running' : 'paused',
          recentActivity,
          message: dbConnected
            ? 'Admin dashboard access verified.'
            : 'Admin dashboard access verified. MongoDB is not connected.',
        });
      } catch (error) {
        next(error);
      }
    },

    async listMatches(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const matches = await systemService.listMatches(limit);
        res.status(200).json({
          count: matches.length,
          simulator: simulator.getStatus(),
          matches,
        });
      } catch (error) {
        next(error);
      }
    },

    async getMatchBalls(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const matchId = req.params.id;
        const limit = parseLimit(req.query.limit, 50);
        const balls = await systemService.listBalls(matchId, limit);
        res.status(200).json({
          matchId,
          count: balls.length,
          balls,
        });
      } catch (error) {
        next(error);
      }
    },

    async listPredictions(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const matchId = parseOptionalString(req.query.matchId);
        const predictions = await systemService.listPredictions({ matchId, limit });
        res.status(200).json({
          count: predictions.length,
          predictions,
        });
      } catch (error) {
        next(error);
      }
    },

    async listChatMessages(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const matchId = parseOptionalString(req.query.matchId);
        const messages = await systemService.listChatMessages({ matchId, limit });
        res.status(200).json({
          count: messages.length,
          messages,
        });
      } catch (error) {
        next(error);
      }
    },

    async listSummaries(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const matchId = parseOptionalString(req.query.matchId);
        const summaries = await systemService.listSummaries({ matchId, limit });
        res.status(200).json({
          count: summaries.length,
          summaries,
        });
      } catch (error) {
        next(error);
      }
    },

    async getCommentaryStatus(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const matchId = parseOptionalString(req.query.matchId);
        const sourceRaw = parseOptionalString(req.query.source);
        const source =
          sourceRaw === 'ai' || sourceRaw === 'fallback' || sourceRaw === 'pending'
            ? (sourceRaw as CommentarySource)
            : undefined;
        const result = await systemService.listCommentaryStatus({ matchId, source, limit });
        res.status(200).json({
          counts: result.counts,
          count: result.balls.length,
          balls: result.balls,
        });
      } catch (error) {
        next(error);
      }
    },

    async listAuditLogs(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const limit = parseLimit(req.query.limit, 50);
        const action = parseOptionalString(req.query.action);
        const logs = await auditService.listLogs({ limit, action });
        res.status(200).json({
          count: logs.length,
          logs,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

export const adminController = createAdminController(
  defaultAuthService,
  defaultAdminSystemService,
  defaultAdminAuditService,
  defaultBallSimulator
);
