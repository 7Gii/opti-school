import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { useAtlasSession } from './atlas-session';

const USER = {
  platformUserId: 'p-1',
  email: 'ada@example.org',
  firstName: 'Ada',
  lastName: 'Operator',
  role: 'PLATFORM_OPERATOR',
};

function reply(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Stands in for the API: one answer per path, and the calls it received. */
function mockApi(routes: Record<string, () => Response>) {
  const calls: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url).pathname.replace('/api/v1/atlas', '');
      calls.push({ path, body: init?.body ? (JSON.parse(init.body as string) as unknown) : null });
      return Promise.resolve((routes[path] ?? (() => reply(401, { code: 'UNAUTHENTICATED' })))());
    }),
  );
  return calls;
}

describe('AtlasLoginPage', () => {
  beforeEach(async () => {
    useAtlasSession.setState({ status: 'signedOut', accessToken: null, user: null });
    await router.navigate('/atlas/login');
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await router.navigate('/atlas/login');
  });

  it('asks for the e-mail code after the password, then opens Atlas', async () => {
    const calls = mockApi({
      '/auth/test-accounts': () => reply(404, { code: 'NOT_FOUND' }),
      '/auth/login': () => reply(200, { mfaRequired: true, challengeId: 'challenge-0123456789' }),
      '/auth/mfa/verify': () =>
        reply(200, { mfaRequired: false, accessToken: 'token', user: USER }),
      '/schools': () =>
        reply(200, {
          counts: { ACTIVE: 0, SUSPENDED: 0, PROVISIONING: 0, ARCHIVED: 0 },
          schools: [],
        }),
    });
    render(<App />);

    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: USER.email } });
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'a-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    fireEvent.change(await screen.findByLabelText('Code de connexion'), {
      target: { value: '12a3456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Valider le code' }));

    expect(await screen.findByRole('heading', { name: 'Écoles' })).toBeInTheDocument();
    // The badge carries the initials of the operator; the name is in its menu.
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveTextContent('AO');
    expect(calls.find((call) => call.path === '/auth/mfa/verify')?.body).toEqual({
      challengeId: 'challenge-0123456789',
      code: '123456',
    });
    // The access token stays in memory: nothing of the session in the browser storage.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('token');
  });

  it('translates the refusals of the API, with the wait of the limiter', async () => {
    mockApi({
      '/auth/test-accounts': () => reply(200, { items: [] }),
      '/auth/login': () => reply(429, { code: 'TOO_MANY_ATTEMPTS' }, { 'Retry-After': '540' }),
    });
    render(<App />);

    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: USER.email } });
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'a-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Trop de tentatives. Réessayez dans 9 min.',
    );
  });

  it('sends a reset link from the forgotten password, without saying whether the account exists', async () => {
    const calls = mockApi({
      '/auth/test-accounts': () => reply(404, { code: 'NOT_FOUND' }),
      '/auth/forgot-password': () => reply(204, null),
    });
    render(<App />);

    fireEvent.click(screen.getByRole('link', { name: 'Mot de passe oublié ?' }));
    expect(await screen.findByRole('heading', { name: 'Mot de passe oublié' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Adresse e-mail/), { target: { value: USER.email } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(
      await screen.findByText(
        "Si un compte correspond, un lien valable 1 heure vient d'être envoyé.",
      ),
    ).toBeInTheDocument();
    expect(calls.find((call) => call.path === '/auth/forgot-password')?.body).toEqual({
      email: USER.email,
    });
    expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute(
      'href',
      '/atlas/login',
    );
  });

  it('opens a test account in one click where the API offers them', async () => {
    mockApi({
      '/auth/test-accounts': () => reply(200, { items: [{ ...USER, email: 'atlas@opti.test' }] }),
      '/auth/test-login': () =>
        reply(200, { mfaRequired: false, accessToken: 'token', user: USER }),
    });
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'atlas@opti.test' }));
    await waitFor(() => expect(useAtlasSession.getState().status).toBe('signedIn'));
  });
});
