import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { previewNet } from '../payroll/payroll-api';
import { useYearChoice } from '../structure/structure-api';
import { rangeDays } from './ExpenseAnalysisPage';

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
const EXPENSE = {
  expenseId: 'x-1',
  schoolYearId: 'y-1',
  expenseTypeId: 't-1',
  accountCode: '61300000',
  typeName: 'Loyer',
  amount: '40000.00',
  currencyCode: 'GNF',
  spentOn: '2026-11-03',
  description: 'Loyer de novembre',
  method: 'CASH',
  status: 'PENDING_VALIDATION',
  recordedBy: 'Awa Demo',
  validatedBy: null,
  closeReason: null,
  receiptAttachmentId: null,
  receiptName: null,
};
const LINE = {
  staffMemberId: 'm-1',
  staffNumber: 'PRS-0001',
  fullName: 'Premier Agent',
  jobTitle: 'Gardien',
  payrollGroup: 'MANAGEMENT',
  baseSalary: '2100000.00',
  advanceAmount: '300000.00',
  payment: null,
};
const MANAGER = {
  ...DIRECTOR,
  school: {
    ...DIRECTOR.school,
    enabledModules: [...DIRECTOR.school.enabledModules, 'EXPENSES', 'STAFF', 'PAYROLL'],
  },
  permissions: [
    ...DIRECTOR.permissions,
    'EXPENSE_READ',
    'EXPENSE_MANAGE',
    'EXPENSE_VALIDATE',
    'STAFF_READ',
    'STAFF_MANAGE',
    'PAYROLL_READ',
    'PAYROLL_MANAGE',
  ],
};

describe('Lot 4: expenses, staff and payroll', () => {
  let calls: ApiCall[];

  function open() {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/expenses/query': () =>
        jsonReply(200, {
          items: [EXPENSE, { ...EXPENSE, expenseId: 'x-2', description: 'Craie' }],
          total: 2,
          totalAmount: '80000.00',
          currencyCode: 'GNF',
          editEnabled: false,
        }),
      '/expenses/validate': () => jsonReply(200, { validated: 2 }),
      '/expenses/x-1/cancel': () =>
        jsonReply(200, { ...EXPENSE, status: 'CANCELLED', closeReason: 'Saisie en double' }),
      '/expense-types': () =>
        jsonReply(200, {
          items: [{ expenseTypeId: 't-1', accountCode: '61300000', name: 'Loyer', isActive: true }],
        }),
      '/sections': () =>
        jsonReply(200, {
          items: [{ sectionId: 's-p', code: 'PRIMARY', isActive: true, levels: [] }],
        }),
      '/staff/query': () =>
        jsonReply(200, {
          items: [
            {
              staffMemberId: 'm-1',
              staffNumber: 'PRS-0001',
              kind: 'EMPLOYEE',
              firstName: 'Premier',
              lastName: 'Agent',
              jobTitle: 'Gardien',
              gender: 'MALE',
              phone: '+224620000101',
              email: null,
              neighborhood: null,
              sectionId: null,
              sectionCode: null,
              payrollGroup: 'MANAGEMENT',
              hiredOn: null,
              userId: null,
              isActive: true,
            },
          ],
          total: 1,
        }),
      '/payroll': () =>
        jsonReply(200, {
          month: '2026-11',
          currencyCode: 'GNF',
          workingDays: 21,
          lines: [LINE],
          totals: {
            staffCount: 1,
            paidCount: 0,
            salaryAmount: '2100000.00',
            paidAmount: '0.00',
          },
        }),
      '/payroll/2026-11/pay': () => jsonReply(201, {}),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(MANAGER);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lists the pending expenses and validates all those shown', async () => {
    await router.navigate('/expenses');
    open();
    const table = await screen.findByRole('table', { name: 'Dépenses 2026-2027' });
    expect(await within(table).findByText('Loyer de novembre')).toBeInTheDocument();
    const listed = calls.find((call) => call.path === '/expenses/query');
    expect(listed?.body).toMatchObject({ yearId: 'y-1', status: 'PENDING_VALIDATION' });
    fireEvent.click(await screen.findByRole('button', { name: 'Valider les 2 affichées' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/expenses/validate')?.body).toEqual({
        ids: ['x-1', 'x-2'],
      }),
    );
  });

  it('cancels a pending expense with a reason, and says why it cannot be edited', async () => {
    await router.navigate('/expenses');
    open();
    // The description in its cell and the icon of the Actions column both open the expense.
    expect(await screen.findByRole('button', { name: 'Loyer de novembre' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir la dépense Loyer de novembre' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dépense' });
    expect(within(dialog).getByText(/n'est pas activée pour votre école/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Modifier' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler la dépense' }));
    expect(
      within(dialog).getByText('Donnez le motif (3 caractères au moins).'),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.path === '/expenses/x-1/cancel')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText("Motif de l'annulation"), {
      target: { value: 'Saisie en double' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler la dépense' }));
    expect(await within(dialog).findByText('Annulée')).toBeInTheDocument();
  });

  it('shows the staff under their PRS number, the name searched in the body', async () => {
    await router.navigate('/staff');
    open();
    const table = await screen.findByRole('table', { name: "Personnel de l'école" });
    expect(await within(table).findByText('PRS-0001')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Agent Premier' })).toBeInTheDocument();
    const listed = calls.find((call) => call.path === '/staff/query');
    expect(listed?.method).toBe('POST');
    expect(listed?.query).toEqual({});
  });

  it('says a new sheet comes with its account, and which role it receives', async () => {
    await router.navigate('/staff');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Nouveau membre' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouveau membre' });
    // No account to pick any more: one is created with the sheet, with the role of its kind.
    expect(within(dialog).queryByRole('combobox', { name: /Compte/ })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      'Un compte de connexion est créé avec la fiche, avec le rôle Personnel non enseignant.',
    );
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Enseignant' }));
    expect(dialog).toHaveTextContent('avec le rôle Enseignant.');
  });

  it('previews the net of a pay and sends the days typed', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-20T10:00:00'), toFake: ['Date'] });
    await router.navigate('/payroll');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Payer Premier Agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Payer 2026-11' });
    fireEvent.change(within(dialog).getByLabelText("Jours d'absence"), { target: { value: '2' } });
    // 2 100 000 / 21 x 2 = 200 000 of absence, 300 000 of advance.
    expect(within(dialog).getByText(/^200\s000\sGNF$/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^1\s600\s000\sGNF$/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Payer et sortir de la caisse' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/payroll/2026-11/pay')?.body).toEqual({
        yearId: 'y-1',
        staffMemberId: 'm-1',
        absenceDays: 2,
        workingDays: 21,
        method: 'CASH',
      }),
    );
  });

  it('computes the net and the ranges like the server', () => {
    expect(previewNet('2100000.00', 21, 2, '300000.00')).toEqual({
      absenceDeduction: '200000.00',
      netAmount: '1600000.00',
    });
    expect(previewNet('100000.00', 22, 0.5, '0.00').absenceDeduction).toBe('2272.73');
    const now = new Date(2026, 10, 20);
    expect(rangeDays('WEEK', now)).toEqual({ from: '2026-11-14', to: '2026-11-20' });
    expect(rangeDays('LAST_MONTH', now)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(rangeDays('QUARTER', now)).toEqual({ from: '2026-10-01', to: '2026-11-20' });
  });
});
