import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from '../structure/structure-api';

const YEARS = [
  {
    schoolYearId: 'y-2',
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 1,
  },
];
const fee = (feeTypeId: string, name: string, category: string) => ({
  feeTypeId,
  schoolYearId: 'y-2',
  name,
  category,
  sortOrder: 1,
  dueOn: null,
  reminderDays: null,
  penaltyRate: null,
  isActive: true,
});
const GRID = {
  currencyCode: 'GNF',
  feeTypes: [
    fee('f-1', 'Inscription', 'REGISTRATION'),
    fee('f-2', 'Tranche 1', 'TUITION'),
    fee('f-3', 'Tranche 2', 'TUITION'),
  ],
  classes: [],
};
const STUDENT = {
  studentId: 'st-1',
  enrollmentId: 'e-1',
  registrationNumber: '260001C',
  firstName: 'Awa',
  lastName: 'Testeur',
  gender: 'FEMALE',
  bornOn: '2015-03-12',
  hasPhoto: false,
  classId: 'c-1',
  className: 'CP A',
  sectionCode: 'PRIMARY',
  kind: 'NEW',
  status: 'ACTIVE',
  isBoarding: false,
  enrolledOn: '2026-10-02',
  guardianName: null,
  guardianPhone: null,
};
const waiver = (waiverId: string, kind: string, more = {}) => ({
  waiverId,
  enrollmentId: 'e-1',
  studentId: 'st-1',
  studentName: 'Awa Testeur',
  registrationNumber: '260001C',
  classId: 'c-1',
  className: 'CP A',
  kind,
  feeTypeId: null,
  feeTypeName: null,
  amount: null,
  prorataTypeId: null,
  prorataTypeName: null,
  rate: null,
  reason: null,
  isActive: true,
  grantedAt: '2026-10-05T10:00:00.000Z',
  revokedAt: null,
  revokeReason: null,
  ...more,
});
const WAIVERS = [
  waiver('w-1', 'DISCOUNT', { feeTypeId: 'f-2', feeTypeName: 'Tranche 1', amount: '200000.00' }),
  waiver('w-2', 'PRORATA', { prorataTypeId: 'p-1', prorataTypeName: 'Demi', rate: '50.00' }),
];
const GRANTER = {
  ...DIRECTOR,
  permissions: [...DIRECTOR.permissions, 'FEE_MANAGE', 'WAIVER_GRANT'],
};

describe('Waivers and prorata of the year', () => {
  let calls: ApiCall[];
  const posted = (path: string): ApiCall[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path);

  function open(routes: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/class-fees': () => jsonReply(200, GRID),
      '/waivers': (call) =>
        call.method === 'POST'
          ? jsonReply(201, { waiverIds: ['w-9'] })
          : jsonReply(200, { items: WAIVERS }),
      '/prorata-types': () =>
        jsonReply(200, {
          items: [{ prorataTypeId: 'p-1', name: 'Demi', rate: '50.00', isActive: true }],
        }),
      '/students/query': () =>
        jsonReply(200, {
          items: [STUDENT],
          total: 1,
          counts: { total: 1, active: 1, inactive: 0, boarding: 0 },
        }),
      ...routes,
    });
    render(<App />);
  }

  beforeEach(async () => {
    useYearChoice.setState({ yearId: null });
    signedInAs(GRANTER);
    await router.navigate('/fees/waivers');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the waivers and the prorata apart, each with its detail', async () => {
    open();
    const granted = await screen.findByRole('table', {
      name: 'Bourses, réductions et inscriptions protégées',
    });
    expect(await within(granted).findByText(/200\s000\sGNF/)).toBeInTheDocument();
    const history = screen.getByRole('table', { name: 'Historique des prorata' });
    expect(within(history).getByText('Demi (50 %)')).toBeInTheDocument();
  });

  it('shows no grant nor revoke to an account that only reads the fees', async () => {
    signedInAs(DIRECTOR);
    open();
    await screen.findByRole('table', { name: 'Historique des prorata' });
    expect(screen.queryByRole('button', { name: 'Accorder une remise' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Retirer/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Attribuer un prorata' })).toBeNull();
  });

  it('grants a scholarship on the ticked installments to the student found', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Accorder une remise' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accorder' }));
    expect(await within(dialog).findAllByRole('alert')).not.toHaveLength(0);
    expect(posted('/waivers')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Élève'), { target: { value: 'awa' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Awa Testeur/ }));
    // The search travelled in the body of a POST, not in a URL.
    expect(posted('/students/query').at(-1)?.body).toMatchObject({ search: 'awa', yearId: 'y-2' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Bourse' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Tranche 2' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accorder' }));
    await waitFor(() => expect(posted('/waivers')).toHaveLength(1));
    expect(posted('/waivers')[0]?.body).toEqual({
      kind: 'SCHOLARSHIP',
      enrollmentId: 'e-1',
      reason: null,
      feeTypeIds: ['f-3'],
    });
  });

  it('asks for a fee type and an amount before a discount leaves', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Accorder une remise' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Élève'), { target: { value: 'awa' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Awa Testeur/ }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Réduction' }));
    fireEvent.change(within(dialog).getByLabelText('Montant de la réduction (GNF)'), {
      target: { value: '0' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accorder' }));
    expect(await within(dialog).findByText(/Montant invalide/)).toBeVisible();
    expect(posted('/waivers')).toHaveLength(0);
  });

  it('revokes a waiver only with a reason', async () => {
    open({ '/waivers/w-1/revoke': () => jsonReply(204, null) });
    fireEvent.click(
      (await screen.findAllByRole('button', { name: 'Retirer la remise de Awa Testeur' }))[0] ??
        document.body,
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Donnez le motif');
    fireEvent.change(within(dialog).getByLabelText('Motif du retrait'), {
      target: { value: 'Erreur de saisie' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer' }));
    await waitFor(() => expect(posted('/waivers/w-1/revoke')).toHaveLength(1));
    expect(posted('/waivers/w-1/revoke')[0]?.body).toEqual({ reason: 'Erreur de saisie' });
  });

  it('assigns a prorata type to the students ticked in a class', async () => {
    open({
      '/classes': () => jsonReply(200, { items: [{ classId: 'c-1', name: 'CP A' }], total: 1 }),
      '/prorata-types/assign': () => jsonReply(200, { assigned: 1 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Attribuer un prorata' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Type de prorata' }));
    fireEvent.mouseDown(within(dialog).getByRole('option', { name: 'Demi (50 %)' }));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Classe' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: 'CP A' }));
    const student = await within(dialog).findByRole('checkbox', { name: /Awa Testeur/ });
    expect(within(dialog).getByText('a déjà : Demi')).toBeInTheDocument();
    fireEvent.click(student);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attribuer à 1 élève' }));
    await waitFor(() => expect(posted('/prorata-types/assign')).toHaveLength(1));
    expect(posted('/prorata-types/assign')[0]?.body).toEqual({
      prorataTypeId: 'p-1',
      enrollmentIds: ['e-1'],
    });
  });
});
