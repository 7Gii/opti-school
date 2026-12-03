import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from '../structure/structure-api';
import { useAcademicChoice } from './academics-api';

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
const CLASS = {
  classId: 'c-1',
  className: 'CP A',
  schoolYearId: 'y-2',
  sectionId: 's-1',
  sectionCode: 'PRIMARY',
};
const PERIOD = {
  gradingPeriodId: 'p-1',
  rank: 1,
  name: 'Trimestre 1',
  weight: '1.00',
  startsOn: '2026-10-01',
  endsOn: '2027-01-04',
  status: 'OPEN',
};
const RULES = {
  scaleKind: 'NUMERIC',
  scaleMax: '10.00',
  homeworkWeight: '40.00',
  examWeight: '60.00',
  passThreshold: '5.00',
  conditionalThreshold: '4.50',
};
const grading = (rules: typeof RULES | null = RULES) => ({
  sections: [
    {
      sectionId: 's-1',
      sectionCode: 'PRIMARY',
      rules,
      periods: rules ? [PERIOD] : [],
      isLocked: false,
    },
  ],
});
const ASSESSMENT = {
  assessmentId: 'a-1',
  classId: 'c-1',
  subjectId: 'sub-1',
  subjectName: 'Maths',
  gradingPeriodId: 'p-1',
  periodStatus: 'OPEN',
  kind: 'HOMEWORK',
  title: 'Devoir 1',
  heldOn: '2026-11-10',
  scaleMax: '10.00',
  weight: '1.00',
  gradedCount: 1,
  studentCount: 2,
};
const line = (id: string, name: string, more = {}) => ({
  enrollmentId: id,
  studentId: `st-${id}`,
  studentName: name,
  registrationNumber: `26000${id.slice(-1)}A`,
  ...more,
});
const SAVED_AT = '2026-11-12T09:30:00.123456Z';
const SHEET = {
  assessment: ASSESSMENT,
  lines: [
    line('e-1', 'Testeur Awa', {
      status: 'GRADED',
      value: '8.00',
      appreciation: null,
      version: SAVED_AT,
    }),
    line('e-2', 'Testeur Binta', { status: null, value: null, appreciation: null, version: null }),
  ],
};
const AVERAGES = {
  classId: 'c-1',
  className: 'CP A',
  scaleKind: 'NUMERIC',
  scaleMax: '10.00',
  period: PERIOD,
  subjects: [{ subjectId: 'sub-1', name: 'Maths', coefficient: '3.00', classAverage: 6.5 }],
  students: [
    {
      ...line('e-1', 'Testeur Awa'),
      subjects: { 'sub-1': 8 },
      appreciations: {},
      average: 8,
      rank: 1,
      mention: 'VERY_GOOD',
      isOnHonorRoll: true,
    },
    {
      ...line('e-2', 'Testeur Binta'),
      subjects: { 'sub-1': 5 },
      appreciations: {},
      average: 5,
      rank: 2,
      mention: 'PASSABLE',
      isOnHonorRoll: false,
    },
  ],
  classAverage: 6.5,
  assessmentCount: 1,
  missingGradeCount: 1,
};
const card = (id: string, name: string, status: string | null) => ({
  enrollmentId: id,
  studentName: name,
  registrationNumber: '260001A',
  reportCardId: status ? `r-${id}` : null,
  attachmentId: status ? `f-${id}` : null,
  status,
  generatedAt: null,
  sentAt: null,
  hasGuardianPhone: true,
});
const SESSION = {
  attendanceSessionId: 'as-1',
  classId: 'c-1',
  heldOn: new Date().toISOString().slice(0, 10),
  halfDay: 'MORNING',
  lines: [
    line('e-1', 'Testeur Awa', {
      attendanceMarkId: null,
      status: null,
      isExcused: false,
      excuseReason: null,
    }),
    line('e-2', 'Testeur Binta', {
      attendanceMarkId: null,
      status: null,
      isExcused: false,
      excuseReason: null,
    }),
  ],
};
const HEAD = {
  ...DIRECTOR,
  permissions: [
    ...DIRECTOR.permissions,
    'ACADEMICS_READ',
    'ACADEMICS_OVERSEE',
    'ACADEMICS_MANAGE',
    'ATTENDANCE_EXCUSE',
  ],
};
const TEACHER = {
  ...DIRECTOR,
  roles: ['TEACHER'],
  permissions: ['STUDENT_READ', 'ACADEMICS_READ', 'GRADE_ENTER', 'ATTENDANCE_ENTER'],
};

describe('Academics: grades, results, report cards and attendance', () => {
  let calls: ApiCall[];
  const sent = (method: string, path: string): ApiCall[] =>
    calls.filter((call) => call.method === method && call.path === path);

  function open(routes: Record<string, (call: ApiCall) => Response> = {}) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/academics/classes': () => jsonReply(200, { items: [CLASS] }),
      '/grading/settings': () => jsonReply(200, grading()),
      '/assessments': () => jsonReply(200, { items: [ASSESSMENT] }),
      '/assessments/a-1/grades': () => jsonReply(200, SHEET),
      '/classes/c-1/averages': () => jsonReply(200, AVERAGES),
      '/report-cards': () =>
        jsonReply(200, { items: [card('e-1', 'Testeur Awa', null)], batchAttachmentId: null }),
      '/report-cards/generate': () =>
        jsonReply(200, {
          items: [card('e-1', 'Testeur Awa', 'GENERATED')],
          batchAttachmentId: 'f-all',
        }),
      '/report-cards/send': (call) =>
        jsonReply(200, {
          dryRun: (call.body as { dryRun: boolean }).dryRun,
          cardCount: 1,
          queued: 1,
          excludedCount: 0,
          cost: 250,
          balance: 5000,
          currencyCode: 'GNF',
        }),
      '/attendance/sessions': () => jsonReply(200, SESSION),
      '/attendance/sessions/as-1/marks': () =>
        jsonReply(200, { ...SESSION, alerts: { queued: 0, blockedBy: 'CREDIT_INSUFFICIENT' } }),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
      ...routes,
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    useAcademicChoice.setState({ classId: null, periodId: null });
    signedInAs(HEAD);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enters the grades of an assessment inside its scale', async () => {
    signedInAs(TEACHER);
    await router.navigate('/academics');
    open();
    // A teacher has no settings tab.
    expect(await screen.findByRole('link', { name: 'Présences' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Paramètres' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Ouvrir Devoir 1' }));
    const dialog = await screen.findByRole('dialog');
    const grade = await within(dialog).findByLabelText('Note de Testeur Binta');
    expect(within(dialog).getByLabelText('Note de Testeur Awa')).toHaveValue('8');
    fireEvent.change(grade, { target: { value: '12' } });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('entre 0 et 10');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les notes' }));
    expect(sent('PUT', '/assessments/a-1/grades')).toHaveLength(0);
    fireEvent.change(grade, { target: { value: '' } });
    const row = grade.closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Absent excusé' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les notes' }));
    await waitFor(() => expect(sent('PUT', '/assessments/a-1/grades')).toHaveLength(1));
    // Awa is untouched: only the line changed here leaves, with the version it was read at.
    expect(sent('PUT', '/assessments/a-1/grades')[0]?.body).toEqual({
      items: [{ enrollmentId: 'e-2', status: 'ABSENT_EXCUSED', version: null }],
    });
  });

  it('keeps a grade saved by someone else meanwhile, and recalls what was entered', async () => {
    signedInAs(TEACHER);
    await router.navigate('/academics');
    const changed = {
      ...SHEET,
      lines: [
        { ...SHEET.lines[0], value: '7.00', version: '2026-11-12T10:00:00.654321Z' },
        SHEET.lines[1],
      ],
    };
    let saves = 0;
    open({
      '/assessments/a-1/grades': (call) => {
        if (call.method === 'GET') return jsonReply(200, saves === 0 ? SHEET : changed);
        saves += 1;
        return saves === 1
          ? jsonReply(409, { code: 'GRADES_STALE' })
          : jsonReply(200, { ...changed, assessment: { ...ASSESSMENT, gradedCount: 2 } });
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Ouvrir Devoir 1' }));
    const dialog = await screen.findByRole('dialog');
    const awa = await within(dialog).findByLabelText('Note de Testeur Awa');
    fireEvent.change(awa, { target: { value: '9' } });
    const binta = within(dialog).getByLabelText('Note de Testeur Binta');
    fireEvent.click(
      within(binta.closest('li') as HTMLElement).getByRole('button', { name: 'Absent' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les notes' }));
    // The director saved 7 for Awa in between: the sheet shows it and recalls the 9.
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      "Une note a été enregistrée par quelqu'un d'autre",
    );
    expect(awa).toHaveValue('7');
    const awaRow = awa.closest('li') as HTMLElement;
    expect(within(awaRow).getByText('Modifiée entre-temps')).toBeInTheDocument();
    expect(within(awaRow).getByText('Votre saisie : 9')).toBeInTheDocument();
    expect(
      within(binta.closest('li') as HTMLElement).getByRole('button', { name: 'Absent' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les notes' }));
    await waitFor(() => expect(sent('PUT', '/assessments/a-1/grades')).toHaveLength(2));
    expect(sent('PUT', '/assessments/a-1/grades')[1]?.body).toEqual({
      items: [{ enrollmentId: 'e-2', status: 'ABSENT', version: null }],
    });
  });

  it('gives a new assessment its weight, from above 0 up to 10', async () => {
    await router.navigate('/academics');
    open({
      '/classes/c-1/subjects': () =>
        jsonReply(200, {
          items: [{ subjectId: 'sub-1', name: 'Maths', coefficient: '3.00', teacherIds: [] }],
        }),
      '/assessments': (call) =>
        call.method === 'POST'
          ? jsonReply(201, { ...ASSESSMENT, assessmentId: 'a-2', weight: '1.50' })
          : jsonReply(200, { items: [ASSESSMENT] }),
      '/assessments/a-2/grades': () => jsonReply(200, { ...SHEET, assessment: ASSESSMENT }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle évaluation' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('combobox', { name: 'Matière' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: 'Maths' }));
    fireEvent.change(within(dialog).getByLabelText(/Intitulé/), { target: { value: 'Devoir 2' } });
    const weight = within(dialog).getByLabelText(/Poids/);
    expect(weight).toHaveValue('1');
    fireEvent.change(weight, { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer et saisir les notes' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('un poids de plus de 0 à 10');
    expect(sent('POST', '/assessments')).toHaveLength(0);
    fireEvent.change(weight, { target: { value: '1,5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer et saisir les notes' }));
    await waitFor(() => expect(sent('POST', '/assessments')).toHaveLength(1));
    expect(sent('POST', '/assessments')[0]?.body).toMatchObject({
      subjectId: 'sub-1',
      title: 'Devoir 2',
      weight: '1.5',
    });
  });

  it('says where the rules are missing instead of an empty screen', async () => {
    await router.navigate('/academics');
    open({ '/grading/settings': () => jsonReply(200, grading(null)) });
    expect(
      await screen.findByText('Les règles de notation ne sont pas définies'),
    ).toBeInTheDocument();
  });

  it('shows averages, ranks and mentions, then makes and announces the report cards', async () => {
    await router.navigate('/academics/results');
    open();
    const table = await screen.findByRole('table', { name: 'Moyennes : Trimestre 1' });
    const awa = within(table).getByRole('rowheader', { name: 'Testeur Awa' }).closest('tr');
    expect(within(awa as HTMLElement).getByText('Très bien')).toBeInTheDocument();
    expect(within(awa as HTMLElement).getByText("Tableau d'honneur")).toBeInTheDocument();
    expect(screen.getByText("1 note n'est pas encore saisie.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Générer les bulletins' }));
    await waitFor(() =>
      expect(sent('POST', '/report-cards/generate')[0]?.body).toEqual({
        classId: 'c-1',
        periodId: 'p-1',
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Prévenir les parents' }));
    const dialog = await screen.findByRole('dialog');
    // The words of an announcement, not those of the fee reminders it shares its form with.
    const send = within(dialog).getByRole('button', { name: 'Envoyer les messages' });
    await waitFor(() => expect(send).toBeEnabled());
    expect(sent('POST', '/report-cards/send')[0]?.body).toMatchObject({ dryRun: true });
    fireEvent.click(send);
    await waitFor(() =>
      expect(sent('POST', '/report-cards/send').at(-1)?.body).toEqual({
        classId: 'c-1',
        periodId: 'p-1',
        channel: 'SMS',
        dryRun: false,
      }),
    );
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      "1 message mis en file d'envoi.",
    );
  });

  it('leaves the period and the report cards to the direction', async () => {
    signedInAs(TEACHER);
    await router.navigate('/academics/results');
    open();
    expect(
      await screen.findByRole('table', { name: 'Moyennes : Trimestre 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clôturer la période' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Générer les bulletins' })).toBeNull();
  });

  it('calls the roll and says when the absence alert could not leave', async () => {
    signedInAs(TEACHER);
    await router.navigate('/academics/attendance');
    open();
    fireEvent.click(await screen.findByRole('button', { name: "Faire l'appel" }));
    await waitFor(() =>
      expect(sent('POST', '/attendance/sessions')[0]?.body).toEqual({
        classId: 'c-1',
        heldOn: SESSION.heldOn,
        halfDay: 'MORNING',
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Tous présents' }));
    const binta = screen.getByRole('group', { name: 'Présence de Testeur Binta' });
    fireEvent.click(within(binta).getByRole('button', { name: 'Absent' }));
    // Excusing is left to the office.
    expect(screen.queryByRole('button', { name: /Excuser/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Enregistrer l'appel" }));
    await waitFor(() =>
      expect(sent('PUT', '/attendance/sessions/as-1/marks')[0]?.body).toEqual({
        items: [
          { enrollmentId: 'e-1', status: 'PRESENT' },
          { enrollmentId: 'e-2', status: 'ABSENT' },
        ],
      }),
    );
    expect(await screen.findByText(/L'alerte d'absence n'a pas pu partir/)).toBeInTheDocument();
  });

  it('applies the proposed scales from the settings', async () => {
    await router.navigate('/academics/settings');
    open({
      '/grading/settings': () => jsonReply(200, grading(null)),
      '/grading/settings/propose': () => jsonReply(200, grading()),
      '/subjects': () => jsonReply(200, { items: [] }),
      '/teachers': () => jsonReply(200, { items: [] }),
      '/attendance/settings': () =>
        jsonReply(200, { absenceAlertEnabled: false, absenceAlertChannel: 'SMS' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Appliquer les barèmes proposés' }));
    await waitFor(() =>
      expect(sent('POST', '/grading/settings/propose')[0]?.body).toEqual({ yearId: 'y-2' }),
    );
    expect(screen.getByText('Aucun enseignant')).toBeInTheDocument();
    expect(screen.getByText(/Invitez les enseignants depuis l'écran Comptes/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir les comptes' })).toHaveAttribute(
      'href',
      '/accounts',
    );
  });

  it('sends a teacher who types the address of the settings back to the grades', async () => {
    signedInAs(TEACHER);
    await router.navigate('/academics/settings');
    open();
    await waitFor(() => expect(router.state.location.pathname).toBe('/academics'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Notes' })).toBeInTheDocument();
    expect(calls.some((call) => call.path === '/teachers')).toBe(false);
  });

  it('assigns several classes and subjects to a teacher at once', async () => {
    await router.navigate('/academics/settings');
    const classOf = (classId: string, className: string, sectionCode: string) => ({
      ...CLASS,
      classId,
      className,
      sectionCode,
    });
    const subject = (subjectId: string, name: string) => ({
      subjectId,
      name,
      coefficient: '1.00',
      teacherIds: [],
    });
    const teacher = {
      userId: 't-1',
      firstName: 'Prof',
      lastName: 'Testeur',
      phone: null,
      assignments: [
        {
          classId: 'c-1',
          className: 'CP A',
          sectionCode: 'PRIMARY',
          subjectId: 'sub-1',
          subjectName: 'Maths',
        },
      ],
    };
    open({
      '/academics/classes': () =>
        jsonReply(200, {
          items: [
            classOf('c-1', 'CP A', 'PRIMARY'),
            classOf('c-2', 'CP B', 'PRIMARY'),
            classOf('c-3', '7e A', 'MIDDLE_SCHOOL'),
          ],
        }),
      '/classes/c-1/subjects': () =>
        jsonReply(200, { items: [subject('sub-1', 'Maths'), subject('sub-2', 'Français')] }),
      '/classes/c-2/subjects': () =>
        jsonReply(200, { items: [subject('sub-1', 'Maths'), subject('sub-2', 'Français')] }),
      '/classes/c-3/subjects': () =>
        jsonReply(200, { items: [subject('sub-1', 'Maths'), subject('sub-3', 'Anglais')] }),
      '/subjects': () => jsonReply(200, { items: [] }),
      '/teachers': () => jsonReply(200, { items: [teacher] }),
      '/teachers/t-1/assignments': () => jsonReply(200, teacher),
      '/attendance/settings': () =>
        jsonReply(200, { absenceAlertEnabled: false, absenceAlertChannel: 'SMS' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Affecter Testeur Prof' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('button', { name: 'Retirer Maths de CP A' }),
    ).toBeInTheDocument();
    // The subjects show once a class is ticked.
    expect(within(dialog).queryByRole('group', { name: 'Matières' })).not.toBeInTheDocument();
    // The whole primary section, and one class of the middle school.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tout cocher : Primaire' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '7e A' }));
    expect(within(dialog).getByRole('button', { name: 'CP B' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // French is taught in two of the three classes, English in one.
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Français.*2 sur 3/ }));
    expect(within(dialog).getByRole('button', { name: /^Anglais.*1 sur 3/ })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Maths' }));
    // Maths in CP A is already held: 2 for Maths, 2 for French.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ajouter 4 affectations' }));
    // Five assignments, but two subjects: Maths and French.
    expect(within(dialog).getByText('3 classes, 2 matières')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer Maths de CP A' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Changements non enregistrés');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(sent('PUT', '/teachers/t-1/assignments')).toHaveLength(1));
    const body = sent('PUT', '/teachers/t-1/assignments')[0]?.body as {
      yearId: string;
      items: { classId: string; subjectId: string }[];
    };
    expect(body.yearId).toBe('y-2');
    expect(body.items).toHaveLength(4);
    expect(body.items).toEqual(
      expect.arrayContaining([
        { classId: 'c-1', subjectId: 'sub-2' },
        { classId: 'c-2', subjectId: 'sub-1' },
        { classId: 'c-2', subjectId: 'sub-2' },
        { classId: 'c-3', subjectId: 'sub-1' },
      ]),
    );
  });
});
