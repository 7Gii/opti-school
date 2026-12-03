import { type ErrorRequestHandler, type RequestHandler } from 'express';
import { ZodError } from 'zod';

import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';

export const routeNotFound: RequestHandler = (_req, _res, next) => {
  next(new AppError('NOT_FOUND', 404));
};

/** Single error middleware: stable code, never a stack or a technical message for the user. */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ code: 'VALIDATION_FAILED', message: 'Validation failed', details: error.issues });
    return;
  }
  if (error instanceof AppError) {
    const retryAfter = (error.details as { retryAfterSeconds?: unknown } | undefined)
      ?.retryAfterSeconds;
    if (typeof retryAfter === 'number') res.setHeader('Retry-After', String(retryAfter));
    res
      .status(error.status)
      .json({ code: error.code, message: error.message, details: error.details });
    return;
  }
  logger.error({ err: error, correlationId: req.correlationId }, 'Unhandled error');
  res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Internal error' });
};
