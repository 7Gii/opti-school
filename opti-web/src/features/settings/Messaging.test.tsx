import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { DIRECTOR, jsonReply, mockApi, PROFILE, signedInAs } from '../../test/session';

const CREDIT = {
  balance: 48800,
  currencyCode: 'GNF',
  monthSpent: 1200,
  alertThreshold: null,
  rates: { SMS: 250, WHATSAPP: null },
  purchases: [{ amount: 50000, reference: 'PAY-0001', createdAt: '2026-11-20T10:00:00.000Z' }],
};
const TEMPLATE = {
  code: 'ABSENCE_ALERT',
  variables: ['student_first_name', 'absence_date', 'school_name'],
  defaultBody: '{{school_name}} : {{student_first_name}} absent le {{absence_date}}.',
  body: '{{school_name}} : {{student_first_name}} absent le {{absence_date}}.',
  isCustom: false,
};

describe('Messaging settings', () => {
  beforeEach(async () => {
    signedInAs({
      ...DIRECTOR,
      school: {
        ...DIRECTOR.school,
        enabledModules: [...DIRECTOR.school.enabledModules, 'MESSAGING'],
      },
    });
    await router.navigate('/settings/messaging');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the balance, the month, the prices and saves the alert threshold', async () => {
    const calls = mockApi({
      '/school': () => jsonReply(200, PROFILE),
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/messaging/templates': () => jsonReply(200, { items: [] }),
      '/school/messaging/credit': () => jsonReply(200, CREDIT),
      '/school/messaging/credit/alert': (call) =>
        jsonReply(200, {
          ...CREDIT,
          alertThreshold: (call.body as { threshold: number }).threshold,
        }),
    });
    render(<App />);

    const card = (await screen.findByRole('heading', { name: 'Crédit de messages' })).closest(
      'section',
    );
    if (!card) throw new Error('No messaging card');
    expect(await within(card).findByText(/48\s?800\s?GNF/)).toBeInTheDocument();
    expect(within(card).getByText('Pas encore de tarif')).toBeInTheDocument();
    expect(within(card).getByText(/PAY-0001/)).toBeInTheDocument();

    fireEvent.change(within(card).getByLabelText("Seuil d'alerte (GNF)"), {
      target: { value: '5000' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Enregistrer le seuil' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ threshold: 5000 }),
    );
  });

  it('warns about a variable the template does not allow before any save', async () => {
    const calls = mockApi({
      '/school': () => jsonReply(200, PROFILE),
      '/files/usage': () => jsonReply(200, { usedBytes: 0, fileCount: 0 }),
      '/school/messaging/credit': () => jsonReply(200, CREDIT),
      '/messaging/templates': () => jsonReply(200, { items: [TEMPLATE] }),
      '/messaging/templates/ABSENCE_ALERT': (call) =>
        jsonReply(200, {
          items: [{ ...TEMPLATE, body: (call.body as { body: string }).body, isCustom: true }],
        }),
    });
    render(<App />);

    const field = await screen.findByLabelText("Alerte d'absence");
    const item = field.closest('li');
    if (!item) throw new Error('No template item');
    const save = within(item).getByRole('button', { name: 'Enregistrer' });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Il reste {{amount_due}}' } });
    expect(screen.getByText('Variable non permise ici : amount_due')).toBeInTheDocument();
    expect(save).toBeDisabled();

    fireEvent.change(field, { target: { value: '{{student_first_name}} était absent.' } });
    fireEvent.click(save);
    expect(await screen.findByText("Texte de l'école")).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({
      body: '{{student_first_name}} était absent.',
    });
  });
});
