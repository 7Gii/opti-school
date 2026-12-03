import { pino } from 'pino';

import { env } from '../config/env.js';

/**
 * Application logger (JSON in production, pretty in development). Personal data (D2) and
 * payroll data (D3) never go to the logs (rules.md section 14): log identifiers, not content.
 */
export const logger = pino({
  level: env().LOG_LEVEL,
  base: { service: 'opti-api' },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token', '*.phone'],
    censor: '[redacted]',
  },
  ...(env().NODE_ENV === 'development' && env().LOG_LEVEL !== 'silent'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
