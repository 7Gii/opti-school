import { afterEach, describe, expect, it, vi } from 'vitest';

interface FakeEnv {
  NODE_ENV: string;
  LOG_LEVEL: string;
  APP_STAGE: string;
  BREVO_API_KEY: string;
  STORAGE_DRIVER: string;
  CLAMAV_HOST: string;
  TURNSTILE_SITE_KEY: string | undefined;
  TURNSTILE_SECRET_KEY: string | undefined;
}

// Fictitious keys only: siteverify is never reached, fetch is stubbed.
const config: FakeEnv = vi.hoisted(() => ({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  APP_STAGE: 'production',
  BREVO_API_KEY: 'fictitious-key',
  STORAGE_DRIVER: 'gcs',
  CLAMAV_HOST: 'localhost',
  TURNSTILE_SITE_KEY: 'fictitious-site-key',
  TURNSTILE_SECRET_KEY: 'fictitious-secret-key',
}));
vi.mock('../../config/env.js', () => ({ env: () => config }));

const { assertHuman, captchaSiteKey, REGISTER_ACTION } = await import('./turnstile.js');

function answer(body: object, status = 200): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
  );
}

describe('assertHuman', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    config.APP_STAGE = 'production';
    config.TURNSTILE_SITE_KEY = 'fictitious-site-key';
    config.TURNSTILE_SECRET_KEY = 'fictitious-secret-key';
  });

  it('lets a token checked by Cloudflare through, for its own action', async () => {
    answer({ success: true, action: REGISTER_ACTION });
    await expect(assertHuman('token', '203.0.113.7', REGISTER_ACTION)).resolves.toBeUndefined();
    const sent = vi.mocked(fetch).mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(Object.fromEntries(sent)).toEqual({
      secret: 'fictitious-secret-key',
      response: 'token',
      remoteip: '203.0.113.7',
    });
  });

  it('refuses a missing token, a failed check and a token made for another page', async () => {
    await expect(assertHuman(undefined, 'ip', REGISTER_ACTION)).rejects.toMatchObject({
      code: 'CAPTCHA_REQUIRED',
    });
    answer({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    await expect(assertHuman('token', 'ip', REGISTER_ACTION)).rejects.toMatchObject({
      code: 'CAPTCHA_FAILED',
    });
    answer({ success: true, action: 'login' });
    await expect(assertHuman('token', 'ip', REGISTER_ACTION)).rejects.toMatchObject({
      code: 'CAPTCHA_FAILED',
    });
  });

  it('never opens when Cloudflare is out of reach', async () => {
    answer({}, 500);
    await expect(assertHuman('token', 'ip', REGISTER_ACTION)).rejects.toMatchObject({
      code: 'CAPTCHA_UNAVAILABLE',
    });
  });

  it('checks nothing outside production without both keys (emulation captchaOptional)', async () => {
    expect(captchaSiteKey()).toBe('fictitious-site-key');
    config.APP_STAGE = 'staging';
    config.TURNSTILE_SECRET_KEY = undefined;
    expect(captchaSiteKey()).toBeNull();
    const reached = vi.fn();
    vi.stubGlobal('fetch', reached);
    await expect(assertHuman(undefined, 'ip', REGISTER_ACTION)).resolves.toBeUndefined();
    expect(reached).not.toHaveBeenCalled();
  });
});
