import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

const MAX_OBJECT_DEPTH = 10;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function hasUnsafeKey(value: unknown, depth = 0): string | null {
  if (depth > MAX_OBJECT_DEPTH) {
    return 'max_depth_exceeded';
  }
  if (value === null || typeof value !== 'object') {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = hasUnsafeKey(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) {
      return key;
    }
    const nested = hasUnsafeKey((value as Record<string, unknown>)[key], depth + 1);
    if (nested) return nested;
  }

  return null;
}

/**
 * Blocks MongoDB operator injection ($gt, $ne, $where, dotted keys) and
 * prototype-pollution keys across request body, query, and route params.
 */
export function rejectUnsafeInput(req: Request, _res: Response, next: NextFunction): void {
  const sources: unknown[] = [req.body, req.query, req.params];
  for (const source of sources) {
    const unsafeKey = hasUnsafeKey(source);
    if (unsafeKey) {
      next(
        new AppError(
          'Request contains disallowed field names or excessive nesting.',
          400,
          'INVALID_INPUT'
        )
      );
      return;
    }
  }
  next();
}
