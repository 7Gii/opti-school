import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { AppError } from '../errors/app-error.js';

const derive = promisify(argon2);

// OWASP parameters for argon2id: 19 MiB, 2 passes, 1 lane.
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const encode = (buffer: Buffer): string => buffer.toString('base64').replace(/=+$/, '');

function hash(password: string, nonce: Buffer, memory: number, passes: number, lanes: number) {
  return derive('argon2id', {
    message: Buffer.from(password, 'utf8'),
    nonce,
    parallelism: lanes,
    tagLength: TAG_LENGTH,
    memory,
    passes,
  });
}

/** Refuses a password outside 10 to 128 characters (rules.md section 6). */
export function assertPasswordPolicy(password: string): void {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH)
    throw new AppError('PASSWORD_POLICY', 400, 'Password must have 10 to 128 characters');
}

/** argon2id hash in the PHC string format, so the parameters can change without a migration. */
export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const tag = await hash(password, nonce, MEMORY_KIB, PASSES, PARALLELISM);
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${encode(nonce)}$${encode(tag)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** False for a wrong password as for a hash that cannot be read: never an exception. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const match = stored ? PHC.exec(stored) : null;
  if (!match) return false;
  const [, memory, passes, lanes, nonce, tag] = match;
  const expected = Buffer.from(tag ?? '', 'base64');
  const actual = await hash(
    password,
    Buffer.from(nonce ?? '', 'base64'),
    Number(memory),
    Number(passes),
    Number(lanes),
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
