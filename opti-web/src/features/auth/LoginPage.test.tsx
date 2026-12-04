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

function fill(identifier: string): void {
  fireEvent.change(screen.getByLabelText('Téléphone ou e-mail'), { target: { value: identifier } });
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
    fill('+224 620 00 00 01');

    expect(await screen.findByText('Bonjour Binta')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Élèves' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Scolarité' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Encaissement et caisse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Personnel et RH' })).not.toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-theme', 'gomme');
    expect(document.documentElement).toHaveAttribute('data-mode', 'dark');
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
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Identifiant ou mot de passe incorrect.',
    );
  });

  it('asks for the calling code of a phone number typed without it', async () => {
    mockApi({
      '/auth/test-accounts': () => jsonReply(200, { items: [] }),
      '/auth/login': () => jsonReply(400, { code: 'PHONE_PREFIX_REQUIRED' }),
    });
    render(<App />);
    expect(screen.getByLabelText('Téléphone ou e-mail')).toHaveAccessibleDescription(
      "Le téléphone avec l'indicatif du pays (+224 620 00 00 00), ou l'e-mail.",
    );
    fill('620 00 00 01');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Tapez le numéro avec l'indicatif du pays, par exemple +224 620 00 00 00.",
    );
  });
});
