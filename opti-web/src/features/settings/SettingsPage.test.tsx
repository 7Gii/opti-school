import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { version } from '../../../package.json';
import { App } from '../../app/App';
import { router } from '../../app/router';
import { useAppearance } from '../../stores/appearance.store';
import {
  type ApiCall,
  DIRECTOR,
  jsonReply,
  mockApi,
  PROFILE,
  signedInAs,
} from '../../test/session';

describe('SettingsPage', () => {
  let calls: ApiCall[];

  beforeEach(async () => {
    localStorage.clear();
    useAppearance.setState({ theme: 'encre', mode: 'system' });
    signedInAs();
    // PATCH /me answers with the profile as saved.
    calls = mockApi({
      '/school': () => jsonReply(200, PROFILE),
      '/files/usage': () => jsonReply(200, { usedBytes: 1_572_864, fileCount: 12 }),
      '/me': (call) =>
        jsonReply(200, { ...DIRECTOR, user: { ...DIRECTOR.user, ...(call.body as object) } }),
    });
    await router.navigate('/');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the 10 themes', async () => {
    await router.navigate('/settings');
    render(<App />);
    const group = screen.getByRole('radiogroup', { name: 'Thèmes' });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(10);
  });

  it('applies a theme and a mode at once, remembers them and saves them on the account', async () => {
    await router.navigate('/settings');
    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /Gomme/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Sombre' }));

    expect(document.documentElement).toHaveAttribute('data-theme', 'gomme');
    expect(document.documentElement).toHaveAttribute('data-mode', 'dark');
    expect(JSON.parse(localStorage.getItem('opti-appearance') ?? '{}')).toMatchObject({
      state: { theme: 'gomme', mode: 'dark' },
    });
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({
        method: 'PATCH',
        path: '/me',
        body: { themeCode: 'gomme', displayMode: 'DARK' },
      }),
    );
  });

  it('shows the logo and the name of the school in the About sheet', async () => {
    signedInAs({ ...DIRECTOR, school: { ...DIRECTOR.school, hasLogo: true } });
    mockApi({
      '/school': () => jsonReply(200, { ...PROFILE, hasLogo: true }),
      '/school/logo-url': () => jsonReply(200, { logo: { url: 'http://localhost:3320/f/logo' } }),
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu du compte' }));
    fireEvent.click(screen.getByRole('button', { name: 'À propos' }));
    const about = screen.getByRole('dialog', { name: "À propos d'opti-school" });
    expect(await within(about).findByRole('img', { name: "Logo de l'école" })).toHaveAttribute(
      'src',
      'http://localhost:3320/f/logo',
    );
    expect(within(about).getByText('École de démonstration')).toBeInTheDocument();
  });

  it('shows the storage of the school to whoever manages its settings', async () => {
    await router.navigate('/settings');
    render(<App />);
    // The storage is a setting of the school: it sits under its tab, not with the preferences.
    expect(screen.queryByRole('heading', { name: 'Stockage' })).not.toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Sections de la configuration' });
    fireEvent.click(within(tabs).getByRole('link', { name: 'École' }));
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByText(/1,5\sMo/)).toBeInTheDocument();
  });

  it('shows the tabs an account may open, and sends it back from a tab it may not', async () => {
    await router.navigate('/settings');
    render(<App />);
    const tabs = screen.getByRole('navigation', { name: 'Sections de la configuration' });
    // The school of the test has no messaging module: its tab is not offered.
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Préférences', 'École']);
    await router.navigate('/settings/messaging');
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    expect(screen.getByRole('radiogroup', { name: 'Thèmes' })).toBeInTheDocument();
  });

  it('offers the configuration and the About sheet from the account badge, not the appearance', () => {
    render(<App />);
    const badge = screen.getByRole('button', { name: 'Menu du compte' });
    expect(badge).toHaveTextContent('AD');
    // The configuration is no longer an entry of the left panel: the badge is its only door.
    expect(screen.queryByRole('link', { name: 'Configuration' })).not.toBeInTheDocument();
    fireEvent.click(badge);
    const openMenu = (): HTMLElement =>
      document.getElementById(badge.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(within(openMenu()).queryByRole('radio')).not.toBeInTheDocument();

    fireEvent.click(within(openMenu()).getByRole('button', { name: 'À propos' }));
    const about = screen.getByRole('dialog', { name: "À propos d'opti-school" });
    expect(within(about).getByText(`Version ${version}`)).toBeInTheDocument();
    // Without a logo, the name of the school stands alone, next to a neutral school icon.
    expect(within(about).getByText('École de démonstration')).toBeInTheDocument();
    expect(within(about).queryByRole('img', { name: "Logo de l'école" })).not.toBeInTheDocument();
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(within(about).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(badge).toHaveFocus();

    fireEvent.click(badge);
    fireEvent.click(within(openMenu()).getByRole('link', { name: 'Configuration' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Configuration' })).toBeInTheDocument();
  });
});
