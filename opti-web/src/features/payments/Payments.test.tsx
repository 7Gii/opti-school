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
const line = (feeTypeId: string, name: string, remainingAmount: string) => ({
  feeTypeId,
  name,
  category: 'TUITION',
  dueOn: null,
  grossAmount: '500000.00',
  waivedAmount: '0.00',
  penaltyAmount: '0.00',
  expectedAmount: '500000.00',
  paidAmount: '0.00',
  pendingAmount: '0.00',
  remainingAmount,
  situation: 'UNPAID',
});
const DUES = {
  enrollmentId: 'e-1',
  currencyCode: 'GNF',
  lines: [line('f-1', 'Tranche 1', '500000.00'), line('f-2', 'Tranche 2', '300000.00')],
  totals: {
    grossAmount: '1000000.00',
    waivedAmount: '0.00',
    penaltyAmount: '0.00',
    expectedAmount: '1000000.00',
    paidAmount: '0.00',
    pendingAmount: '0.00',
    remainingAmount: '800000.00',
  },
};
const receipt = (status: string, more = {}) => ({
  paymentId: 'p-1',
  receiptNumber: 'R26-000001',
  status,
  amount: '800000.00',
  currencyCode: 'GNF',
  method: 'CASH',
  mobileOperator: null,
  transactionReference: null,
  paidOn: '2026-11-20',
  isBackdated: false,
  recordedAt: '2026-11-20T10:00:00.000Z',
  recordedBy: 'Awa Demo',
  validatedBy: null,
  closeReason: null,
  schoolName: 'École de démonstration',
  schoolYearLabel: '2026-2027',
  enrollmentId: 'e-1',
  studentId: 'st-1',
  studentName: 'Awa Testeur',
  registrationNumber: '260001C',
  className: 'CP A',
  lines: [{ feeTypeId: 'f-1', name: 'Tranche 1', amount: '800000.00' }],
  remainingAmount: '0.00',
  ...more,
});
const listed = (paymentId: string, receiptNumber: string, status: string) => ({
  paymentId,
  receiptNumber,
  status,
  amount: '100000.00',
  currencyCode: 'GNF',
  method: 'MOBILE_MONEY',
  paidOn: '2026-11-20',
  isBackdated: false,
  studentId: 'st-1',
  studentName: 'Awa Testeur',
  registrationNumber: '260001C',
  className: 'CP A',
  recordedBy: 'Awa Demo',
});
const CASHIER = {
  ...DIRECTOR,
  permissions: [...DIRECTOR.permissions, 'PAYMENT_RECORD', 'PAYMENT_VALIDATE', 'PAYMENT_REVERSE'],
};
const SUMMARY = {
  currencyCode: 'GNF',
  balance: '750000.00',
  pendingInAmount: '100000.00',
  today: { inAmount: '0.00', outAmount: '0.00' },
  month: { inAmount: '800000.00', outAmount: '50000.00' },
  byCategory: [],
  byMethod: [{ method: 'CASH', amount: '800000.00' }],
  monthly: [{ month: '2026-11', inAmount: '800000.00', outAmount: '50000.00' }],
  lastMovements: [],
};
const MOVEMENT = {
  cashMovementId: 'm-1',
  direction: 'OUT',
  category: 'PAYMENT_REVERSAL',
  amount: '50000.00',
  method: 'CASH',
  occurredOn: '2026-11-21',
  isBackdated: false,
  description: 'Reversal of receipt R26-000002',
  status: 'VALIDATED',
  agent: 'Awa Demo',
};

describe('Payments, receipts and cash register', () => {
  let calls: ApiCall[];
  const posted = (path: string): ApiCall[] =>
    calls.filter((call) => call.method === 'POST' && call.path === path);

  function open(routes: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/students/query': () =>
        jsonReply(200, {
          items: [STUDENT],
          total: 1,
          counts: { total: 1, active: 1, inactive: 0, boarding: 0 },
        }),
      '/enrollments/e-1/dues': () => jsonReply(200, DUES),
      '/payments': () => jsonReply(201, receipt('PENDING_VALIDATION')),
      '/payments/query': () =>
        jsonReply(200, {
          items: [
            listed('p-1', 'R26-000001', 'PENDING_VALIDATION'),
            listed('p-2', 'R26-000002', 'PENDING_VALIDATION'),
          ],
          total: 2,
          totalAmount: '200000.00',
          currencyCode: 'GNF',
        }),
      '/payments/validate': () => jsonReply(200, { validated: 2 }),
      '/payments/p-1': () =>
        jsonReply(
          200,
          posted('/payments/p-1/cancel').length
            ? receipt('REVERSED', { closeReason: 'Erreur de saisie' })
            : receipt('VALIDATED'),
        ),
      '/payments/p-1/cancel': () =>
        jsonReply(200, receipt('REVERSED', { closeReason: 'Erreur de saisie' })),
      '/cash/summary': () => jsonReply(200, SUMMARY),
      '/cash/movements/query': () =>
        jsonReply(200, {
          items: [MOVEMENT],
          total: 1,
          currencyCode: 'GNF',
          totals: [
            { category: 'PAYMENT_REVERSAL', direction: 'OUT', count: 1, amount: '50000.00' },
          ],
        }),
      ...routes,
    });
    render(<App />);
  }
  async function pickStudent(): Promise<void> {
    fireEvent.change(await screen.findByLabelText('Élève'), { target: { value: 'awa' } });
    fireEvent.click(await screen.findByRole('button', { name: /Awa Testeur/ }));
    await screen.findByRole('table', { name: "Frais dus par l'élève" });
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(CASHIER);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('collects everything owed and shows the receipt to validate', async () => {
    await router.navigate('/payments');
    open();
    await pickStudent();
    fireEvent.click(screen.getByRole('button', { name: 'Encaisser' }));
    expect(await screen.findByText('Saisissez au moins un montant.')).toBeInTheDocument();
    expect(posted('/payments')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Tout régler' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encaisser' }));
    await waitFor(() => expect(posted('/payments')).toHaveLength(1));
    // Amounts travel as decimal strings, never as floats.
    expect(posted('/payments')[0]?.body).toMatchObject({
      enrollmentId: 'e-1',
      method: 'CASH',
      items: [
        { feeTypeId: 'f-1', amount: '500000' },
        { feeTypeId: 'f-2', amount: '300000' },
      ],
    });
    expect(await screen.findByText('R26-000001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger le reçu (PDF)' })).toBeInTheDocument();
  });

  it('refuses an amount above what remains before any call', async () => {
    await router.navigate('/payments');
    open();
    await pickStudent();
    fireEvent.change(screen.getByLabelText('Montant payé pour Tranche 2'), {
      target: { value: '300001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Encaisser' }));
    expect(
      await screen.findByText('Un montant est incorrect ou dépasse le reste dû.'),
    ).toBeInTheDocument();
    expect(posted('/payments')).toHaveLength(0);
  });

  it('sends an account that cannot collect to the receipts', async () => {
    signedInAs(DIRECTOR);
    await router.navigate('/payments');
    open();
    expect(await screen.findByRole('heading', { name: 'Reçus', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Paiement rapide' })).toBeNull();
    await screen.findByText('R26-000001');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('validates the ticked receipts in one batch', async () => {
    await router.navigate('/payments/receipts');
    open();
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Sélectionner le reçu R26-000001' }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner le reçu R26-000002' }));
    // The list opens on the receipts to validate.
    expect(posted('/payments/query')[0]?.body).toMatchObject({
      yearId: 'y-2',
      status: 'PENDING_VALIDATION',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Valider 2 reçus' }));
    await waitFor(() => expect(posted('/payments/validate')).toHaveLength(1));
    expect(posted('/payments/validate')[0]?.body).toEqual({ ids: ['p-1', 'p-2'] });
  });

  it('reverses a validated receipt only with a reason', async () => {
    await router.navigate('/payments/receipts');
    open();
    // The number in its cell and the icon of the Actions column both open the receipt.
    const openers = await screen.findAllByRole('button', { name: 'Ouvrir le reçu R26-000001' });
    expect(openers).toHaveLength(2);
    fireEvent.click(openers[1] ?? document.body);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Contre-passer ce reçu' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(posted('/payments/p-1/cancel')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Motif de la contre-passation'), {
      target: { value: 'Erreur de saisie' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Contre-passer ce reçu' }));
    await waitFor(() => expect(posted('/payments/p-1/cancel')).toHaveLength(1));
    expect(posted('/payments/p-1/cancel')[0]?.body).toEqual({ reason: 'Erreur de saisie' });
    expect(await within(dialog).findByText('Contre-passé')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Contre-passer ce reçu' })).toBeNull();
  });

  it('shows the cash register and asks the journal for the period typed', async () => {
    await router.navigate('/payments/cash');
    open();
    expect(await screen.findByText(/750\s000\sGNF/)).toBeInTheDocument();
    const totals = await screen.findByRole('table', { name: 'Totaux par type' });
    expect(within(totals).getByText('Contre-passation de reçu')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-11-01' } });
    await waitFor(() =>
      expect(posted('/cash/movements/query').at(-1)?.body).toMatchObject({
        yearId: 'y-2',
        from: '2026-11-01',
      }),
    );
  });
});
