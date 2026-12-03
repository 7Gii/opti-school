import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { jsonReply, mockApi } from '../../test/session';
import { useSession } from '../auth/session';

const OPEN = {
  selfRegistration: {
    enabled: true,
    countries: [
      { code: 'GN', currencyCode: 'GNF' },
      { code: 'SN', currencyCode: 'XOF' },
    ],
  },
};

function fill(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('RegisterPage', () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await router.navigate('/login');
  });

  it('checks the code as it is typed, then opens the school and says the e-mail left', async () => {
    useSession.setState({ status: 'signedOut', accessToken: null, me: null });
    const calls = mockApi({
      '/app-info': () => jsonReply(200, OPEN),
      '/auth/register/code-available': () => jsonReply(200, { available: true }),
      '/auth/register': () =>
        jsonReply(201, {
          schoolId: 's-1',
          code: 'NORD_1',
          name: 'École du Nord',
          welcomeMailSent: false,
        }),
    });
    await router.navigate('/register');
    render(<App />);

    fill("Nom de l'école", 'École du Nord');
    // The code is proposed from the name, until the person types one.
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('ECOLEDUNORD');
    fill("Code de l'école", 'nord-1 ');
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('NORD1');
    fill("Code de l'école", 'nord_1');
    // A typed code is kept: the name no longer changes it.
    fill("Nom de l'école", 'École du Nord');
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('NORD_1');
    expect(await screen.findByText('Code disponible')).toBeInTheDocument();
    // The currency is not asked: it comes with the country, and the form says which one.
    expect(await screen.findByText('GNF')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Sénégal' }));
    expect(screen.getByText('XOF')).toBeInTheDocument();
    expect(screen.queryByText('GNF')).not.toBeInTheDocument();
    fill('Prénom', 'Mariama');
    fill('Nom', 'Diallo');
    fill('Votre adresse e-mail', 'mariama@example.org');
    fill('Mot de passe', 'a-long-enough-password');
    const submit = screen.getByRole('button', { name: 'Créer mon école' });
    expect(submit).toBeDisabled();
    fill('Confirmez le mot de passe', 'a-long-enough-password');
    fireEvent.click(submit);

    expect(await screen.findByRole('heading', { name: 'École du Nord' })).toBeInTheDocument();
    expect(screen.getByText(/n'a pas pu partir/)).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      schoolName: 'École du Nord',
      code: 'NORD_1',
      countryCode: 'SN',
      firstName: 'Mariama',
      lastName: 'Diallo',
      email: 'mariama@example.org',
      password: 'a-long-enough-password',
    });
    // Nothing of the form in the browser storage.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('mariama');
  });

  it('blocks a taken code and says when registration is closed', async () => {
    mockApi({
      '/app-info': () => jsonReply(200, OPEN),
      '/auth/register/code-available': () => jsonReply(200, { available: false }),
    });
    await router.navigate('/register');
    const view = render(<App />);
    fill("Code de l'école", 'TAKEN');
    expect(await screen.findByText('Code déjà pris')).toBeInTheDocument();
    view.unmount();

    mockApi({
      '/app-info': () => jsonReply(200, { selfRegistration: { enabled: false, countries: [] } }),
    });
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText('Les inscriptions sont fermées pour le moment.')).toBeInTheDocument(),
    );
  });
});

describe('RegisterInvite', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers to create a school under the sign-in, and shows no account badge to a visitor', async () => {
    useSession.setState({ status: 'signedOut', accessToken: null, me: null });
    mockApi({
      '/app-info': () =>
        jsonReply(200, {
          selfRegistration: { enabled: true, countries: [{ code: 'GN', currencyCode: 'GNF' }] },
        }),
    });
    await router.navigate('/login');
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Créer mon école' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.queryByRole('button', { name: 'Menu du compte' })).not.toBeInTheDocument();
  });

  it('sends a school from the Atlas sign-in to its own, and hides the creation where it is closed', async () => {
    mockApi({
      '/app-info': () => jsonReply(200, { selfRegistration: { enabled: false, countries: [] } }),
    });
    await router.navigate('/atlas/login');
    render(<App />);
    expect(
      await screen.findByRole('link', { name: 'Aller à la connexion de mon école' }),
    ).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('link', { name: 'Créer mon école' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Menu du compte' })).not.toBeInTheDocument();
  });
});
