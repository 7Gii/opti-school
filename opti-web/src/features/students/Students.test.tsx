import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';

const MANAGER = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'STUDENT_MANAGE'] };
const YEAR_ID = '44444444-4444-4444-8444-444444444444';
const STUDENT_ID = '55555555-5555-4555-8555-555555555555';
const YEARS = [
  {
    schoolYearId: YEAR_ID,
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 2,
  },
];
const klass = (classId: string, name: string) => ({
  classId,
  schoolYearId: YEAR_ID,
  name,
  capacity: null,
  isActive: true,
  levelId: 'l-1',
  levelName: 'CP',
  sectionId: 's-p',
  sectionCode: 'PRIMARY',
});
const CLASSES = [klass('c-1', 'CP A'), klass('c-2', 'CP B')];
const ITEM = {
  studentId: STUDENT_ID,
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
  guardianName: 'Tuteur Testeur',
  guardianPhone: '+224620000001',
};
const FILE = {
  studentId: STUDENT_ID,
  registrationNumber: '260001C',
  firstName: 'Awa',
  lastName: 'Testeur',
  gender: 'FEMALE',
  bornOn: '2015-03-12',
  birthPlace: 'Ville Test',
  fatherFirstName: 'Pere',
  motherFullName: 'Mere Testeur',
  neighborhood: null,
  healthNotes: null,
  hasPhoto: false,
  isActive: true,
  guardians: [
    {
      guardianId: 'g-1',
      fullName: 'Tuteur Testeur',
      phone: '+224620000001',
      occupation: null,
      neighborhood: null,
      relationship: 'GUARDIAN',
      isPrimary: true,
    },
  ],
  enrollments: [
    {
      enrollmentId: 'e-1',
      schoolYearId: YEAR_ID,
      schoolYearLabel: '2026-2027',
      classId: 'c-1',
      className: 'CP A',
      kind: 'NEW',
      status: 'ACTIVE',
      enrolledOn: '2026-10-02',
      isConditionalPass: false,
      isBoarding: false,
    },
  ],
};

describe('Students list and file', () => {
  let calls: ApiCall[];
  const queries = (): Record<string, unknown>[] =>
    calls
      .filter((call) => call.path === '/students/query')
      .map((call) => call.body as Record<string, unknown>);

  function open(me = MANAGER, more: Parameters<typeof mockApi>[0] = {}): void {
    let file: Record<string, unknown> = FILE;
    signedInAs(me);
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/classes': () => jsonReply(200, { items: CLASSES, total: 2 }),
      '/students/query': () =>
        jsonReply(200, {
          items: [ITEM],
          total: 1,
          counts: { total: 1, active: 1, inactive: 0, boarding: 0 },
        }),
      [`/students/${STUDENT_ID}`]: (call) => {
        if (call.method === 'PATCH')
          file = { ...file, neighborhood: (call.body as { neighborhood: string }).neighborhood };
        return jsonReply(200, file);
      },
      ...more,
    });
    render(<App />);
  }

  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the students of the year with counters, contact links and filters', async () => {
    await router.navigate('/students');
    open();
    const table = await screen.findByRole('table', { name: 'Élèves 2026-2027' });
    const row = (await within(table).findByRole('link', { name: 'Testeur Awa' })).closest(
      'tr',
    ) as HTMLElement;
    expect(within(row).getByText('Nouveau')).toBeInTheDocument();
    // The actions of a row are icon buttons of the last column, named "Actions".
    expect(within(table).getAllByRole('columnheader').at(-1)).toHaveTextContent('Actions');
    expect(
      within(row).getByRole('link', { name: 'Ouvrir le dossier de Testeur Awa' }),
    ).toHaveAttribute('href', `/students/${STUDENT_ID}`);
    expect(within(row).getByRole('link', { name: 'Appeler Tuteur Testeur' })).toHaveAttribute(
      'href',
      'tel:+224620000001',
    );
    expect(
      within(row).getByRole('link', { name: 'Écrire à Tuteur Testeur sur WhatsApp' }),
    ).toHaveAttribute('href', 'https://wa.me/224620000001');
    expect(screen.getByText('Affichés').nextElementSibling).toHaveTextContent('1');
    // The search and the filters travel in the body, never in the address.
    expect(queries()[0]).toEqual({ yearId: YEAR_ID, page: 1, pageSize: 25 });
    expect(calls.every((call) => Object.keys(call.query).every((key) => key !== 'search'))).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Classe suivante' }));
    await waitFor(() => expect(queries().at(-1)).toMatchObject({ classId: 'c-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Classe suivante' }));
    await waitFor(() => expect(queries().at(-1)).toMatchObject({ classId: 'c-2' }));
    expect(screen.getByRole('button', { name: 'Classe suivante' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Internes' }));
    await waitFor(() => expect(queries().at(-1)).toMatchObject({ classId: 'c-2', boarding: true }));
  });

  it('hides the enrollment actions from an account that only reads', async () => {
    await router.navigate('/students');
    open(DIRECTOR);
    await screen.findByRole('table', { name: 'Élèves 2026-2027' });
    expect(screen.queryByRole('link', { name: 'Inscrire un élève' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Importer un fichier' })).not.toBeInTheDocument();
  });

  it('shows the file of a student and saves a change', async () => {
    await router.navigate(`/students/${STUDENT_ID}`);
    open();
    expect(await screen.findByRole('heading', { name: 'Awa Testeur' })).toBeInTheDocument();
    expect(screen.getByText('260001C')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      'https://wa.me/224620000001',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Modifier le dossier' }));
    const dialog = await screen.findByRole('dialog', { name: 'Modifier Awa Testeur' });
    fireEvent.change(within(dialog).getByLabelText('Quartier (facultatif)'), {
      target: { value: 'Centre' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le dossier' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const patch = calls.find((call) => call.method === 'PATCH');
    expect(patch?.body).toMatchObject({
      neighborhood: 'Centre',
      // The phone did not change: it is not sent.
      guardian: { fullName: 'Tuteur Testeur', occupation: null, relationship: 'GUARDIAN' },
      enrollment: { yearId: YEAR_ID, classId: 'c-1', status: 'ACTIVE', isBoarding: false },
    });
    expect((patch?.body as { guardian: object }).guardian).not.toHaveProperty('phone');
    expect(screen.getByText('Centre')).toBeInTheDocument();
  });

  it('splits the edit form in tabs, and opens the tab that holds an error', async () => {
    await router.navigate(`/students/${STUDENT_ID}`);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier le dossier' }));
    const dialog = await screen.findByRole('dialog', { name: 'Modifier Awa Testeur' });
    const tabs = within(dialog).getByRole('tablist', { name: 'Sections du dossier' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Élève', 'Tuteur', 'Classe']);
    // One tab at a time: the guardian is not on screen with the identity.
    expect(within(dialog).getByRole('tabpanel', { name: 'Élève' })).toBeVisible();
    expect(within(dialog).queryByRole('textbox', { name: 'Numéro du tuteur' })).toBeNull();

    fireEvent.click(within(tabs).getByRole('tab', { name: 'Tuteur' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Prénom et nom du tuteur' }), {
      target: { value: ' ' },
    });
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Classe' }));
    expect(within(dialog).getByRole('checkbox', { name: 'Élève interne' })).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le dossier' }));

    // The refused field is on another tab: the form comes back to it, and nothing is sent.
    await waitFor(() =>
      expect(within(tabs).getByRole('tab', { name: 'Tuteur' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(within(dialog).getByRole('textbox', { name: 'Prénom et nom du tuteur' })).toBeInvalid();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('shows the page as cards with the photos, asked in one request', async () => {
    const other = '33333333-3333-4333-8333-333333333333';
    await router.navigate('/students');
    open(MANAGER, {
      '/students/query': () =>
        jsonReply(200, {
          items: [
            { ...ITEM, hasPhoto: true },
            { ...ITEM, studentId: other, firstName: 'Binta', registrationNumber: '260002E' },
          ],
          total: 2,
          counts: { total: 2, active: 2, inactive: 0, boarding: 0 },
        }),
      '/students/photo-urls': () =>
        jsonReply(200, {
          items: [{ studentId: STUDENT_ID, url: 'http://localhost:3320/f/awa' }],
        }),
    });
    await screen.findByRole('table', { name: 'Élèves 2026-2027' });
    expect(calls.some((call) => call.path === '/students/photo-urls')).toBe(false);

    const view = screen.getByRole('radiogroup', { name: 'Affichage' });
    fireEvent.click(within(view).getByRole('radio', { name: 'Grille' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const cards = screen.getByRole('list', { name: 'Élèves 2026-2027' });
    expect(within(cards).getAllByRole('listitem')).toHaveLength(2);
    const awa = within(cards).getByRole('link', { name: 'Testeur Awa' });
    expect(awa).toHaveAttribute('href', `/students/${STUDENT_ID}`);
    await waitFor(() =>
      expect(awa.querySelector('img')).toHaveAttribute('src', 'http://localhost:3320/f/awa'),
    );
    // No photo: the initials, and the student is not asked for.
    const binta = within(cards).getByRole('link', { name: 'Testeur Binta' });
    expect(binta.querySelector('img')).toBeNull();
    expect(binta).toHaveTextContent('BT');
    expect(calls.filter((call) => call.path === '/students/photo-urls')).toEqual([
      expect.objectContaining({ method: 'POST', body: { studentIds: [STUDENT_ID] } }),
    ]);

    fireEvent.click(within(view).getByRole('radio', { name: 'Tableau' }));
    expect(screen.getByRole('table', { name: 'Élèves 2026-2027' })).toBeInTheDocument();
  });

  it('keeps the edit button from an account that only reads', async () => {
    await router.navigate(`/students/${STUDENT_ID}`);
    open(DIRECTOR);
    await screen.findByRole('heading', { name: 'Awa Testeur' });
    expect(screen.queryByRole('button', { name: 'Modifier le dossier' })).not.toBeInTheDocument();
    expect(screen.queryByText('Ajouter une photo')).not.toBeInTheDocument();
  });
});
