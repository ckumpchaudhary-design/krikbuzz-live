import { NextFunction, Request, Response } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import { AppError } from '../utils/errors';

export function handleValidationErrors(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const result = validationResult(req);
  if (result.isEmpty()) {
    next();
    return;
  }

  const details = result.array().map((issue) => ({
    field: issue.type === 'field' ? issue.path : undefined,
    message: String(issue.msg),
  }));

  next(new AppError('Invalid request parameters.', 400, 'VALIDATION_ERROR', details));
}

export const validateMatchIdParam = [
  param('id')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Match ID is required.')
    .isLength({ max: 80 })
    .withMessage('Match ID must be 80 characters or fewer.')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Match ID may only contain letters, numbers, hyphens, and underscores.'),
];

export const validateBallsQuery = [
  query('since')
    .optional()
    .isInt({ min: 0, max: 1_000_000 })
    .withMessage('Query parameter "since" must be a non-negative integer.')
    .toInt(),
];

export const validateMatchesQuery = [
  query('status')
    .optional()
    .isIn(['upcoming', 'live', 'completed'])
    .withMessage('Status must be one of: upcoming, live, completed.'),
];

export const validateSignupBody = [
  body('name')
    .isString()
    .withMessage('Name is required.')
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage('Name must be between 2 and 80 characters.'),
  body('email')
    .isString()
    .withMessage('Email is required.')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email address.')
    .normalizeEmail({ gmail_remove_dots: false })
    .isLength({ max: 160 })
    .withMessage('Email address is too long.'),
  body('password')
    .isString()
    .withMessage('Password is required.')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be between 8 and 128 characters.'),
];

export const validateLoginBody = [
  body('email')
    .isString()
    .withMessage('Email is required.')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email address.')
    .normalizeEmail({ gmail_remove_dots: false }),
  body('password')
    .isString()
    .withMessage('Password is required.')
    .notEmpty()
    .withMessage('Password is required.')
    .isLength({ max: 128 })
    .withMessage('Password is too long.'),
];

export const validateSimulateBody = [
  body('action')
    .optional()
    .isString()
    .trim()
    .isIn(['start', 'stop', 'step', 'restart'])
    .withMessage('Action must be one of: start, stop, step, restart.'),
];

export const validatePredictionBody = [
  body('innings')
    .isInt({ min: 1, max: 4 })
    .withMessage('Innings must be an integer between 1 and 4.')
    .toInt(),
  body('over')
    .isInt({ min: 1, max: 50 })
    .withMessage('Over must be an integer between 1 and 50.')
    .toInt(),
  body('bucket')
    .isString()
    .trim()
    .isIn(['0-5', '6-10', '11+'])
    .withMessage('Bucket must be one of: 0-5, 6-10, 11+.'),
];

export const validateChatBody = [
  body('text')
    .isString()
    .withMessage('Message text is required.')
    .custom((value: string) => {
      // eslint-disable-next-line no-control-regex
      const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
      if (cleaned.length === 0) {
        throw new Error('Message text cannot be empty.');
      }
      if (cleaned.length > 500) {
        throw new Error('Message must be 500 characters or fewer.');
      }
      return true;
    }),
];

export const validateChatQuery = [
  query('limit')
    .optional()
    .isInt({ min: 1, max: 50 })
    .withMessage('Query parameter "limit" must be an integer between 1 and 50.')
    .toInt(),
  query('before')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 64 })
    .withMessage('Query parameter "before" is invalid.')
    .matches(/^[a-zA-Z0-9.:-]+$/)
    .withMessage('Query parameter "before" contains invalid characters.'),
];

export const validateAskBody = [
  body('question')
    .isString()
    .withMessage('Question is required.')
    .custom((value: string) => {
      // eslint-disable-next-line no-control-regex
      const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
      if (cleaned.length === 0) {
        throw new Error('Question cannot be empty.');
      }
      if (cleaned.length > 400) {
        throw new Error('Question must be 400 characters or fewer.');
      }
      return true;
    }),
];

export const validateAdminListQuery = [
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Query parameter "limit" must be an integer between 1 and 100.')
    .toInt(),
  query('matchId')
    .optional()
    .isString()
    .trim()
    .isLength({ min: 1, max: 80 })
    .withMessage('Query parameter "matchId" must be between 1 and 80 characters.')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Query parameter "matchId" may only contain letters, numbers, hyphens, and underscores.'),
];

export const validateAdminCommentaryQuery = [
  ...validateAdminListQuery,
  query('source')
    .optional()
    .isString()
    .trim()
    .isIn(['ai', 'fallback', 'pending'])
    .withMessage('Query parameter "source" must be one of: ai, fallback, pending.'),
];

export const validateAdminAuditQuery = [
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Query parameter "limit" must be an integer between 1 and 100.')
    .toInt(),
  query('action')
    .optional()
    .isString()
    .trim()
    .isLength({ min: 1, max: 80 })
    .withMessage('Query parameter "action" must be between 1 and 80 characters.')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Query parameter "action" contains invalid characters.'),
];

