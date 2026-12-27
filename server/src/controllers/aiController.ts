import { NextFunction, Request, Response } from 'express';
import {
  AiCommentaryService,
  aiCommentaryService as defaultAiCommentaryService,
} from '../services/aiCommentaryService';

export function createAiController(
  service: AiCommentaryService = defaultAiCommentaryService
) {
  return {
    askMatch: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const question = typeof req.body?.question === 'string' ? req.body.question : '';
        const result = await service.askMatchQuestion(req.params.id, question);
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    },

    getSummaries: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const summaries = await service.getInningsSummaries(req.params.id);
        res.status(200).json({
          matchId: req.params.id.toLowerCase(),
          count: summaries.length,
          summaries,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}
