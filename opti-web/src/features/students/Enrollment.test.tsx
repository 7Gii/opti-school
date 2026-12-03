import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';

const MANAGER = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'STUDENT_MANAGE'] };

const CLASS_ID = '22222222-2222-4222-8222-222222222222';
const GUARDIAN_ID = '33333333-3333-4333-8333-333333333333';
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
const CLASSES = [
  {
    classId: CLASS_ID,
    schoolYearId: 'y-2',
    name: 'CP A',
    capacity: null,
    isActive: true,
    levelId: 'l-1',
    levelName: 'CP',
    sectionId: 's-p',
    sectionCode: 'PRIMARY',
  },
];
const saved = (body: Record<string, unknown>) => ({
  studentId: 'st-1',
  registrationNumber: (body.registrationNumber as string | undefined) ?? '260001C',
  firstName: body.firstName,
  lastName: body.lastName,
  hasPhoto: false,
  guardians: [],
  enrollments: [{ className: 'CP A', schoolYearLabel: '2026-2027' }],
});

describe('Enrollment of a student', () => {
  let calls: ApiCall[];
  let guardian: Record<string, unknown> | null;

  function open(me = MANAGER): void {
    signedInAs(me);
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/classes': () => jsonReply(200, { items: CLASSES, total: 1 }),
      '/guardians/lookup': () => jsonReply(200, { guardian }),
      '/students': (call) => jsonReply(201, saved(call.body as Record<string, unknown>)),
    });
    render(<App />);
  }

  const type = (label: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  };

  async function fill(): Promise<void> {
    await screen.findByLabelText('Prénom');
    type('Prénom', 'Awa');
    type('Nom', 'Testeur');
    fireEvent.click(screen.getByRole('radio', { name: 'Fille' }));
    type('Date de naissance', '2015-03-12');
    type('Lieu de naissance', 'Ville Test');
    type('Prénom du père', 'Pere');
    type('Prénom et nom de la mère', 'Mere Testeur');
    type('Numéro du tuteur', '620 00 00 01');
    fireEvent.blur(screen.getByLabelText('Numéro du tuteur'));
    fireEvent.click(await screen.findByRole('combobox', { name: 'Classe' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: /CP A/ }));
  }

  const posted = (): ApiCall | undefined =>
    calls.find((call) => call.method === 'POST' && call.path === '/students');

  beforeEach(async () => {
    localStorage.clear();
    guardian = null;
    await router.navigate('/students/new');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('says what is missing, then enrolls the student with a new guardian', async () => {
    open();
    await screen.findByLabelText('Prénom');
    expect(screen.queryByLabelText('Matricule')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Inscrire l'élève" }));
    expect((await screen.findAllByText('Ce champ est obligatoire.')).length).toBeGreaterThan(5);
    expect(posted()).toBeUndefined();

    await fill();
    type('Prénom et nom du tuteur', 'Tuteur Testeur');
    fireEvent.click(screen.getByRole('radio', { name: 'Mère' }));
    fireEvent.click(screen.getByRole('button', { name: "Inscrire l'élève" }));

    expect(await screen.findByText('Élève inscrit')).toBeInTheDocument();
    expect(screen.getByText('260001C')).toBeInTheDocument();
    expect(posted()?.body).toEqual({
      firstName: 'Awa',
      lastName: 'Testeur',
      gender: 'FEMALE',
      bornOn: '2015-03-12',
      birthPlace: 'Ville Test',
      fatherFirstName: 'Pere',
      motherFullName: 'Mere Testeur',
      neighborhood: null,
      healthNotes: null,
      guardian: {
        fullName: 'Tuteur Testeur',
        phone: '620 00 00 01',
        occupation: null,
        relationship: 'MOTHER',
      },
      classId: CLASS_ID,
      isBoarding: false,
    });

    // The form comes back empty for the next student.
    fireEvent.click(screen.getByRole('button', { name: 'Inscrire un autre élève' }));
    expect(await screen.findByLabelText('Prénom')).toHaveValue('');
  });

  it('attaches a guardian already known under the phone number', async () => {
    guardian = {
      guardianId: GUARDIAN_ID,
      fullName: 'Tuteur Connu',
      phone: '+224620000001',
      occupation: 'Commerce',
      neighborhood: null,
    };
    open();
    await fill();
    expect(await screen.findByText(/sans doublon/)).toBeInTheDocument();
    expect(screen.getByLabelText('Prénom et nom du tuteur')).toHaveValue('Tuteur Connu');
    expect(screen.getByLabelText('Prénom et nom du tuteur')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: "Inscrire l'élève" }));

    await waitFor(() =>
      expect((posted()?.body as Record<string, unknown>).guardian).toEqual({
        guardianId: GUARDIAN_ID,
        relationship: 'GUARDIAN',
      }),
    );
  });

  it('asks for the registration number when the school types its numbers', async () => {
    open({ ...MANAGER, school: { ...MANAGER.school, registrationNumberMode: 'FREE' } });
    await fill();
    type('Prénom et nom du tuteur', 'Tuteur Testeur');
    fireEvent.click(screen.getByRole('button', { name: "Inscrire l'élève" }));
    await waitFor(() => expect(screen.getByLabelText('Matricule')).toHaveAttribute('aria-invalid'));
    expect(posted()).toBeUndefined();

    type('Matricule', 'ab-77');
    fireEvent.click(screen.getByRole('button', { name: "Inscrire l'élève" }));
    expect(await screen.findByText('Élève inscrit')).toBeInTheDocument();
    expect((posted()?.body as Record<string, unknown>).registrationNumber).toBe('ab-77');
  });

  it('keeps the enrollment to the accounts that manage the students', async () => {
    open({ ...DIRECTOR, permissions: ['STUDENT_READ'] });
    expect(
      await screen.findByText("Vous n'avez pas le droit d'inscrire un élève."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Inscrire l'élève" })).not.toBeInTheDocument();
  });
});
