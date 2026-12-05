import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { useAppearance } from '../../stores/appearance.store';
import { DIRECTOR, jsonReply, mockApi } from '../../test/session';
import { type Me, useSession } from './session';

const TEACHER: Me = {
  ...DIRECTOR,
  user: { ...DIRECTOR.user, firstName: 'Binta', themeCode: 'gomme', displayMode: 'DARK' },
  roles: ['TEACHER'],
  permissions: ['STUDENT_READ', 'ACADEMICS_READ'],
};

function fill(email: string): void {
  fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'a-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
}

describe('LoginPage', () => {
  beforeEach(async () => {
    localStorage.clear();
    useAppearance.setState({ theme: 'encre', mode: 'system' });
    useSession.setState({ status: 'signedOut', accessToken: null, me: null });
    await router.navigate('/');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a visitor without session to the sign-in', () => {
    mockApi({ '/auth/test-accounts': () => jsonReply(200, { items: [] }) });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
  });

  it('opens the school with the menu of the role and the appearance of the account', async () => {
    mockApi({
      '/auth/test-accounts': () => jsonReply(200, { items: [] }),
      '/auth/login': () => jsonReply(200, { next: 'SESSION', accessToken: 'token' }),
      '/me': () => jsonReply(200, TEACHER),
    });
    render(<App />);
    fill('binta@example.org');

    expect(await screen.findByText('Bonjour Binta')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Élèves' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Scolarité' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Encaissement et caisse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Personnel et RH' })).not.toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-theme', 'gomme');
    expect(document.documentElement).toHaveAttribute('data-mode', 'dark');
  });

  it('signs in to the school of the link, by its name, without the choice of school', async () => {
    const calls = mockApi({
      '/auth/schools/gsibrasy': () => jsonReply(200, { code: 'gsibrasy', name: 'GS Ibrasy' }),
      '/auth/login': () => jsonReply(200, { next: 'SESSION', accessToken: 'token' }),
      '/me': () => jsonReply(200, TEACHER),
    });
    await router.navigate('/ecole/gsibrasy');
    render(<App />);
    expect(await screen.findByText('GS Ibrasy')).toBeInTheDocument();
    // The page of a school speaks to its members: no invitation to open another school.
    expect(screen.queryByRole('link', { name: 'Créer mon école' })).not.toBeInTheDocument();
    fill('binta@example.org');
    expect(await screen.findByText('Bonjour Binta')).toBeInTheDocument();
    expect(calls.find((call) => call.path === '/auth/login')?.body).toMatchObject({
      email: 'binta@example.org',
      schoolCode: 'gsibrasy',
    });
  });

  it('says when the link names no open school and signs in as usual', async () => {
    const calls = mockApi({
      '/auth/schools/closed': () => jsonReply(404, { code: 'NOT_FOUND' }),
      '/auth/login': () => jsonReply(401, { code: 'INVALID_CREDENTIALS' }),
    });
    await router.navigate('/ecole/closed');
    render(<App />);
    expect(await screen.findByText(/aucune école ouverte/)).toBeInTheDocument();
    fill('binta@example.org');
    await screen.findByRole('alert');
    expect(calls.find((call) => call.path === '/auth/login')?.body).not.toHaveProperty(
      'schoolCode',
    );
  });

  it('asks which school when the account belongs to several', async () => {
    const calls = mockApi({
      '/auth/test-accounts': () => jsonReply(200, { items: [] }),
      '/auth/login': () =>
        jsonReply(200, {
          next: 'CHOOSE_SCHOOL',
          selectionToken: 'selection-0123456789',
          schools: [
            { schoolId: 's-1', code: 'NORTH', name: 'École du Nord' },
            { schoolId: 's-2', code: 'SOUTH', name: 'École du Sud' },
          ],
        }),
      '/auth/choose-school': () =>
        jsonReply(200, { next: 'MFA', challengeId: 'challenge-0123456789' }),
    });
    render(<App />);
    fill('awa@example.org');

    fireEvent.click(await screen.findByRole('button', { name: /École du Sud/ }));
    expect(await screen.findByLabelText('Code de connexion')).toBeInTheDocument();
    expect(calls.find((call) => call.path === '/auth/choose-school')?.body).toEqual({
      selectionToken: 'selection-0123456789',
      schoolId: 's-2',
    });
  });

  it('translates a refusal', async () => {
    mockApi({
      '/auth/test-accounts': () => jsonReply(200, { items: [] }),
      '/auth/login': () => jsonReply(401, { code: 'INVALID_CREDENTIALS' }),
    });
    render(<App />);
    fill('awa@example.org');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou mot de passe incorrect.');
  });

  it('signs in by e-mail only', async () => {
    const calls = mockApi({
      '/auth/test-accounts': () => jsonReply(200, { items: [] }),
      '/auth/login': () => jsonReply(401, { code: 'INVALID_CREDENTIALS' }),
    });
    render(<App />);
    expect(screen.getByLabelText('Adresse e-mail')).toHaveAttribute('type', 'email');
    fill('awa@example.org');
    await screen.findByRole('alert');
    expect(calls.find((call) => call.path === '/auth/login')?.body).toEqual({
      email: 'awa@example.org',
      password: 'a-password',
    });
  });
});
