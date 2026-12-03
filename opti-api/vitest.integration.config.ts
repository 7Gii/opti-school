import { defineConfig } from 'vitest/config';

// Integration tests: a real PostgreSQL and a real Redis (docker compose, or the service of the CI job). The test
// database is dropped and created again by test/integration/setup.ts.
export default defineConfig({
  test: {
    include: ['test/integration/**/*.test.ts'],
    globalSetup: ['test/integration/setup.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      APP_STAGE: 'development',
      LOG_LEVEL: 'silent',
      // Database 1 of Redis: the tests flush it, the development sessions live in database 0.
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6510/1',
      // Fake clamd of test/integration/files.test.ts, and a storage folder of the run.
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: '3399',
      STORAGE_LOCAL_DIR: './storage-test',
      SELF_REGISTRATION_ENABLED: 'true',
      OPEN_COUNTRIES: 'GN,SN',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgres://postgres:supersecret@localhost:5570/opti_test',
    },
  },
});
