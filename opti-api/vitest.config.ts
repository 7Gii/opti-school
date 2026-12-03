import { defineConfig } from 'vitest/config';

// Unit tests: no database, no network. Fictitious secrets only.
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    env: { APP_STAGE: 'development', LOG_LEVEL: 'silent' },
  },
});
