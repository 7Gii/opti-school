import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { jsonReply, mockApi } from '../../test/session';
import { useSession } from '../auth/session';

const OPEN = {
  selfRegistration: {
    countries: [
      { code: 'GN', currencyCode: 'GNF' },
      { code: 'SN', currencyCode: 'XOF' },
    ],
  },
};

function fill(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** Chooses a country in the searchable list, as a person would: type, then pick. */
async function chooseCountry(name: string): Promise<void> {
  fill('Pays', name.slice(0, 3));
  fireEvent.mouseDown(await screen.findByRole('option', { name }));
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
          code: 'nord_1',
          name: 'École du Nord',
          welcomeMailSent: false,
        }),
    });
    await router.navigate('/register');
    render(<App />);

    fill("Nom de l'école", 'École du Nord');
    // The code is proposed from the name, until the person types one.
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('ecoledunord');
    // Codes are lower case (05/12/2026): capitals and other signs are turned as they are typed.
    fill("Code de l'école", 'Nord-1 ');
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('nord1');
    fill("Code de l'école", 'nord_1');
    // A typed code is kept: the name no longer changes it.
    fill("Nom de l'école", 'École du Nord');
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('nord_1');
    expect(await screen.findByText('Code disponible')).toBeInTheDocument();
    // No country chosen in advance (no default country), and no currency shown: it follows the
    // country.
    expect(screen.getByRole('combobox', { name: 'Pays' })).toHaveValue('');
    await chooseCountry('Sénégal');
    expect(screen.getByRole('combobox', { name: 'Pays' })).toHaveValue('Sénégal');
    expect(screen.queryByText('XOF')).not.toBeInTheDocument();
    expect(screen.queryByText("Elle vous servira d'identifiant.")).not.toBeInTheDocument();
    fill('Prénom', 'Mariama');
    fill('Nom', 'Diallo');
    fill('Votre adresse e-mail', 'mariama@example.org');
    fill('Mot de passe', 'a-long-enough-password');
    // The button stays active: a click says what is missing instead of a silent grey.
    const submit = screen.getByRole('button', { name: 'Créer mon école' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(screen.getByLabelText('Confirmez le mot de passe')).toHaveAccessibleDescription(
      'Les deux mots de passe sont différents.',
    );
    expect(screen.getByText('Corrigez les champs signalés pour créer votre école.')).toBeVisible();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fill('Confirmez le mot de passe', 'a-long-enough-password');
    fireEvent.click(submit);

    expect(await screen.findByRole('heading', { name: 'École du Nord' })).toBeInTheDocument();
    expect(screen.getByText(/n'a pas pu partir/)).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      schoolName: 'École du Nord',
      code: 'nord_1',
      countryCode: 'SN',
      firstName: 'Mariama',
      lastName: 'Diallo',
      email: 'mariama@example.org',
      password: 'a-long-enough-password',
    });
    // Nothing of the form in the browser storage.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('mariama');
  });

  it('blocks a taken code', async () => {
    mockApi({
      '/app-info': () => jsonReply(200, OPEN),
      '/auth/register/code-available': () => jsonReply(200, { available: false }),
    });
    await router.navigate('/register');
    render(<App />);
    fill("Code de l'école", 'TAKEN');
    expect(screen.getByLabelText("Code de l'école")).toHaveValue('taken');
    expect(await screen.findByText('Code déjà pris')).toBeInTheDocument();
  });

  it('says which fields are missing when the empty form is sent', async () => {
    mockApi({ '/app-info': () => jsonReply(200, OPEN) });
    await router.navigate('/register');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Créer mon école' }));
    expect(screen.getByLabelText("Nom de l'école")).toHaveAccessibleDescription(
      'Au moins 2 caractères.',
    );
    expect(screen.getByLabelText('Votre adresse e-mail')).toBeInvalid();
    expect(screen.getByRole('combobox', { name: 'Pays' })).toHaveAccessibleDescription(
      'Champ obligatoire.',
    );
    expect(screen.getByLabelText('Mot de passe')).toHaveAccessibleDescription(
      /Au moins 10 caractères\./,
    );
  });

  it('sends the token of the anti-robot check, and asks for a new one after a refusal', async () => {
    const tokens = ['token-1', 'token-2'];
    const render_ = vi.fn((_box: HTMLElement, options: { callback: (token: string) => void }) => {
      options.callback(tokens.shift() ?? 'token-x');
      return `widget-${String(tokens.length)}`;
    });
    vi.stubGlobal('turnstile', { render: render_, remove: vi.fn() });
    let answers = 0;
    const calls = mockApi({
      '/app-info': () =>
        jsonReply(200, {
          selfRegistration: { ...OPEN.selfRegistration, captchaSiteKey: 'fictitious-site-key' },
        }),
      '/auth/register/code-available': () => jsonReply(200, { available: true }),
      '/auth/register': () =>
        (answers += 1) === 1
          ? jsonReply(400, { code: 'CAPTCHA_FAILED' })
          : jsonReply(201, { schoolId: 's-2', code: 'sud', name: 'Sud', welcomeMailSent: true }),
    });
    await router.navigate('/register');
    render(<App />);
    fill("Nom de l'école", 'Sud');
    fill("Code de l'école", 'sud');
    await chooseCountry('Guinée');
    fill('Prénom', 'Awa');
    fill('Nom', 'Bah');
    fill('Votre adresse e-mail', 'awa@example.org');
    fill('Mot de passe', 'a-long-enough-password');
    fill('Confirmez le mot de passe', 'a-long-enough-password');
    await screen.findByText('Code disponible');
    expect(render_).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ sitekey: 'fictitious-site-key', action: 'register' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon école' }));
    expect(await screen.findByText(/La vérification anti-robot a échoué/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon école' }));
    expect(await screen.findByRole('heading', { name: 'Sud' })).toBeInTheDocument();
    const sent = calls.filter((call) => call.path === '/auth/register');
    expect(sent.map((call) => (call.body as { captchaToken?: string }).captchaToken)).toEqual([
      'token-1',
      'token-2',
    ]);
  });
});

describe('RegisterInvite', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers to create a school under the sign-in, and shows no account badge to a visitor', async () => {
    useSession.setState({ status: 'signedOut', accessToken: null, me: null });
    mockApi({ '/app-info': () => jsonReply(200, OPEN) });
    await router.navigate('/login');
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Créer mon école' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.queryByRole('button', { name: 'Menu du compte' })).not.toBeInTheDocument();
  });

  it('sends a school from the Atlas sign-in to its own, or to its creation', async () => {
    mockApi({ '/app-info': () => jsonReply(200, OPEN) });
    await router.navigate('/atlas/login');
    render(<App />);
    expect(
      await screen.findByRole('link', { name: 'Aller à la connexion de mon école' }),
    ).toHaveAttribute('href', '/login');
    // Atlas opens no school (04/12/2026): a school creates itself through /register.
    expect(screen.getByRole('link', { name: 'Créer mon école' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.queryByRole('button', { name: 'Menu du compte' })).not.toBeInTheDocument();
  });
});
