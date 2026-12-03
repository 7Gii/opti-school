import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from '../structure/structure-api';

const YEARS = [
  {
    schoolYearId: 'y-3',
    label: '2027-2028',
    startsOn: '2027-10-01',
    endsOn: '2028-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 2,
  },
];
const PROPOSAL = {
  studentId: 'st-1',
  studentName: 'Testeur Cire',
  registrationNumber: '260003G',
  isEnrolled: false,
  last: {
    enrollmentId: 'e-1',
    yearLabel: '2026-2027',
    className: 'CP A',
    levelName: 'CP',
    annualAverage: 4.6,
    scaleMax: '10.00',
    decision: 'CONDITIONAL_PASS',
    attendance: {
      halfDayCount: 10,
      absenceCount: 2,
      unexcusedCount: 1,
      lateCount: 3,
      presenceRate: 80,
    },
  },
  yearCount: 1,
  repeatCount: 0,
  unpaidAmount: '500000.00',
  currencyCode: 'GNF',
  history: [
    {
      yearLabel: '2026-2027',
      className: 'CP A',
      kind: 'NEW',
      status: 'ACTIVE',
      annualAverage: 4.6,
      scaleMax: '10.00',
      presenceRate: 80,
    },
  ],
  level: 'TO_REVIEW',
  reasons: ['UNPAID'],
  nextLevel: { levelId: 'l-2', levelName: 'CE1' },
  classes: [{ classId: 'c-9', className: 'CE1 A' }],
  isConditionalPass: true,
};
const REGISTRAR = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'STUDENT_MANAGE'] };

describe('Re-enrollment and conditional passes', () => {
  let calls: ApiCall[];

  function open() {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/reenrollment/search': () =>
        jsonReply(200, {
          items: [
            {
              studentId: 'st-1',
              studentName: 'Testeur Cire',
              registrationNumber: '260003G',
              lastClassName: 'CP A',
              lastYearLabel: '2026-2027',
              isEnrolled: false,
            },
            {
              studentId: 'st-2',
              studentName: 'Testeur Awa',
              registrationNumber: '260001U',
              lastClassName: 'CP A',
              lastYearLabel: '2026-2027',
              isEnrolled: true,
            },
          ],
        }),
      '/reenrollment/st-1/proposal': () => jsonReply(200, PROPOSAL),
      '/classes': () =>
        jsonReply(200, {
          items: [
            { classId: 'c-9', name: 'CE1 A' },
            { classId: 'c-8', name: 'CP Z' },
          ],
          total: 2,
        }),
      '/enrollments': () => jsonReply(201, { enrollmentId: 'e-9' }),
      '/conditional-passes/query': () =>
        jsonReply(200, {
          items: [
            {
              enrollmentId: 'e-9',
              studentId: 'st-1',
              studentName: 'Testeur Cire',
              registrationNumber: '260003G',
              className: 'CE1 A',
              previousAverage: 4.6,
              passThreshold: '5.00',
              gap: 0.4,
              currentAverage: 6,
              currentPassThreshold: '5.00',
              isOnTrack: true,
            },
          ],
          total: 1,
          enrollmentCount: 4,
          onTrackCount: 1,
          belowCount: 0,
          girlCount: 1,
          boyCount: 0,
          classCount: 1,
          lowestAverage: 4.6,
        }),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(REGISTRAR);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the proposal of a student and takes it back in the proposed class', async () => {
    await router.navigate('/students/reenrollment');
    open();
    fireEvent.change(await screen.findByLabelText("Rechercher un élève de l'école"), {
      target: { value: 'Testeur' },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Voir la proposition pour Testeur Cire' }),
    );
    // The name searched travelled in the body, never in the address.
    const search = calls.find((call) => call.path === '/reenrollment/search');
    expect(search).toMatchObject({ method: 'POST', body: { yearId: 'y-3', search: 'Testeur' } });
    expect(search?.query).toEqual({});
    // A student already enrolled is not offered again.
    expect(
      screen.queryByRole('button', { name: 'Voir la proposition pour Testeur Awa' }),
    ).toBeNull();
    expect(await screen.findByText('À examiner')).toBeInTheDocument();
    expect(screen.getByText('Des frais des années précédentes restent dus.')).toBeInTheDocument();
    expect(screen.getByText('Niveau proposé : CE1.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Admis sous réserve' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Réinscrire' }));
    // Without the right to record payments, a single button: re-enroll.
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/enrollments')?.body).toEqual({
        studentId: 'st-1',
        classId: 'c-9',
        isConditionalPass: true,
      }),
    );
    expect(await screen.findByText('Testeur Cire est réinscrit.')).toBeInTheDocument();
  });

  it('lists the conditional passes with what they missed', async () => {
    await router.navigate('/students/conditional-passes');
    open();
    const table = await screen.findByRole('table', { name: 'Admis sous réserve' });
    const row = within(table).getByRole('link', { name: 'Testeur Cire' }).closest('tr');
    expect(within(row as HTMLElement).getByText('Au niveau')).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText('0,4')).toBeInTheDocument();
    expect(screen.getByText('1 / 0')).toBeInTheDocument();
  });
});
