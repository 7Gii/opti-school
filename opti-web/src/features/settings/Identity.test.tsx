import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { useAppearance } from '../../stores/appearance.store';
import { DIRECTOR, jsonReply, mockApi, PROFILE, signedInAs } from '../../test/session';

const TOKENS = {
  light: { primary: 'oklch(0.52 0.13 255)', bg: 'oklch(0.98 0.013 85)' },
  dark: { primary: 'oklch(0.78 0.11 255)', bg: 'oklch(0.2 0.02 255)' },
};

describe('School identity', () => {
  beforeEach(async () => {
    localStorage.clear();
    useAppearance.setState({ theme: 'encre', mode: 'light', followsSchool: false });
    signedInAs();
    await router.navigate('/settings/school');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.getElementById('brand-theme')?.remove();
  });

  it('saves the name, the offered themes and a default theme among them', async () => {
    const calls = mockApi({
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/school': (call) =>
        jsonReply(
          200,
          call.method === 'PATCH' ? { ...PROFILE, ...(call.body as object) } : PROFILE,
        ),
      '/me': () => jsonReply(200, DIRECTOR),
    });
    render(<App />);
    const card = (await screen.findByRole('heading', { name: "Identité de l'école" })).closest(
      'section',
    ) as HTMLElement;
    const offered = await within(card).findByRole('group', { name: 'Thèmes proposés aux comptes' });
    fireEvent.click(within(offered).getByRole('checkbox', { name: 'Gomme' }));
    fireEvent.click(within(offered).getByRole('checkbox', { name: 'Craie' }));

    // Encre is no longer offered: the default moves to the first offered theme.
    const byDefault = within(card).getByRole('radiogroup', { name: 'Thème par défaut' });
    expect(within(byDefault).getAllByRole('radio')).toHaveLength(2);
    expect(within(byDefault).getByRole('radio', { name: 'Gomme' })).toBeChecked();
    fireEvent.click(within(byDefault).getByRole('radio', { name: 'Craie' }));
    fireEvent.click(within(card).getByRole('button', { name: "Enregistrer l'identité" }));

    await waitFor(() =>
      expect(
        calls.find((call) => call.method === 'PATCH' && call.path === '/school'),
      ).toMatchObject({
        path: '/school',
        body: {
          displayName: PROFILE.displayName,
          defaultTheme: 'craie',
          allowedThemes: ['gomme', 'craie'],
        },
      }),
    );
    expect(await within(card).findByText('Identité enregistrée.')).toBeInTheDocument();
  });

  it('previews a brand colour, says why a grey is refused, and paints the saved colour', async () => {
    let saved = false;
    const calls = mockApi({
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/school': () => jsonReply(200, PROFILE),
      '/school/brand': (call) => {
        const body = call.body as { color: string; dryRun: boolean };
        if (body.color === '#808080')
          return jsonReply(422, {
            code: 'BRAND_COLOR_REFUSED',
            details: { reason: 'COLOR_WITHOUT_HUE' },
          });
        saved = saved || !body.dryRun;
        return jsonReply(200, { brandColor: body.color, brandTokens: TOKENS });
      },
      '/me': () =>
        jsonReply(200, {
          ...DIRECTOR,
          school: { ...DIRECTOR.school, brandTokens: saved ? TOKENS : null },
        }),
    });
    render(<App />);
    const field = await screen.findByLabelText('Code de la couleur');
    const save = screen.getByRole('button', { name: 'Enregistrer la couleur' });
    expect(save).toBeDisabled();

    fireEvent.change(field, { target: { value: '#808080' } });
    expect(await screen.findByText(/trop grise/)).toBeInTheDocument();
    expect(save).toBeDisabled();

    fireEvent.change(field, { target: { value: '#1A5FB4' } });
    await waitFor(() => expect(save).toBeEnabled());
    expect(screen.queryByText(/trop grise/)).not.toBeInTheDocument();
    fireEvent.click(save);

    await waitFor(() =>
      expect(calls.at(-2)).toMatchObject({
        method: 'PUT',
        path: '/school/brand',
        body: { color: '#1a5fb4', dryRun: false },
      }),
    );
    // The account had chosen no theme: it follows the colours of its school at once.
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'marque'));
    expect(document.getElementById('brand-theme')?.textContent).toContain(
      "[data-theme='marque'][data-mode='dark']{--primary:oklch(0.78 0.11 255)",
    );
    // The choice shows with the themes, under the preferences tab.
    fireEvent.click(screen.getByRole('link', { name: 'Préférences' }));
    expect(await screen.findByRole('radio', { name: /Couleurs de l'école/ })).toBeChecked();
  });

  it('offers only the themes of the school, and one of the ten leaves its colours', async () => {
    signedInAs({
      ...DIRECTOR,
      permissions: [],
      school: { ...DIRECTOR.school, allowedThemes: ['gomme', 'craie'], brandTokens: TOKENS },
    });
    useAppearance.setState({ theme: 'gomme', followsSchool: true });
    const calls = mockApi({
      '/me': (call) =>
        jsonReply(200, { ...DIRECTOR, user: { ...DIRECTOR.user, ...(call.body as object) } }),
    });
    render(<App />);
    const group = screen.getByRole('radiogroup', { name: 'Thèmes' });
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(screen.queryByRole('heading', { name: "Identité de l'école" })).not.toBeInTheDocument();

    fireEvent.click(within(group).getByRole('radio', { name: /Craie/ }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'craie');
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { themeCode: 'craie' } }),
    );
  });

  it('never lets a value that is not a colour reach the style sheet', async () => {
    const { installBrandTheme } = await import('../../theme/brand');
    installBrandTheme({
      light: { primary: 'red;} body{display:none', 'bad name': 'oklch(0.5 0.1 20)' },
      dark: { primary: 'oklch(0.7 0.1 20)' },
    });
    const css = document.getElementById('brand-theme')?.textContent ?? '';
    expect(css).toBe(
      "[data-theme='marque']{}[data-theme='marque'][data-mode='dark']{--primary:oklch(0.7 0.1 20)}",
    );
  });

  it('sends the chosen picture and shows the logo in the menu', async () => {
    let hasLogo = false;
    const calls = mockApi({
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/school': () => jsonReply(200, { ...PROFILE, hasLogo }),
      '/school/logo': () => {
        hasLogo = true;
        return jsonReply(201, { ...PROFILE, hasLogo });
      },
      '/school/logo-url': () => jsonReply(200, { logo: { url: 'http://localhost:3320/f/logo' } }),
      '/me': () => jsonReply(200, { ...DIRECTOR, school: { ...DIRECTOR.school, hasLogo } }),
    });
    render(<App />);
    const input = await screen.findByLabelText('Choisir une image');
    expect(screen.getByText('Aucun logo')).toBeInTheDocument();
    fireEvent.change(input, {
      target: { files: [new File(['fictitious'], 'logo.png', { type: 'image/png' })] },
    });
    expect(await screen.findByRole('img', { name: "Logo de l'école" })).toHaveAttribute(
      'src',
      'http://localhost:3320/f/logo',
    );
    expect(calls.some((call) => call.method === 'POST' && call.path === '/school/logo')).toBe(true);
    expect(screen.getByRole('button', { name: 'Retirer le logo' })).toBeInTheDocument();
  });

  it('lets the school choose who numbers its students', async () => {
    let profile = { ...PROFILE };
    const calls = mockApi({
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/school': (call) => {
        if (call.method === 'PATCH') profile = { ...profile, ...(call.body as object) };
        return jsonReply(200, profile);
      },
      '/me': () => jsonReply(200, DIRECTOR),
    });
    render(<App />);
    const choice = await screen.findByRole('radiogroup', { name: 'Matricule des élèves' });
    expect(within(choice).getByRole('radio', { name: /Attribué par opti-school/ })).toBeChecked();
    fireEvent.click(within(choice).getByRole('radio', { name: /Saisie libre/ }));

    await waitFor(() =>
      expect(within(choice).getByRole('radio', { name: /Saisie libre/ })).toBeChecked(),
    );
    expect(calls.find((call) => call.method === 'PATCH' && call.path === '/school')).toMatchObject({
      path: '/school',
      body: { registrationNumberMode: 'FREE' },
    });
    expect(await screen.findByText('Choix enregistré.')).toBeInTheDocument();
  });
});
