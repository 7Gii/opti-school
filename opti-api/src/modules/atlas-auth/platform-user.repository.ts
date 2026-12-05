import { type Db } from '../../db/tenant.js';

export interface PlatformUser {
  platformUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string | null;
  status: 'INVITED' | 'ACTIVE' | 'DISABLED';
  isActive: boolean;
}

interface Row {
  platform_user_id: string;
  email: string;
  first_name: string;
  last_name: string;
  password_hash: string | null;
  status: PlatformUser['status'];
  is_active: boolean;
}

const COLUMNS = 'platform_user_id, email, first_name, last_name, password_hash, status, is_active';

const toUser = (row: Row): PlatformUser => ({
  platformUserId: row.platform_user_id,
  email: row.email,
  firstName: row.first_name,
  lastName: row.last_name,
  passwordHash: row.password_hash,
  status: row.status,
  isActive: row.is_active,
});

export async function findPlatformUserByEmail(db: Db, email: string): Promise<PlatformUser | null> {
  const result = await db.query<Row>(
    `SELECT ${COLUMNS} FROM platform_users WHERE lower(email) = lower($1)`,
    [email],
  );
  return result.rows[0] ? toUser(result.rows[0]) : null;
}

export async function findPlatformUserById(db: Db, id: string): Promise<PlatformUser | null> {
  const result = await db.query<Row>(
    `SELECT ${COLUMNS} FROM platform_users WHERE platform_user_id = $1`,
    [id],
  );
  return result.rows[0] ? toUser(result.rows[0]) : null;
}

export async function insertPlatformUser(
  db: Db,
  input: { email: string; firstName: string; lastName: string; status: 'INVITED' | 'ACTIVE' },
  actorId: string,
): Promise<PlatformUser> {
  const result = await db.query<Row>(
    `INSERT INTO platform_users (email, first_name, last_name, status, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $5) RETURNING ${COLUMNS}`,
    [input.email, input.firstName, input.lastName, input.status, actorId],
  );
  return toUser(result.rows[0] as Row);
}

/**
 * First password of an invited account. False when the account is no longer waiting for it
 * (disabled meanwhile, or already active): a link never gives a disabled account back.
 */
export async function activateWithPassword(
  db: Db,
  id: string,
  passwordHash: string,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE platform_users SET password_hash = $2, status = 'ACTIVE', updated_at = now(),
       updated_by = $1 WHERE platform_user_id = $1 AND status = 'INVITED' AND is_active`,
    [id, passwordHash],
  );
  return result.rowCount === 1;
}

/** New password of an active account (forgotten password); false for any other account. */
export async function replacePassword(db: Db, id: string, passwordHash: string): Promise<boolean> {
  const result = await db.query(
    `UPDATE platform_users SET password_hash = $2, updated_at = now(), updated_by = $1
      WHERE platform_user_id = $1 AND status = 'ACTIVE' AND is_active`,
    [id, passwordHash],
  );
  return result.rowCount === 1;
}

export interface PlatformUserListItem {
  platformUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: PlatformUser['status'];
  lastLoginAt: string | null;
  createdAt: string;
}

/** The operators of the console, the most recent first. */
export async function listPlatformUsers(db: Db): Promise<PlatformUserListItem[]> {
  const result = await db.query<{
    platform_user_id: string;
    email: string;
    first_name: string;
    last_name: string;
    status: PlatformUser['status'];
    last_login_at: Date | null;
    created_at: Date;
  }>(
    `SELECT platform_user_id, email, first_name, last_name, status, last_login_at, created_at
       FROM platform_users WHERE is_active ORDER BY created_at DESC, email`,
  );
  return result.rows.map((row) => ({
    platformUserId: row.platform_user_id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    status: row.status,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  }));
}

/** Serialises the changes of status, so two operators never disable the last two at once. */
export async function lockPlatformUsers(db: Db): Promise<void> {
  await db.query('SELECT 1 FROM platform_users ORDER BY platform_user_id FOR UPDATE');
}

/** Operators who can sign in, the given one aside. */
export async function countOtherActivePlatformUsers(db: Db, id: string): Promise<number> {
  const result = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM platform_users
      WHERE platform_user_id <> $1 AND status = 'ACTIVE' AND is_active`,
    [id],
  );
  return result.rows[0]?.total ?? 0;
}

export async function setPlatformUserStatus(
  db: Db,
  id: string,
  status: PlatformUser['status'],
  actorId: string,
): Promise<void> {
  await db.query(
    `UPDATE platform_users SET status = $2, updated_at = now(), updated_by = $3
      WHERE platform_user_id = $1`,
    [id, status, actorId],
  );
}

/**
 * Real operators, by status: the test accounts (`@opti.test`, outside production only) are not
 * counted, so the seed never stops the first operator of the environment variables.
 */
export async function countRealPlatformUsers(db: Db): Promise<{ total: number; active: number }> {
  const result = await db.query<{ total: number; active: number }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'ACTIVE' AND is_active)::int AS active
       FROM platform_users WHERE lower(email) NOT LIKE '%@opti.test'`,
  );
  return result.rows[0] ?? { total: 0, active: 0 };
}

/** One start-up at a time decides on the first operator (several API processes may start). */
export async function lockBootstrap(db: Db): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('opti:atlas-bootstrap'))");
}

export async function touchLastLogin(db: Db, id: string): Promise<void> {
  await db.query('UPDATE platform_users SET last_login_at = now() WHERE platform_user_id = $1', [
    id,
  ]);
}

export async function listTestPlatformUsers(db: Db): Promise<PlatformUser[]> {
  const result = await db.query<Row>(
    `SELECT ${COLUMNS} FROM platform_users
      WHERE email LIKE '%@opti.test' AND status = 'ACTIVE' AND is_active ORDER BY email`,
  );
  return result.rows.map(toUser);
}
