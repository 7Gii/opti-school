import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { editableAmount, parseAmount, sumAmounts } from '../../lib/money';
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
const fee = (feeTypeId: string, name: string, category: string, more = {}) => ({
  feeTypeId,
  schoolYearId: 'y-2',
  name,
  category,
  sortOrder: 1,
  dueOn: null,
  reminderDays: null,
  penaltyRate: null,
  isActive: true,
  ...more,
});
const GRID = {
  currencyCode: 'GNF',
  feeTypes: [
    fee('f-1', 'Inscription', 'REGISTRATION'),
    fee('f-2', 'Tranche 1', 'TUITION', {
      dueOn: '2026-11-15',
      reminderDays: 7,
      penaltyRate: '10.00',
    }),
  ],
  classes: [
    {
      classId: 'c-1',
      name: '7e A',
      levelName: '7e',
      sectionId: 's-m',
      sectionCode: 'MIDDLE_SCHOOL',
      amounts: { 'f-1': '250000.00', 'f-2': '1500000.00' },
    },
    {
      classId: 'c-2',
      name: '7e B',
      levelName: '7e',
      sectionId: 's-m',
      sectionCode: 'MIDDLE_SCHOOL',
      amounts: { 'f-1': '250000.00' },
    },
  ],
};
const MANAGER = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'FEE_MANAGE'] };

describe('amounts typed by a person', () => {
  it('reads spaces and a comma, and refuses anything that is not an amount', () => {
    expect(parseAmount('1 500 000')).toBe('1500000');
    expect(parseAmount('1500,5')).toBe('1500.5');
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('12.345')).toBeNull();
    expect(editableAmount('250000.00')).toBe('250000');
    expect(editableAmount('12.50')).toBe('12.5');
  });

  it('adds amounts cent by cent, never through a float', () => {
    expect(sumAmounts([])).toBe('0.00');
    expect(sumAmounts(['0.1', '0.2'])).toBe('0.30');
    expect(sumAmounts(['250000', '1500000.5', '999999999999.99'])).toBe('1000001750000.49');
  });
});

describe('Fees of the school year', () => {
  let calls: ApiCall[];
  const sent = (method: string): ApiCall[] => calls.filter((call) => call.method === method);

  function open(grid: unknown = GRID, routes: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/class-fees': () => jsonReply(200, grid),
      '/fee-types': () => jsonReply(201, fee('f-9', 'Nouveau', 'TUITION')),
      ...routes,
    });
    render(<App />);
  }

  beforeEach(async () => {
    useYearChoice.setState({ yearId: null });
    signedInAs(MANAGER);
    await router.navigate('/fees');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the grid with its amounts, a hyphen where a fee is not owed, and the schedule', async () => {
    open();
    const table = await screen.findByRole('table');
    const row = within(table).getByRole('row', { name: /7e A/ });
    expect(within(row).getByText(/1\s500\s000\sGNF/)).toBeInTheDocument();
    const other = within(table).getByRole('row', { name: /7e B/ });
    expect(within(other).getByLabelText('Non dû')).toBeInTheDocument();
    expect(screen.getByText(/rappel 7 jours avant · pénalité de 10 %/)).toBeInTheDocument();
    expect(screen.getByText('Sans échéance')).toBeInTheDocument();
  });

  it('hides every change from an account that only reads the fees', async () => {
    signedInAs(DIRECTOR);
    open();
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /Modifier/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter un type de frais' })).toBeNull();
  });

  it('offers the usual fees when the year has none and creates the five of them', async () => {
    open({ ...GRID, feeTypes: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Créer les frais habituels' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(5));
    expect(sent('POST').map((call) => (call.body as { name: string }).name)).toEqual([
      'Inscription',
      'Réinscription',
      'Tranche 1',
      'Tranche 2',
      'Tranche 3',
    ]);
    expect(sent('POST')[1]?.body).toMatchObject({
      schoolYearId: 'y-2',
      category: 'RE_REGISTRATION',
    });
  });

  it('saves the amounts of a class as decimal strings, an empty field as not owed', async () => {
    open(GRID, { '/classes/c-1/fees': () => jsonReply(200, { amounts: {} }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier les frais de 7e A' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Inscription')).toHaveValue('250000');
    fireEvent.change(within(dialog).getByLabelText('Inscription'), {
      target: { value: '300 000' },
    });
    fireEvent.change(within(dialog).getByLabelText('Tranche 1'), { target: { value: 'abc' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Montant invalide');
    expect(sent('PUT')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Tranche 1'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(sent('PUT')).toHaveLength(1));
    expect(sent('PUT')[0]?.body).toEqual({
      items: [
        { feeTypeId: 'f-1', amount: '300000' },
        { feeTypeId: 'f-2', amount: null },
      ],
    });
  });

  it('tells who owes each fee and when, and totals what a student owes as it is typed', async () => {
    open(GRID);
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier les frais de 7e A' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Inscription')).toHaveAccessibleDescription(
      'Nouveaux élèves seulement',
    );
    expect(within(dialog).getByLabelText('Tranche 1')).toHaveAccessibleDescription(
      'Tous les élèves · échéance le 15 nov. 2026',
    );
    const total = (label: string): string | null | undefined =>
      within(dialog).getByText(label).nextElementSibling?.textContent;
    expect(total('Total pour un nouvel élève')).toBe('1\u202f750\u202f000\u00a0GNF');
    expect(total('Total pour un élève réinscrit')).toBe('1\u202f500\u202f000\u00a0GNF');

    // An emptied field reads "Non dû" and leaves the totals; a wrong one is not counted.
    fireEvent.change(within(dialog).getByLabelText('Inscription'), { target: { value: '' } });
    expect(within(dialog).getByLabelText('Inscription')).toHaveAttribute('placeholder', 'Non dû');
    fireEvent.change(within(dialog).getByLabelText('Tranche 1'), {
      target: { value: '1 000 000' },
    });
    expect(total('Total pour un nouvel élève')).toBe('1\u202f000\u202f000\u00a0GNF');
  });

  it('copies the grid of a class onto the ticked classes', async () => {
    open(GRID, { '/classes/c-1/fees/copy': () => jsonReply(200, { copied: 1 }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Copier les frais de 7e A' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /Copier vers 0/ })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '7e B' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copier vers 1 classe' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]?.body).toEqual({ targetClassIds: ['c-2'] });
  });

  it('refuses a reminder without a due date before any call', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un type de frais' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Tranche 2' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Scolarité' }));
    fireEvent.change(within(dialog).getByLabelText('Rappel (jours avant)'), {
      target: { value: '5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer le type de frais' }));
    expect(await within(dialog).findByText("Fixez d'abord une date d'échéance.")).toBeVisible();
    expect(sent('POST')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText("Date d'échéance"), {
      target: { value: '2027-01-15' },
    });
    fireEvent.change(within(dialog).getByLabelText('Pénalité de retard (%)'), {
      target: { value: '7,5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer le type de frais' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]?.body).toEqual({
      schoolYearId: 'y-2',
      name: 'Tranche 2',
      category: 'TUITION',
      dueOn: '2027-01-15',
      reminderDays: 5,
      penaltyRate: '7.5',
    });
  });
});
