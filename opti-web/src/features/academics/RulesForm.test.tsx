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
const period = (rank: number, name: string, weight: string, startsOn: string, endsOn: string) => ({
  gradingPeriodId: `p-${rank}`,
  rank,
  name,
  weight,
  startsOn,
  endsOn,
  status: 'OPEN',
});
const GRADING = {
  sections: [
    {
      sectionId: 's-1',
      sectionCode: 'PRIMARY',
      rules: {
        scaleKind: 'NUMERIC',
        scaleMax: '20.00',
        homeworkWeight: '40.00',
        examWeight: '60.00',
        passThreshold: '10.00',
        conditionalThreshold: '9.00',
      },
      periods: [
        period(1, 'Semestre 1', '1.00', '2026-10-01', '2027-02-14'),
        period(2, 'Semestre 2', '2.00', '2027-02-15', '2027-07-15'),
      ],
      isLocked: false,
    },
  ],
};
// As a real director, or a holder of the settings mandate: managing implies overseeing.
const HEAD = {
  ...DIRECTOR,
  permissions: [...DIRECTOR.permissions, 'ACADEMICS_READ', 'ACADEMICS_OVERSEE', 'ACADEMICS_MANAGE'],
};

describe('Rules of a section (US-49)', () => {
  let calls: ApiCall[];

  beforeEach(async () => {
    useYearChoice.setState({ yearId: null });
    signedInAs(HEAD);
    await router.navigate('/academics/settings');
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/grading/settings': (call) =>
        call.method === 'PUT' ? jsonReply(204, {}) : jsonReply(200, GRADING),
      '/subjects': () => jsonReply(200, { items: [] }),
      '/academics/classes': () => jsonReply(200, { items: [] }),
      '/teachers': () => jsonReply(200, { items: [] }),
      '/attendance/settings': () =>
        jsonReply(200, { absenceAlertEnabled: false, absenceAlertChannel: 'SMS' }),
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier les règles : Primaire' }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const dialog = () => screen.getByRole('dialog', { name: 'Règles : Primaire' });
  const field = (label: string) => within(dialog()).getByLabelText(label);

  it('fits the rules in a few short lines, a period per row', () => {
    const sheet = dialog();
    expect(within(sheet).getByRole('radio', { name: 'Notes chiffrées' })).toBeChecked();
    expect(field('Notes sur')).toHaveValue('20');
    expect(field('Devoirs')).toHaveValue('40');
    expect(within(sheet).getByText('compositions : 60 %')).toBeInTheDocument();
    expect(field('Admis à')).toHaveValue('10');
    expect(field('Sous réserve à')).toHaveValue('9');
    expect(within(sheet).getAllByText('/ 20')).toHaveLength(2);
    const rows = within(sheet).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(field('Nom de la période 2')).toHaveValue('Semestre 2');
    expect(field('Début de la période 1')).toHaveValue('2026-10-01');
    expect(field('Fin de la période 1')).toHaveAttribute('max', '2027-07-15');

    // The scale moves the unit of the thresholds; without figures they leave the form.
    fireEvent.change(field('Notes sur'), { target: { value: '10' } });
    expect(within(sheet).getAllByText('/ 10')).toHaveLength(2);
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Appréciations' }));
    expect(within(sheet).queryByLabelText('Admis à')).not.toBeInTheDocument();
    expect(within(sheet).queryByLabelText('Notes sur')).not.toBeInTheDocument();
  });

  it('says under a wrong field or row what is wrong, and sends nothing before it is right', async () => {
    const sheet = dialog();
    fireEvent.change(field('Admis à'), { target: { value: '25' } });
    fireEvent.change(field('Devoirs'), { target: { value: '120' } });
    fireEvent.change(field('Nom de la période 2'), { target: { value: ' ' } });
    fireEvent.change(field('Fin de la période 2'), { target: { value: '2027-02-01' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enregistrer' }));

    expect(field('Admis à')).toHaveAccessibleDescription("Un nombre supérieur à zéro, jusqu'à 20.");
    expect(field('Devoirs')).toHaveAccessibleDescription('Un pourcentage entre 0 et 100.');
    expect(field('Nom de la période 2')).toHaveAccessibleDescription(
      'Ce champ est obligatoire. La fin doit suivre le début.',
    );
    expect(field('Fin de la période 2')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Nom de la période 1')).not.toHaveAttribute('aria-invalid');
    expect(within(sheet).getByText('Corrigez les champs signalés ci-dessus.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);

    // A conditional pass above the pass itself is refused under its own field.
    fireEvent.change(field('Admis à'), { target: { value: '10' } });
    fireEvent.change(field('Devoirs'), { target: { value: '40' } });
    fireEvent.change(field('Sous réserve à'), { target: { value: '12' } });
    expect(field('Sous réserve à')).toHaveAccessibleDescription("Au plus la moyenne d'admission.");

    // The second period is removed, the threshold put right: the rules leave.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Retirer la période 2' }));
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(field('Sous réserve à'), { target: { value: '9,5' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({
        yearId: 'y-2',
        sectionId: 's-1',
        scaleKind: 'NUMERIC',
        scaleMax: '20',
        homeworkWeight: '40',
        examWeight: '60',
        passThreshold: '10',
        conditionalThreshold: '9.5',
        periods: [
          {
            rank: 1,
            name: 'Semestre 1',
            weight: '1',
            startsOn: '2026-10-01',
            endsOn: '2027-02-14',
          },
        ],
      }),
    );
  });
});
