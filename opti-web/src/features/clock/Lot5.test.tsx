import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { returnPath } from '../auth/return-path';
import { type HrRules } from '../hr/hr-api';
import { previewNet } from '../payroll/payroll-api';
import { useYearChoice } from '../structure/structure-api';

const RECOMMENDED: HrRules = {
  mode: 'OBSERVATION',
  workStartsAt: '08:00',
  workEndsAt: '16:00',
  workingWeekdays: [1, 2, 3, 4, 5],
  fineKind: 'DAILY_PERCENT',
  missedExitCredit: 'PARTIAL',
  missedExitCreditPercent: 50,
  missedExitFine: '10.00',
  missedExitFreePerMonth: 2,
  missedExitSurchargeFrom: 5,
  missedExitSurchargedFine: '20.00',
  absenceJustificationHours: 48,
  isSickLeavePaid: true,
  secondAbsenceFine: '25.00',
  furtherAbsenceFine: '50.00',
  lateToleranceMinutes: 10,
  lateMajorMinutes: 30,
  lateFine: '5.00',
  lateCountBeforeSurcharge: 3,
  lateSurchargedFine: '10.00',
  isEarlyDepartureLate: true,
};
const YEARS = [
  {
    schoolYearId: 'y-1',
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 2,
  },
];
const HR = {
  ...DIRECTOR,
  school: {
    ...DIRECTOR.school,
    enabledModules: [...DIRECTOR.school.enabledModules, 'STAFF', 'PAYROLL'],
  },
  permissions: [
    ...DIRECTOR.permissions,
    'HR_RULES_READ',
    'HR_RULES_MANAGE',
    'CLOCK_SELF',
    'CLOCK_READ',
    'CLOCK_MANAGE',
    'MANDATE_READ',
    'MANDATE_MANAGE',
    'USER_READ',
    'PAYROLL_READ',
    'PAYROLL_MANAGE',
  ],
};
const PERSON = {
  staffMemberId: 'm-1',
  staffNumber: 'PRS-0001',
  fullName: 'Premier Agent',
  kind: 'EMPLOYEE',
  payrollGroup: 'MANAGEMENT',
};
const DAY = {
  ...PERSON,
  date: '2026-11-05',
  situation: 'ABSENT',
  expectedStartsAt: '08:00',
  expectedEndsAt: '16:00',
  arrival: null,
  departure: null,
  lateMinutes: 0,
  isLate: false,
  isMajorLate: false,
  isMissedExit: false,
  isEarlyDeparture: false,
  workedMinutes: 0,
  justification: null,
  fineAmount: '5000.00',
};
const SUMMARY = {
  ...PERSON,
  followsTimetable: false,
  expectedDays: 5,
  clockedDays: 3,
  lateCount: 2,
  majorLateCount: 1,
  absenceCount: 2,
  excusedCount: 0,
  missedExitCount: 1,
  earlyDepartureCount: 0,
  workedMinutes: 925,
  fineAmount: '11000.00',
};
const MANDATE = {
  mandateId: 'md-1',
  userId: 'u-2',
  moduleCode: 'STAFF',
  level: 'READ',
  startsOn: '2026-01-01',
  endsOn: null,
  status: 'ACTIVE',
  reason: 'Suivi du personnel',
  holderName: 'Comptable Demo',
  grantedByName: 'Awa Demo',
  grantedAt: '2026-11-01T09:00:00.000Z',
  revokedAt: null,
  revokedByName: null,
  revocationReason: null,
};

describe('Lot 5: HR rules, schedules, clocking and mandates', () => {
  let calls: ApiCall[];
  const sent = (path: string, method = 'POST') =>
    calls.find((call) => call.path === path && call.method === method)?.body;

  function open(more: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/hr/rules': (call) =>
        call.method === 'PUT'
          ? jsonReply(200, {
              schoolYearId: 'y-1',
              rules: (call.body as { rules: unknown }).rules,
              source: 'YEAR',
              version: 1,
              currencyCode: 'GNF',
              recommended: RECOMMENDED,
            })
          : jsonReply(200, {
              schoolYearId: 'y-1',
              rules: RECOMMENDED,
              source: 'RECOMMENDED',
              version: 0,
              currencyCode: 'GNF',
              recommended: RECOMMENDED,
            }),
      '/hr/changes': () => jsonReply(200, { items: [] }),
      '/hr/schedules': () =>
        jsonReply(200, {
          items: [
            {
              staffMemberId: 'm-1',
              staffNumber: 'PRS-0001',
              fullName: 'Premier Agent',
              jobTitle: 'Gardien',
              followsSchool: true,
              days: [],
            },
          ],
        }),
      '/staff/m-1/schedule': () =>
        jsonReply(200, {
          staffMemberId: 'm-1',
          staffNumber: 'PRS-0001',
          fullName: 'Premier Agent',
          jobTitle: 'Gardien',
          followsSchool: false,
          days: [],
        }),
      '/clock/staff': () => jsonReply(200, { items: [PERSON] }),
      '/clock/me': () =>
        jsonReply(200, {
          hasStaffSheet: true,
          today: '2026-11-20',
          arrival: '07:58',
          departure: null,
          month: { clockedDays: 14, lateCount: 1, absenceCount: 0, missedExitCount: 0 },
        }),
      '/clock': () =>
        jsonReply(201, {
          clockEventId: 'c-1',
          staffMemberId: 'm-1',
          workedOn: '2026-11-19',
          kind: 'ARRIVAL',
          time: '08:05',
        }),
      '/clock/history/query': (call) => {
        const view = (call.body as { view: string }).view;
        return jsonReply(200, {
          mode: 'ENFORCEMENT',
          currencyCode: 'GNF',
          kpis: {
            clockedDays: 3,
            lateCount: 2,
            absenceCount: 2,
            missedExitCount: 1,
            fineAmount: '11000.00',
          },
          items: [view === 'DAILY' ? DAY : SUMMARY],
          total: 1,
        });
      },
      '/clock/justifications': () => jsonReply(201, {}),
      '/clock/scan': () =>
        jsonReply(201, {
          clockEventId: 'c-2',
          staffMemberId: 'm-1',
          workedOn: '2026-11-20',
          kind: 'ARRIVAL',
          time: '08:02',
        }),
      '/mandates': (call) =>
        call.method === 'POST'
          ? jsonReply(201, MANDATE)
          : jsonReply(200, {
              items: [MANDATE],
              modules: [
                {
                  moduleCode: 'STAFF',
                  levels: {
                    READ: ['STAFF_READ', 'HR_RULES_READ', 'CLOCK_READ'],
                    MANAGE: ['STAFF_READ', 'HR_RULES_READ', 'CLOCK_READ', 'HR_RULES_MANAGE'],
                  },
                },
              ],
            }),
      '/mandates/md-1/revoke': () => jsonReply(200, { ...MANDATE, status: 'REVOKED' }),
      '/users': () =>
        jsonReply(200, {
          items: [
            {
              userId: 'u-1',
              firstName: 'Awa',
              lastName: 'Demo',
              status: 'ACTIVE',
              roles: ['DIRECTOR'],
            },
            {
              userId: 'u-2',
              firstName: 'Comptable',
              lastName: 'Demo',
              status: 'ACTIVE',
              roles: ['ACCOUNTANT'],
            },
          ],
        }),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
      ...more,
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(HR);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('publishes the HR rules of the year from the version read, and checks them first', async () => {
    await router.navigate('/hr');
    open();
    expect(await screen.findByText('Valeurs recommandées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Application' }));
    fireEvent.change(screen.getByLabelText('Tolérance (minutes)'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les règles' }));
    expect(
      await screen.findByText('Le retard important doit dépasser la tolérance.'),
    ).toBeInTheDocument();
    expect(sent('/hr/rules', 'PUT')).toBeUndefined();
    fireEvent.change(screen.getByLabelText('Tolérance (minutes)'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les règles' }));
    await waitFor(() =>
      expect(sent('/hr/rules', 'PUT')).toEqual({
        yearId: 'y-1',
        version: 0,
        rules: { ...RECOMMENDED, mode: 'ENFORCEMENT', lateToleranceMinutes: 15 },
      }),
    );
    expect(await screen.findByText('Version 1')).toBeInTheDocument();
  });

  it('only reads the rules without the right to set them', async () => {
    signedInAs({
      ...HR,
      permissions: HR.permissions.filter((permission) => permission !== 'HR_RULES_MANAGE'),
    });
    await router.navigate('/hr');
    open();
    expect(await screen.findByText(/seul un mandat RH/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer les règles' })).toBeNull();
  });

  it('sets the days of an employee and copies one day on the others', async () => {
    await router.navigate('/hr/schedules');
    open();
    fireEvent.click(
      await screen.findByRole('button', { name: "Modifier l'horaire de Premier Agent" }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Horaire de Premier Agent' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lundi' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mardi' }));
    fireEvent.change(within(dialog).getByLabelText('Début du Lundi'), {
      target: { value: '07:00' },
    });
    fireEvent.click(
      within(dialog).getAllByRole('button', {
        name: 'Copier sur tous les jours cochés',
      })[0] as HTMLElement,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(sent('/staff/m-1/schedule', 'PUT')).toEqual({
        days: [
          { weekday: 1, startsAt: '07:00', endsAt: '16:00' },
          { weekday: 2, startsAt: '07:00', endsAt: '16:00' },
        ],
      }),
    );
  });

  it('shows the history with its figures, the filters in the body, and justifies an absence', async () => {
    await router.navigate('/clock/history');
    open();
    expect(await screen.findByText('2 dont 1 importants')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: /^Pointage du/ });
    expect(within(table).getByText('15 h 25')).toBeInTheDocument();
    const listed = calls.find((call) => call.path === '/clock/history/query');
    expect(listed?.query).toEqual({});
    expect(listed?.body).toMatchObject({ yearId: 'y-1', view: 'SUMMARY', page: 1 });
    expect(screen.getByText(/Mode application/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Jour par jour' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: "Justifier l'absence de Premier Agent du 2026-11-05",
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: /Justifier l'absence/ });
    fireEvent.change(within(dialog).getByLabelText('Précision (certificat, raison)'), {
      target: { value: 'Certificat médical' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Justifier l'absence" }));
    await waitFor(() =>
      expect(sent('/clock/justifications')).toEqual({
        yearId: 'y-1',
        staffMemberId: 'm-1',
        absentOn: '2026-11-05',
        kind: 'SICK',
        note: 'Certificat médical',
      }),
    );
  });

  it('enters a clocking by the office, never without a reason', async () => {
    await router.navigate('/clock');
    open();
    expect(await screen.findByText('07:58')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Saisir un pointage' }));
    const dialog = await screen.findByRole('dialog', { name: 'Saisir un pointage' });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Personne' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: /Premier Agent/ }));
    fireEvent.change(within(dialog).getByLabelText('Jour'), { target: { value: '2026-11-19' } });
    fireEvent.change(within(dialog).getByLabelText('Heure'), { target: { value: '08:05' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le pointage' }));
    expect(
      within(dialog).getByText('Donnez le motif (3 caractères au moins).'),
    ).toBeInTheDocument();
    expect(sent('/clock')).toBeUndefined();
    fireEvent.change(within(dialog).getByLabelText('Motif'), {
      target: { value: 'Badge oublié' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le pointage' }));
    await waitFor(() =>
      expect(sent('/clock')).toEqual({
        staffMemberId: 'm-1',
        workedOn: '2026-11-19',
        kind: 'ARRIVAL',
        time: '08:05',
        reason: 'Badge oublié',
      }),
    );
  });

  it('clocks in once from the link of the QR code', async () => {
    await router.navigate('/clock/scan?t=2026-11-20.signature');
    open();
    expect(await screen.findByText('Arrivée enregistrée à 08:02.')).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/clock/scan')).toHaveLength(1);
    expect(sent('/clock/scan')).toEqual({ token: '2026-11-20.signature' });
  });

  it('draws the QR code of the day at the entrance, with its link for a phone that cannot read it', async () => {
    const url = 'https://opti.example/clock/scan?t=29400000.signature';
    await router.navigate('/clock/qr');
    open({
      '/clock/qr': () =>
        jsonReply(200, {
          validOn: '2026-11-20',
          token: '29400000.signature',
          url,
          refreshInSeconds: 60,
        }),
    });
    const code = await screen.findByRole('img', { name: 'QR code de pointage du jour' });
    expect(code.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h\d+v1h-\d+z/);
    expect(screen.getByText(url)).toBeInTheDocument();
  });

  it('grants a mandate to another person and revokes it with a reason', async () => {
    await router.navigate('/mandates');
    open();
    expect(await screen.findByText('Comptable Demo')).toBeInTheDocument();
    expect(screen.getByText('En vigueur')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accorder un mandat' }));
    const dialog = await screen.findByRole('dialog', { name: 'Accorder un mandat' });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Personne' }));
    // Nobody mandates oneself: the account signed in is not offered.
    expect(within(dialog).queryByRole('option', { name: /Awa Demo/ })).toBeNull();
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: /Comptable Demo/ }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Consultation et paramétrage' }));
    expect(within(dialog).getByText(/régler les règles et horaires RH/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accorder le mandat' }));
    await waitFor(() =>
      expect(sent('/mandates')).toMatchObject({
        userId: 'u-2',
        moduleCode: 'STAFF',
        level: 'MANAGE',
        endsOn: null,
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Révoquer le mandat de Comptable Demo' }),
    );
    const revoke = await screen.findByRole('dialog', { name: 'Révoquer un mandat' });
    fireEvent.click(within(revoke).getByRole('button', { name: 'Révoquer le mandat' }));
    expect(sent('/mandates/md-1/revoke')).toBeUndefined();
    fireEvent.change(within(revoke).getByLabelText('Motif de la révocation'), {
      target: { value: 'Fin de mission' },
    });
    fireEvent.click(within(revoke).getByRole('button', { name: 'Révoquer le mandat' }));
    await waitFor(() =>
      expect(sent('/mandates/md-1/revoke')).toEqual({ reason: 'Fin de mission' }),
    );
  });

  it('suggests the absences of the clocking and takes the fines off in the enforcement mode', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-20T10:00:00'), toFake: ['Date'] });
    await router.navigate('/payroll');
    open({
      '/payroll': () =>
        jsonReply(200, {
          month: '2026-11',
          currencyCode: 'GNF',
          workingDays: 21,
          hrMode: 'ENFORCEMENT',
          lines: [
            {
              staffMemberId: 'm-1',
              staffNumber: 'PRS-0001',
              fullName: 'Premier Agent',
              jobTitle: 'Gardien',
              payrollGroup: 'MANAGEMENT',
              baseSalary: '2100000.00',
              advanceAmount: '0.00',
              clock: {
                absenceDays: 2,
                absenceCount: 2,
                lateCount: 1,
                missedExitCount: 0,
                fineAmount: '10000.00',
              },
              payment: null,
            },
          ],
          totals: { staffCount: 1, paidCount: 0, salaryAmount: '2100000.00', paidAmount: '0.00' },
        }),
      '/payroll/2026-11/pay': () => jsonReply(201, {}),
    });
    expect(await screen.findByText('2 abs. · 1 ret. · 0 sorties')).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/payroll').at(-1)?.query).toMatchObject({
      yearId: 'y-1',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Payer Premier Agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Payer 2026-11' });
    expect(within(dialog).getByLabelText("Jours d'absence")).toHaveValue('2');
    // 2 100 000 - 200 000 of absence - 10 000 of fines.
    expect(within(dialog).getByText(/^1\s890\s000\sGNF$/)).toBeInTheDocument();
  });

  it('computes the net with the fines, and returns only to a path of the application', () => {
    expect(previewNet('2100000.00', 21, 2, '0.00', '10000.00').netAmount).toBe('1890000.00');
    expect(returnPath({ from: '/clock/scan?t=abc' })).toBe('/clock/scan?t=abc');
    expect(returnPath({ from: '//evil.example' })).toBe('/');
    expect(returnPath({ from: 'https://evil.example' })).toBe('/');
    expect(returnPath(null)).toBe('/');
  });
});
