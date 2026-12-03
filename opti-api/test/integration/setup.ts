import pg from 'pg';

/** Recreates the test database once per run, so every run starts from no migration at all. */
export default async function setup(): Promise<void> {
  const url = new URL(
    process.env.TEST_DATABASE_URL ?? 'postgres://postgres:supersecret@localhost:5570/opti_test',
  );
  const database = url.pathname.slice(1);
  if (!/^[a-z_]+_test$/.test(database))
    throw new Error(`Refusing to recreate ${database}: not a test database`);
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${database}`);
  } finally {
    await admin.end();
  }
}
