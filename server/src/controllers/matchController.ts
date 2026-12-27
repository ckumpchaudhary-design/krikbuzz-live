import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { MatchStatus } from '../models/Match';
import {
  AdminAuditService,
  adminAuditService as defaultAdminAuditService,
} from '../services/adminAuditService';
import {
  ballSimulator as defaultBallSimulator,
  BallSimulatorService,
} from '../services/ballSimulator';
import { matchService as defaultMatchService, MatchService } from '../services/matchService';
import { DEMO_MATCH_ID } from '../services/scoringEngine';
import { AppError } from '../utils/errors';
import { formatLegalBallsToOvers, sanitizeMatchId } from '../utils/runRate';

export type SimulateAction = 'start' | 'stop' | 'step' | 'restart';

export function createMatchController(
  service: MatchService = defaultMatchService,
  simulator: BallSimulatorService = defaultBallSimulator,
  auditService: AdminAuditService = defaultAdminAuditService
) {
  return {
    listMatches: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const status = req.query.status as MatchStatus | undefined;
        const matches = await service.listMatches(status);
        res.status(200).json({
          count: matches.length,
          matches,
        });
      } catch (error) {
        next(error);
      }
    },

    getMatchById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const match = await service.getMatchById(req.params.id);
        res.status(200).json({ match });
      } catch (error) {
        next(error);
      }
    },

    getMatchBalls: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const sinceParam = req.query.since;
        const since =
          typeof sinceParam === 'number'
            ? sinceParam
            : typeof sinceParam === 'string' && sinceParam.length > 0
              ? Number.parseInt(sinceParam, 10)
              : 0;

        const payload = await service.getMatchBalls(req.params.id, since);
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },

    simulateMatch: async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const matchId = sanitizeMatchId(req.params.id);
        const adminId = req.user?.id ?? 'unknown';

        if (matchId !== DEMO_MATCH_ID) {
          throw new AppError(
            `Simulation is only available for the "${DEMO_MATCH_ID}" match.`,
            400,
            'SIMULATION_UNSUPPORTED_MATCH'
          );
        }

        const rawAction =
          typeof req.body?.action === 'string' ? req.body.action.trim().toLowerCase() : 'step';
        const action = rawAction as SimulateAction;

        if (action === 'start') {
          const simulatorStatus = await simulator.start();
          const match = await service.getMatchById(matchId);
          await auditService.record({
            adminId,
            action: 'simulator_start',
            target: `match:${matchId}`,
            metadata: {
              running: simulatorStatus.running,
              intervalMs: simulatorStatus.intervalMs,
              lastSeq: simulatorStatus.lastSeq,
            },
          });
          res.status(200).json({
            action: 'start',
            simulator: simulatorStatus,
            match,
          });
          return;
        }

        if (action === 'stop') {
          const simulatorStatus = simulator.stop();
          const match = await service.getMatchById(matchId);
          await auditService.record({
            adminId,
            action: 'simulator_stop',
            target: `match:${matchId}`,
            metadata: {
              running: simulatorStatus.running,
              lastSeq: simulatorStatus.lastSeq,
            },
          });
          res.status(200).json({
            action: 'stop',
            simulator: simulatorStatus,
            match,
          });
          return;
        }

        if (action === 'restart') {
          const restarted = await simulator.restartDemo();
          const simulatorStatus = simulator.getStatus();
          await auditService.record({
            adminId,
            action: 'simulator_restart',
            target: `match:${matchId}`,
            metadata: {
              archivedMatchId: restarted.archivedMatchId,
              cycleNumber: restarted.newMatch.cycleNumber ?? 1,
            },
          });
          res.status(200).json({
            action: 'restart',
            archivedMatchId: restarted.archivedMatchId,
            simulator: simulatorStatus,
            match: {
              ...restarted.newMatch,
              overs: formatLegalBallsToOvers(restarted.newMatch.legalBalls),
            },
          });
          return;
        }

        const step = await simulator.stepOnce();
        await auditService.record({
          adminId,
          action: 'simulator_step',
          target: `match:${matchId}`,
          metadata: {
            stepAction: step.action,
            seq: step.ball?.seq,
            innings: step.match.innings,
          },
        });
        res.status(200).json({
          action: step.action,
          simulator: simulator.getStatus(),
          match: {
            ...step.match,
            overs: formatLegalBallsToOvers(step.match.legalBalls),
          },
          ...(step.ball ? { ball: step.ball } : {}),
          ...(step.archivedMatchId ? { archivedMatchId: step.archivedMatchId } : {}),
          ...(typeof step.inningsTransitioned === 'boolean'
            ? { inningsTransitioned: step.inningsTransitioned }
            : {}),
          ...(typeof step.matchCompleted === 'boolean'
            ? { matchCompleted: step.matchCompleted }
            : {}),
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createMatchController();

export const listMatches = defaultController.listMatches;
export const getMatchById = defaultController.getMatchById;
export const getMatchBalls = defaultController.getMatchBalls;
export const simulateMatch = defaultController.simulateMatch;

