export interface ErrorDetail {
  field?: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetail[];
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    details?: ErrorDetail[]
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export function createNotFoundError(resource: string): AppError {
  return new AppError(`${resource} not found`, 404, 'NOT_FOUND');
}

export function createDatabaseUnavailableError(): AppError {
  return new AppError(
    'Database connection is not configured or currently unavailable. Set MONGODB_URI and ensure MongoDB is running.',
    503,
    'DATABASE_UNAVAILABLE'
  );
}
