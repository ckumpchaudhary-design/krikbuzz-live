import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

interface MongoLikeError extends Error {
  code?: number;
  name: string;
  keyValue?: Record<string, unknown>;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  // eslint-disable-next-line no-control-regex
  const safePath = String(req.originalUrl ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .slice(0, 120);
  next(new AppError(`Route not found: ${req.method} ${safePath}`, 404, 'ROUTE_NOT_FOUND'));
}

export function errorHandler(
  err: Error | AppError | MongoLikeError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details && err.details.length > 0 ? { details: err.details } : {}),
      },
    });
    return;
  }

  const mongoErr = err as MongoLikeError;

  // Mongoose duplicate key error (e.g. duplicate matchId or duplicate (matchId, seq))
  if (mongoErr.code === 11000) {
    res.status(409).json({
      error: {
        code: 'DUPLICATE_RECORD',
        message: 'A record with this unique identifier already exists.',
      },
    });
    return;
  }

  // Mongoose validation error
  if (mongoErr.name === 'ValidationError') {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'One or more fields failed database validation.',
      },
    });
    return;
  }

  // Invalid JSON body from express.json()
  if (mongoErr instanceof SyntaxError && 'body' in mongoErr) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  // Oversized JSON payload from express.json({ limit })
  if ((err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size.',
      },
    });
    return;
  }

  // Unexpected internal error — never expose stack traces or internal secrets
  if (!env.isProduction) {
    console.error('[error]', err.message);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred.',
    },
  });
}
