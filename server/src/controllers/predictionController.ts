import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  predictionService as defaultPredictionService,
  PredictionService,
} from '../services/predictionService';
import { AppError } from '../utils/errors';

export function createPredictionController(
  service: PredictionService = defaultPredictionService
) {
  return {
    getPredictionState: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const state = await service.getMatchOverState(req.params.id);
        res.status(200).json(state);
      } catch (error) {
        next(error);
      }
    },

    submitPrediction: async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        if (!req.user) {
          throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
        }

        const prediction = await service.submitPrediction({
          user: req.user,
          rawMatchId: req.params.id,
          innings: Number(req.body.innings),
          over: Number(req.body.over),
          bucket: String(req.body.bucket),
        });

        res.status(201).json({ prediction });
      } catch (error) {
        next(error);
      }
    },

    getMyPredictions: async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        if (!req.user) {
          throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
        }

        const payload = await service.getUserMatchPredictions(req.params.id, req.user);
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },

    getMatchLeaderboard: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const payload = await service.getLeaderboard(req.params.id);
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  };
}
