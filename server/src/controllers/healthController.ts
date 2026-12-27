import { Request, Response } from 'express';
import { isDatabaseConnected } from '../config/database';

export function getHealth(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    database: isDatabaseConnected() ? 'connected' : 'disconnected',
  });
}
