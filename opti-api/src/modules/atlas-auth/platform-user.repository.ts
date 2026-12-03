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

export async function activateWithPassword(
  db: Db,
  id: string,
  passwordHash: string,
): Promise<void> {
  await db.query(
    `UPDATE platform_users SET password_hash = $2, status = 'ACTIVE', updated_at = now(),
       updated_by = $1 WHERE platform_user_id = $1`,
    [id, passwordHash],
  );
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
