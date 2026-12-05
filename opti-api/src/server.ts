import { logger } from './common/logger.js';
import { closeRedis } from './common/redis.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { migrateAll } from './db/migrate.js';
import { closePool } from './db/pool.js';
import { ensureBootstrapOperator } from './modules/atlas-auth/bootstrap.service.js';
import { startOutboxWorker, stopOutboxWorker } from './modules/messaging/message.service.js';
import { startFeeScheduler, stopFeeScheduler } from './modules/recovery/reminder.service.js';

// Configuration first: production refuses to start without its services (rules.md 7, 11).
const config = env();

// Migrations run at start-up, public then each school (rules.md section 7).
const migrations = await migrateAll();
logger.info({ public: migrations.public, tenants: migrations.tenants }, 'Migrations applied');

// First Atlas operator of a new installation (ATLAS_BOOTSTRAP_*). A failure, a mail one for
// instance, never stops the API: the next start-up tries again. The address is never logged.
try {
  const bootstrap = await ensureBootstrapOperator();
  if (bootstrap !== 'OFF') logger.info({ bootstrap }, 'Atlas first operator checked');
} catch (error) {
  logger.error({ err: error }, 'Atlas first operator could not be invited');
}

const server = createApp().listen(config.PORT, () => {
  logger.info({ port: config.PORT, stage: config.APP_STAGE }, 'opti-api listening');
});

// Sending task of the messages queued by the schools (outbox, rules.md section 6).
startOutboxWorker();
// Late penalties and reminders of the fees, checked every hour (US-16).
startFeeScheduler();

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  stopOutboxWorker();
  stopFeeScheduler();
  server.close(() => {
    void Promise.allSettled([closePool(), closeRedis()]).finally(() => process.exit(0));
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
