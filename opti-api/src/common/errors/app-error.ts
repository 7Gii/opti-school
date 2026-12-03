/**
 * Error with a stable English code, translated by the client (rules.md section 3). The message
 * is for developers and logs; the user only ever sees the translation of the code.
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message?: string,
    readonly details?: unknown,
  ) {
    super(message ?? code);
    this.name = 'AppError';
  }
}

export const notFound = (): AppError => new AppError('NOT_FOUND', 404);
export const validationFailed = (details: unknown): AppError =>
  new AppError('VALIDATION_FAILED', 400, 'Validation failed', details);
