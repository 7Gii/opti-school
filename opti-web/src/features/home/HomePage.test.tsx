import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';

// A director who reads the dashboard and manages the settings of the school.
const READER = {
  ...DIRECTOR,
  permissions: [...DIRECTOR.permissions, 'DASHBOARD_READ', 'SCHOOL_SETTINGS_MANAGE'],
};

const INDICATORS = {
  accounts: { active: 3, invited: 2 },
  staffCount: null,
  sectionCount: 4,
  yearCount: 0,
};

describe('HomePage (05/12/2026)', () => {
  beforeEach(async () => {
    mockApi({
      '/dashboard/school': () => jsonReply(200, INDICATORS),
      '/sections': () => jsonReply(200, { items: [] }),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the indicators of the school before its first year, and no state of the API', async () => {
    signedInAs(READER);
    await router.navigate('/');
    render(<App />);
    const school = await screen.findByRole('region', { name: 'Votre école' });
    expect(within(school).getByText('Comptes actifs').nextSibling).toHaveTextContent('3');
    expect(within(school).getByText('Invitations en attente').nextSibling).toHaveTextContent('2');
    expect(within(school).getByText('Sections ouvertes').nextSibling).toHaveTextContent('4');
    // The staff module is off: no staff count.
    expect(within(school).queryByText('Membres du personnel')).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: "Créer l'année scolaire" })).toHaveAttribute(
      'href',
      '/classes',
    );
    expect(screen.queryByText("État de l'API")).not.toBeInTheDocument();
  });

  it('shows no indicator to an account that does not read the dashboard', async () => {
    signedInAs(DIRECTOR);
    await router.navigate('/');
    render(<App />);
    expect(await screen.findByText(/Votre menu, à gauche/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Votre école' })).not.toBeInTheDocument();
  });
});
