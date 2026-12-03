import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';

import { correlationId } from './common/http/correlation-id.js';
import { errorHandler, routeNotFound } from './common/http/error-handler.js';
import { env } from './config/env.js';
import { healthRouter } from './modules/health/health.routes.js';
import { apiRouter } from './routes.js';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env().CORS_ORIGIN, credentials: true }));
  app.use(correlationId);
  app.use(express.json({ limit: '1mb' }));

  app.use(healthRouter);
  app.use('/api/v1', apiRouter);

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
