import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import {
  type ApiCall,
  DIRECTOR,
  jsonReply,
  mockApi,
  PROFILE,
  signedInAs,
} from '../../test/session';

const account = (
  userId: string,
  firstName: string,
  status: string,
  roles: string[],
  lastLoginAt: string | null = null,
  staffMemberId: string | null = `sheet-${userId}`,
) => ({
  userId,
  firstName,
  lastName: 'Demo',
  phone: null,
  email: `${firstName.toLowerCase()}@example.org`,
  status,
  roles,
  lastLoginAt,
  staffMemberId,
});

const ACCOUNTS = [
  account('u-1', 'Awa', 'ACTIVE', ['DIRECTOR'], '2026-11-30T08:00:00.000Z'),
  account('u-2', 'Binta', 'ACTIVE', ['ACCOUNTANT']),
  account('u-3', 'Cire', 'INVITED', ['TEACHER']),
  account('u-4', 'Dalanda', 'DISABLED', ['DRIVER']),
  // An account from before the rule: it has no staff sheet yet.
  account('u-6', 'Fanta', 'ACTIVE', ['NON_TEACHING_STAFF'], null, null),
];

describe('Accounts of the school', () => {
  let calls: ApiCall[];
  const sent = (path: string) => calls.find((call) => call.path === path && call.method !== 'GET');

  beforeEach(async () => {
    signedInAs();
    calls = mockApi({
      '/school': () => jsonReply(200, PROFILE),
      '/users': (call) =>
        call.method === 'POST'
          ? jsonReply(201, { userId: 'u-5', status: 'INVITED' })
          : jsonReply(200, { items: ACCOUNTS }),
      '/users/u-1/roles': () => jsonReply(200, { ...ACCOUNTS[0], roles: ['DIRECTOR', 'TEACHER'] }),
      '/me': () => jsonReply(200, DIRECTOR),
      '/users/u-2/roles': () => jsonReply(200, ACCOUNTS[1]),
      '/users/u-6/roles': () => jsonReply(200, ACCOUNTS[4]),
      '/sections': () =>
        jsonReply(200, {
          items: [{ sectionId: 's-p', code: 'PRIMARY', isActive: true, levels: [] }],
        }),
      '/users/u-2/disable': () => jsonReply(200, ACCOUNTS[1]),
      '/users/u-4/enable': () => jsonReply(200, ACCOUNTS[3]),
      '/users/u-3/invitation': () => jsonReply(204, null),
    });
    await router.navigate('/accounts');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const row = async (name: string): Promise<HTMLElement> =>
    (await screen.findByRole('rowheader', { name: new RegExp(name) })).closest('tr') as HTMLElement;

  it('lists the accounts with roles and a labelled status, and only its roles on oneself', async () => {
    render(<App />);
    const own = await row('Awa Demo');
    expect(own).toHaveTextContent('(vous)');
    expect(own).toHaveTextContent('Directeur');
    expect(own).toHaveTextContent('Actif');
    // A director changes its own roles, never its own access (05/12/2026).
    expect(within(own).getAllByRole('button')).toHaveLength(1);
    expect(within(own).getByRole('button', { name: 'Changer mes rôles' })).toBeInTheDocument();
    expect(await row('Cire Demo')).toHaveTextContent('Invité');
    expect(await row('Dalanda Demo')).toHaveTextContent('Désactivé');
    expect(await row('Binta Demo')).toHaveTextContent('Jamais');
    // An entry of the settings block of the menu, not a tab of the configuration.
    const settings = within(screen.getByRole('navigation')).getByRole('group', {
      name: 'Paramètres',
    });
    expect(within(settings).getByRole('link', { name: 'Comptes' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Comptes' })).toBeInTheDocument();
  });

  it('invites with one role at least and the details of the staff sheet opened with the account', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Inviter un compte' }));
    const dialog = screen.getByRole('dialog', { name: 'Inviter un compte' });
    fireEvent.change(within(dialog).getByLabelText(/^Prénom/), { target: { value: ' Elhadj ' } });
    fireEvent.change(within(dialog).getByLabelText(/^Nom/), { target: { value: 'Sow' } });
    fireEvent.change(within(dialog).getByLabelText(/^Adresse e-mail/), {
      target: { value: 'elhadj@example.org' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Envoyer l'invitation" }));
    expect(within(dialog).getByText('Cochez au moins un rôle.')).toBeInTheDocument();
    expect(sent('/users')).toBeUndefined();

    // The section is asked for a teacher only.
    const sheet = within(dialog).getByRole('group', { name: 'Fiche du personnel' });
    expect(within(sheet).queryByRole('combobox', { name: /Section/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Enseignant' }));
    fireEvent.click(within(dialog).getByRole('button', { name: "Envoyer l'invitation" }));
    // Roles alone are not enough: the sheet of the account is not filled yet.
    expect(within(sheet).getByText('Numéro de téléphone invalide.')).toBeInTheDocument();
    expect(sent('/users')).toBeUndefined();

    fireEvent.change(within(sheet).getByLabelText('Téléphone'), {
      target: { value: '620 00 00 10' },
    });
    fireEvent.change(within(sheet).getByLabelText('Poste occupé'), {
      target: { value: 'Enseignant de CP' },
    });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Homme' }));
    fireEvent.click(within(sheet).getByRole('combobox', { name: "Section de l'enseignant" }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Primaire' }));
    fireEvent.click(within(dialog).getByRole('button', { name: "Envoyer l'invitation" }));
    await waitFor(() =>
      expect(sent('/users')?.body).toEqual({
        firstName: 'Elhadj',
        lastName: 'Sow',
        phone: '620 00 00 10',
        email: 'elhadj@example.org',
        roles: ['TEACHER'],
        sheet: { gender: 'MALE', jobTitle: 'Enseignant de CP', sectionId: 's-p' },
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitation envoyée à elhadj@example.org.',
    );
  });

  it('asks the staff sheet of an account that has none when its roles change', async () => {
    render(<App />);
    // An account with its sheet is asked for nothing more.
    fireEvent.click(await screen.findByRole('button', { name: 'Changer les rôles de Binta Demo' }));
    expect(screen.queryByRole('group', { name: 'Fiche du personnel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));

    fireEvent.click(screen.getByRole('button', { name: 'Changer les rôles de Fanta Demo' }));
    const dialog = screen.getByRole('dialog', { name: 'Changer les rôles de Fanta Demo' });
    const sheet = within(dialog).getByRole('group', { name: 'Fiche du personnel' });
    expect(sheet).toHaveTextContent("Ce compte n'a pas encore de fiche du personnel");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les rôles' }));
    expect(sent('/users/u-6/roles')).toBeUndefined();

    fireEvent.change(within(sheet).getByLabelText('Téléphone'), {
      target: { value: '+224620000011' },
    });
    fireEvent.change(within(sheet).getByLabelText('Poste occupé'), {
      target: { value: 'Surveillante' },
    });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Femme' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les rôles' }));
    await waitFor(() =>
      expect(sent('/users/u-6/roles')?.body).toEqual({
        roles: ['NON_TEACHING_STAFF'],
        sheet: { gender: 'FEMALE', jobTitle: 'Surveillante', phone: '+224620000011' },
      }),
    );
  });

  it('lets a director add roles to itself and keep its director role (05/12/2026)', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Changer mes rôles' }));
    const roles = screen.getByRole('dialog', { name: 'Changer mes rôles' });
    const director = within(roles).getByRole('checkbox', { name: 'Directeur' });
    expect(director).toBeChecked();
    expect(director).toBeDisabled();
    fireEvent.click(within(roles).getByRole('checkbox', { name: 'Enseignant' }));
    fireEvent.click(within(roles).getByRole('button', { name: 'Enregistrer les rôles' }));
    await waitFor(() =>
      expect(sent('/users/u-1/roles')).toMatchObject({
        method: 'PUT',
        body: { roles: ['DIRECTOR', 'TEACHER'] },
      }),
    );
  });

  it('gives no action on oneself without the right to change its own roles', async () => {
    signedInAs({
      ...DIRECTOR,
      permissions: DIRECTOR.permissions.filter((permission) => permission !== 'USER_SELF_ROLES'),
    });
    render(<App />);
    const own = await row('Awa Demo');
    expect(within(own).queryByRole('button')).not.toBeInTheDocument();
  });

  it('changes the roles, sends an invitation again, disables after a confirmation and gives back', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Changer les rôles de Binta Demo' }));
    const roles = screen.getByRole('dialog', { name: 'Changer les rôles de Binta Demo' });
    expect(within(roles).getByRole('checkbox', { name: 'Comptable' })).toBeChecked();
    fireEvent.click(within(roles).getByRole('checkbox', { name: 'Enseignant' }));
    fireEvent.click(within(roles).getByRole('button', { name: 'Enregistrer les rôles' }));
    await waitFor(() =>
      expect(sent('/users/u-2/roles')).toMatchObject({
        method: 'PUT',
        body: { roles: ['ACCOUNTANT', 'TEACHER'] },
      }),
    );

    // Only an invited account can receive its link again.
    expect(
      screen.queryByRole('button', { name: "Renvoyer l'invitation à Binta Demo" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Renvoyer l'invitation à Cire Demo" }));
    await waitFor(() => expect(sent('/users/u-3/invitation')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Désactiver le compte de Binta Demo' }));
    expect(sent('/users/u-2/disable')).toBeUndefined();
    const confirm = screen.getByRole('dialog', { name: 'Désactiver le compte de Binta Demo' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Désactiver le compte' }));
    await waitFor(() => expect(sent('/users/u-2/disable')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Réactiver le compte de Dalanda Demo' }));
    await waitFor(() => expect(sent('/users/u-4/enable')).toBeDefined());
  });

  it('keeps the screen and its menu entry from an account that does not manage the accounts', async () => {
    signedInAs({
      ...DIRECTOR,
      roles: ['ACCOUNTANT'],
      permissions: DIRECTOR.permissions.filter((permission) => permission !== 'USER_MANAGE'),
    });
    render(<App />);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('link', { name: 'Comptes' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.path === '/users')).toBe(false);
  });
});
