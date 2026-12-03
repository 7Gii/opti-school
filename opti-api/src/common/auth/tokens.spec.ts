import { describe, expect, it } from 'vitest';

import { signAccessToken, verifyAccessToken } from './tokens.js';

describe('access token', () => {
  it('carries the kind, the account and the school', async () => {
    const token = await signAccessToken({ kind: 'PLATFORM_USER', userId: 'u-1', schoolId: null });
    expect(await verifyAccessToken(token)).toEqual({
      kind: 'PLATFORM_USER',
      userId: 'u-1',
      schoolId: null,
    });
  });

  it('refuses a token that was altered or is not one', async () => {
    const token = await signAccessToken({ kind: 'SCHOOL_USER', userId: 'u-2', schoolId: 's-1' });
    await expect(verifyAccessToken(`${token.slice(0, -2)}xx`)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(verifyAccessToken('nothing')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
