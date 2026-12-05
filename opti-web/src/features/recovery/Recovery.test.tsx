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
    classCount: 2,
  },
];
const aggregate = (studentCount: number, more = {}) => ({
  studentCount,
  newCount: studentCount,
  returningCount: 0,
  scholarshipCount: 0,
  protectedCount: 0,
  settledCount: 0,
  partialCount: studentCount ? 1 : 0,
  unpaidCount: studentCount ? studentCount - 1 : 0,
  noFeesCount: 0,
  grossAmount: '1200000.00',
  scholarshipAmount: '200000.00',
  discountAmount: '0.00',
  protectionAmount: '0.00',
  prorataAmount: '0.00',
  penaltyAmount: '0.00',
  expectedAmount: '1000000.00',
  paidAmount: '250000.00',
  remainingAmount: '750000.00',
  rate: 25,
  ...more,
});
const OVERVIEW = {
  currencyCode: 'GNF',
  total: aggregate(3),
  sections: [{ sectionId: 's-1', sectionCode: 'PRIMARY', ...aggregate(3) }],
  classes: [
    {
      classId: 'c-1',
      className: 'CP A',
      sectionId: 's-1',
      sectionCode: 'PRIMARY',
      ...aggregate(3),
    },
    {
      classId: 'c-2',
      className: 'CP B',
      sectionId: 's-1',
      sectionCode: 'PRIMARY',
      ...aggregate(0, {
        expectedAmount: '0.00',
        paidAmount: '0.00',
        remainingAmount: '0.00',
        rate: 0,
      }),
    },
  ],
  feeTypes: [
    {
      feeTypeId: 'f-1',
      name: 'Tranche 1',
      expectedAmount: '1000000.00',
      paidAmount: '250000.00',
      remainingAmount: '750000.00',
      rate: 25,
    },
  ],
};
const STUDENT = {
  enrollmentId: 'e-1',
  studentId: 'st-1',
  studentName: 'Awa Testeur',
  registrationNumber: '260001C',
  classId: 'c-1',
  className: 'CP A',
  guardianPhone: '+224620000001',
  expectedAmount: '500000.00',
  paidAmount: '0.00',
  remainingAmount: '500000.00',
  nextDueOn: '2026-11-15',
  situation: 'UNPAID',
};
const plan = (dryRun: boolean) => ({
  dryRun,
  studentCount: 3,
  queued: 2,
  excludedCount: 1,
  cost: 400,
  balance: 5000,
  currencyCode: 'GNF',
});
const REMINDER = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'RECOVERY_REMIND'] };

describe('Recovery, reminders and finance dashboard', () => {
  let calls: ApiCall[];
  const posted = (path: string): ApiCall[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path);

  function open(routes: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/sections': () =>
        jsonReply(200, {
          items: [{ sectionId: 's-1', code: 'PRIMARY', isActive: true, levels: [] }],
        }),
      '/recovery/overview': () => jsonReply(200, OVERVIEW),
      '/dashboard/finance': () => jsonReply(200, OVERVIEW),
      '/dashboard/school': () =>
        jsonReply(200, {
          accounts: { active: 2, invited: 0 },
          staffCount: null,
          sectionCount: 1,
          yearCount: 1,
        }),
      '/recovery/students/query': () =>
        jsonReply(200, { items: [STUDENT], total: 1, currencyCode: 'GNF' }),
      '/recovery/reminders': (call) =>
        jsonReply(200, plan((call.body as { dryRun: boolean }).dryRun)),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
      ...routes,
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(REMINDER);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the money by class and by fee type, and the students of a situation', async () => {
    await router.navigate('/recovery');
    open();
    const classes = await screen.findByRole('table', { name: 'Par classe' });
    expect(within(classes).getByRole('rowheader', { name: 'CP A' })).toBeInTheDocument();
    expect(within(classes).getAllByText(/750\s000\sGNF/)).not.toHaveLength(0);
    expect(screen.getByRole('table', { name: 'Par type de frais' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Awa Testeur' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Impayé' }));
    await waitFor(() =>
      expect(posted('/recovery/students/query').at(-1)?.body).toMatchObject({
        yearId: 'y-2',
        situation: 'UNPAID',
      }),
    );
  });

  it('brings the list of a class into view from its "see the students" action', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await router.navigate('/recovery');
    open();
    const classes = await screen.findByRole('table', { name: 'Par classe' });
    expect(within(classes).getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    const show = within(classes).getByRole('button', { name: 'Voir les élèves de CP A' });
    // An icon button: its name is its tooltip, no text is written in the cell.
    expect(show).toHaveTextContent('');
    expect(show).toHaveAttribute('title', 'Voir les élèves de CP A');
    fireEvent.click(show);

    await waitFor(() =>
      expect(posted('/recovery/students/query').at(-1)?.body).toMatchObject({ classId: 'c-1' }),
    );
    // The list stands far below the button: it is scrolled to and takes the focus.
    expect(scrolled).toHaveBeenCalledTimes(1);
    const list = screen.getByRole('link', { name: 'Awa Testeur' }).closest('table');
    expect(list?.closest('[tabindex="-1"]')).toHaveFocus();
  });

  it('estimates a reminder to a class before sending it', async () => {
    await router.navigate('/recovery');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Relancer les tuteurs de CP A' }));
    // A class where nobody owes offers no reminder.
    expect(screen.queryByRole('button', { name: 'Relancer les tuteurs de CP B' })).toBeNull();
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Messages à envoyer')).toBeInTheDocument();
    expect(posted('/recovery/reminders')[0]?.body).toEqual({
      yearId: 'y-2',
      channel: 'SMS',
      classId: 'c-1',
      dryRun: true,
    });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'WhatsApp' }));
    await waitFor(() => expect(posted('/recovery/reminders')).toHaveLength(2));
    const send = within(dialog).getByRole('button', { name: 'Envoyer les relances' });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    expect(
      await within(dialog).findByText("2 relances mises en file d'envoi."),
    ).toBeInTheDocument();
    expect(posted('/recovery/reminders').at(-1)?.body).toEqual({
      yearId: 'y-2',
      channel: 'WHATSAPP',
      classId: 'c-1',
      dryRun: false,
    });
  });

  it('blocks the sending when the credit does not cover it', async () => {
    await router.navigate('/recovery');
    open({
      '/recovery/reminders': () => jsonReply(200, { ...plan(true), cost: 6000 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Relancer tous les impayés' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/crédit/);
    expect(within(dialog).getByRole('button', { name: 'Envoyer les relances' })).toBeDisabled();
  });

  it('reminds the students ticked, and offers nothing without the permission', async () => {
    await router.navigate('/recovery');
    open();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sélectionner Awa Testeur' }));
    fireEvent.click(screen.getByRole('button', { name: 'Relancer 1 élève' }));
    await waitFor(() =>
      expect(posted('/recovery/reminders')[0]?.body).toMatchObject({
        enrollmentIds: ['e-1'],
        dryRun: true,
      }),
    );
  });

  it('hides every reminder from an account that only reads the recovery', async () => {
    signedInAs(DIRECTOR);
    await router.navigate('/recovery');
    open();
    await screen.findByRole('link', { name: 'Awa Testeur' });
    expect(screen.queryByRole('button', { name: /Relancer/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Sélectionner/ })).toBeNull();
  });

  it('opens the home on the finance dashboard for those allowed', async () => {
    signedInAs({ ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'DASHBOARD_READ'] });
    await router.navigate('/');
    open();
    expect(await screen.findByRole('heading', { name: 'Effectif comptable' })).toBeInTheDocument();
    const cascade = screen.getByRole('table', { name: "Du brut à l'encaissé" });
    expect(within(cascade).getByRole('rowheader', { name: 'Bourses' })).toBeInTheDocument();
    // A waiver of zero is left out of the cascade.
    expect(within(cascade).queryByRole('rowheader', { name: 'Réductions' })).toBeNull();
    const classes = screen.getByRole('table', { name: 'Par classe' });
    expect(within(classes).queryByRole('rowheader', { name: 'CP B' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Masquer les classes sans élève' }));
    expect(within(classes).getByRole('rowheader', { name: 'CP B' })).toBeInTheDocument();
  });

  it('keeps the dashboard away from an account without the permission', async () => {
    signedInAs(DIRECTOR);
    await router.navigate('/');
    open();
    await screen.findByText(/Votre menu, à gauche/);
    expect(screen.queryByRole('heading', { name: 'Effectif comptable' })).toBeNull();
    expect(calls.some((call) => call.path === '/dashboard/finance')).toBe(false);
  });
});
