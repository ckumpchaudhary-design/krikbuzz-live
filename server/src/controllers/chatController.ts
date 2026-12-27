import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { chatService as defaultChatService, ChatService } from '../services/chatService';
import { AppError } from '../utils/errors';

export function createChatController(service: ChatService = defaultChatService) {
  return {
    getMessages: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const limitRaw = req.query.limit;
        const limit =
          typeof limitRaw === 'number'
            ? limitRaw
            : typeof limitRaw === 'string' && limitRaw.trim() !== ''
              ? Number.parseInt(limitRaw, 10)
              : undefined;
        const before =
          typeof req.query.before === 'string' && req.query.before.trim() !== ''
            ? req.query.before.trim()
            : undefined;

        const payload = await service.getMessages(req.params.id, { limit, before });
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },

    sendMessage: async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        if (!req.user) {
          throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
        }

        const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
        const message = await service.sendMessage({
          user: req.user,
          rawMatchId: req.params.id,
          text: rawText,
        });

        res.status(201).json({ message });
      } catch (error) {
        next(error);
      }
    },
  };
}
