import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { jsonReply, mockApi } from '../../test/session';
import { useAtlasSession } from './atlas-session';

const NORTH = {
  schoolId: 's-north',
  code: 'NORTH',
  name: 'École du Nord',
  countryCode: 'GN',
  status: 'ACTIVE',
  registeredVia: 'SELF_REGISTRATION',
  createdAt: '2026-11-02T08:00:00.000Z',
  lastActivityAt: null,
};
const DETAILS = {
  ...NORTH,
  timezone: 'Africa/Conakry',
  currencyCode: 'GNF',
  defaultTheme: 'encre',
  enabledModules: ['STUDENTS', 'CANTEEN'],
  usage: { accounts: 3, usedBytes: 2048, fileCount: 2, migrations: 3 },
  messageCredit: { balance: 48800, currencyCode: 'GNF' },
};
const MODULES = [
  { code: 'STUDENTS', nameFr: 'Élèves', nameEn: 'Students', isCore: true },
  { code: 'CANTEEN', nameFr: 'Cantine et garderie', nameEn: 'Canteen', isCore: false },
  { code: 'TRANSPORT', nameFr: 'Transport', nameEn: 'Transport', isCore: false },
];

const OPERATORS = [
  {
    platformUserId: 'p-1',
    email: 'ada@example.org',
    firstName: 'Ada',
    lastName: 'Operator',
    status: 'ACTIVE',
    lastLoginAt: '2026-12-05T08:00:00.000Z',
    createdAt: '2026-11-01T08:00:00.000Z',
  },
  {
    platformUserId: 'p-2',
    email: 'bea@example.org',
    firstName: 'Bea',
    lastName: 'Second',
    status: 'INVITED',
    lastLoginAt: null,
    createdAt: '2026-12-01T08:00:00.000Z',
  },
  {
    platformUserId: 'p-3',
    email: 'cheick@example.org',
    firstName: 'Cheick',
    lastName: 'Third',
    status: 'DISABLED',
    lastLoginAt: null,
    createdAt: '2026-11-15T08:00:00.000Z',
  },
];

function signedInOperator(): void {
  useAtlasSession.setState({
    status: 'signedIn',
    accessToken: 'atlas-token',
    user: {
      platformUserId: 'p-1',
      email: 'ada@example.org',
      firstName: 'Ada',
      lastName: 'Operator',
      role: 'PLATFORM_OPERATOR',
    },
  });
}

describe('Atlas console', () => {
  beforeEach(() => {
    signedInOperator();
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await router.navigate('/atlas/login');
  });

  it('lists the schools with a labelled status, their origin and the counts', async () => {
    mockApi({
      '/atlas/schools': () =>
        jsonReply(200, {
          counts: { ACTIVE: 1, SUSPENDED: 2, PROVISIONING: 0, ARCHIVED: 0 },
          schools: [NORTH],
        }),
    });
    await router.navigate('/atlas');
    render(<App />);

    const row = (await screen.findByRole('link', { name: 'École du Nord' })).closest('tr');
    if (!row) throw new Error('No row for the school');
    expect(within(row).getByText('Active')).toBeInTheDocument();
    expect(within(row).getByText('Inscription libre')).toBeInTheDocument();
    expect(within(row).getByText('Guinée')).toBeInTheDocument();
    expect(within(row).getByText('Aucune')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Suspendue (2)' })).toBeInTheDocument();
  });

  it('switches a module and suspends the school only with a reason', async () => {
    const calls = mockApi({
      '/atlas/schools/s-north': (call) =>
        call.method === 'PATCH'
          ? jsonReply(200, {
              ...DETAILS,
              ...(call.body as { status?: string }),
              enabledModules: (call.body as { enabledModules?: string[] }).enabledModules ?? [
                'STUDENTS',
                'CANTEEN',
              ],
            })
          : jsonReply(200, DETAILS),
      '/atlas/modules': () => jsonReply(200, { items: MODULES }),
    });
    await router.navigate('/atlas/schools/s-north');
    render(<App />);

    expect(await screen.findByRole('checkbox', { name: /Élèves/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Transport' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        enabledModules: ['STUDENTS', 'CANTEEN', 'TRANSPORT'],
      }),
    );

    const suspend = screen.getByRole('button', { name: 'Suspendre' });
    expect(suspend).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'Impayé' } });
    fireEvent.click(suspend);
    expect(await screen.findByText('Suspendue')).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'PATCH').pop()?.body).toEqual({
      status: 'SUSPENDED',
      reason: 'Impayé',
    });
    expect(screen.getByRole('button', { name: 'Réactiver' })).toBeInTheDocument();
  });

  it('gathers the name, the display mode, About and the sign-out under the badge, without themes', async () => {
    mockApi({
      '/atlas/schools': () =>
        jsonReply(200, {
          counts: { ACTIVE: 0, SUSPENDED: 0, PROVISIONING: 0, ARCHIVED: 0 },
          schools: [],
        }),
    });
    await router.navigate('/atlas');
    render(<App />);
    // The top bar keeps the badge only: no name and no sign-out button beside it.
    expect(screen.queryByRole('button', { name: 'Se déconnecter' })).not.toBeInTheDocument();
    const badge = screen.getByRole('button', { name: 'Menu du compte' });
    expect(badge).toHaveTextContent('AO');
    fireEvent.click(badge);
    const menu = document.getElementById(badge.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(within(menu).getByText('Ada Operator')).toBeInTheDocument();
    expect(within(menu).getByText('Opérateur de la plateforme')).toBeInTheDocument();
    expect(
      within(within(menu).getByRole('radiogroup', { name: "Mode d'affichage" }))
        .getAllByRole('radio')
        .map((choice) => choice.textContent),
    ).toEqual(['Clair', 'Sombre', 'Automatique']);
    // The mode is the only choice of appearance left: no theme swatch, no configuration link.
    expect(within(menu).getAllByRole('radio')).toHaveLength(3);
    expect(within(menu).queryByRole('link', { name: 'Configuration' })).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('button', { name: 'À propos' }));
    const about = screen.getByRole('dialog', { name: "À propos d'opti-school" });
    expect(within(about).queryByText('Votre école')).not.toBeInTheDocument();
    fireEvent.click(within(about).getByRole('button', { name: 'Fermer' }));

    fireEvent.click(badge);
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(await screen.findByRole('heading', { name: 'Connexion à Atlas' })).toBeInTheDocument();
  });

  it('lists the operators with a labelled status, and no action on its own row', async () => {
    mockApi({ '/atlas/operators': () => jsonReply(200, { items: OPERATORS }) });
    await router.navigate('/atlas/operators');
    render(<App />);

    const own = (await screen.findByText('(vous)')).closest('tr');
    if (!own) throw new Error('No row for the operator');
    expect(within(own).getByText('Actif')).toBeInTheDocument();
    expect(within(own).queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: "Renvoyer l'invitation à Bea Second" }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Désactiver Bea Second' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réactiver Cheick Third' })).toBeInTheDocument();
    expect(screen.getByText('Invité')).toBeInTheDocument();
    expect(screen.getByText('Désactivé')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Opérateurs' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('invites an operator, who receives its link by e-mail', async () => {
    const calls = mockApi({
      '/atlas/operators': (call) =>
        call.method === 'POST'
          ? jsonReply(201, { ...OPERATORS[1], platformUserId: 'p-4', email: 'dio@example.org' })
          : jsonReply(200, { items: OPERATORS }),
    });
    await router.navigate('/atlas/operators');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Inviter un opérateur' }));
    const dialog = screen.getByRole('dialog', { name: 'Inviter un opérateur' });
    fireEvent.click(within(dialog).getByRole('button', { name: "Envoyer l'invitation" }));
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/^Prénom/), { target: { value: ' Dio ' } });
    fireEvent.change(within(dialog).getByLabelText(/^Nom/), { target: { value: 'Fourth' } });
    fireEvent.change(within(dialog).getByLabelText(/^Adresse e-mail/), {
      target: { value: 'dio@example.org' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Envoyer l'invitation" }));
    expect(await screen.findByText('Invitation envoyée à dio@example.org.')).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      firstName: 'Dio',
      lastName: 'Fourth',
      email: 'dio@example.org',
    });
  });

  it('disables an operator after a confirmation, and translates a refusal', async () => {
    const calls = mockApi({
      '/atlas/operators': () => jsonReply(200, { items: OPERATORS }),
      '/atlas/operators/p-2/disable': () =>
        jsonReply(409, { code: 'LAST_OPERATOR', message: 'Refused' }),
    });
    await router.navigate('/atlas/operators');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Désactiver Bea Second' }));
    const dialog = screen.getByRole('dialog', { name: 'Désactiver Bea Second' });
    expect(calls.some((call) => call.path.endsWith('/disable'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Désactiver' }));
    expect(
      await within(dialog).findByText('La plateforme doit garder au moins un opérateur actif.'),
    ).toBeInTheDocument();
  });

  it('sends an operator without a session to the sign-in page', async () => {
    useAtlasSession.setState({ status: 'signedOut', accessToken: null, user: null });
    mockApi({});
    await router.navigate('/atlas/themes');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Connexion à Atlas' })).toBeInTheDocument();
  });
});
