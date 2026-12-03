import { describe, expect, it } from 'vitest';

import { assertPasswordPolicy, hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('hashes in argon2id with a nonce of its own and verifies', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('correct horse batterx', first)).toBe(false);
  });

  it('answers false for a missing or unreadable hash', async () => {
    expect(await verifyPassword('whatever-it-is', null)).toBe(false);
    expect(await verifyPassword('whatever-it-is', 'not-a-hash')).toBe(false);
  });

  it('refuses a password outside 10 to 128 characters', () => {
    expect(() => assertPasswordPolicy('123456789')).toThrow('10 to 128');
    expect(() => assertPasswordPolicy('x'.repeat(129))).toThrow('10 to 128');
    expect(() => assertPasswordPolicy('1234567890')).not.toThrow();
  });
});
