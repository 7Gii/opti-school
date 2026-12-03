import { migrateAll } from './migrate.js';
import { closePool } from './pool.js';

try {
  const result = await migrateAll();
  console.log(`public: ${result.public.length ? result.public.join(', ') : 'up to date'}`);
  for (const [schema, applied] of Object.entries(result.tenants)) {
    console.log(`${schema}: ${applied.length ? applied.join(', ') : 'up to date'}`);
  }
} catch (error) {
  console.error('Migration failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closePool();
}
