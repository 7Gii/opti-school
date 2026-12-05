import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from './structure-api';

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
  {
    schoolYearId: 'y-1',
    label: '2025-2026',
    startsOn: '2025-10-01',
    endsOn: '2026-07-15',
    status: 'CLOSED',
    closeReason: 'Fin des cours',
    classCount: 1,
  },
];
const LEVEL_ID = '11111111-1111-4111-8111-111111111111';
// A level is created under a real section id: the form checks it.
const SECTION_ID = '33333333-3333-4333-8333-333333333333';
const SECTIONS = [
  { sectionId: SECTION_ID, code: 'PRIMARY', isActive: true, levels: [] },
  {
    sectionId: 's-m',
    code: 'MIDDLE_SCHOOL',
    isActive: true,
    levels: [{ levelId: LEVEL_ID, name: '7e année', sortOrder: 1, isActive: true }],
  },
];
const klass = (classId: string, name: string, capacity: number | null) => ({
  classId,
  schoolYearId: 'y-2',
  name,
  capacity,
  isActive: true,
  levelId: LEVEL_ID,
  levelName: '7e année',
  sectionId: 's-m',
  sectionCode: 'MIDDLE_SCHOOL',
});
const CLASSES = [klass('c-1', '7e A', 45), klass('c-2', '7e B', null)];

describe('Classes and school years', () => {
  let calls: ApiCall[];
  const classCalls = (): ApiCall[] => calls.filter((call) => call.path === '/classes');

  function open(routes: Record<string, (call: ApiCall) => Response> = {}): void {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/sections': () => jsonReply(200, { items: SECTIONS }),
      '/classes': (call) =>
        call.method === 'POST'
          ? jsonReply(201, klass('c-3', '7e C', 30))
          : jsonReply(200, { items: CLASSES, total: 60 }),
      ...routes,
    });
    render(<App />);
  }

  beforeEach(async () => {
    useYearChoice.setState({ yearId: null });
    signedInAs();
    await router.navigate('/classes');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the classes of the open year and lets the server search, sort and page', async () => {
    open();
    const table = await screen.findByRole('table', { name: 'Classes 2026-2027' });
    expect(await within(table).findByText('7e A')).toBeInTheDocument();
    expect(within(table).getByText('Non fixée')).toBeInTheDocument();
    expect(classCalls()[0]?.query).toMatchObject({ yearId: 'y-2', page: '1', pageSize: '25' });
    expect(screen.getByText('1 à 25 sur 60')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
    await waitFor(() => expect(classCalls().at(-1)?.query.page).toBe('2'));
    fireEvent.click(within(table).getByRole('button', { name: /Capacité/ }));
    await waitFor(() =>
      expect(classCalls().at(-1)?.query).toMatchObject({
        sort: 'capacity',
        direction: 'asc',
        page: '1',
      }),
    );
    expect(within(table).getByRole('columnheader', { name: /Capacité/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    // A search goes back to the first page.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '7e' } });
    await waitFor(() =>
      expect(classCalls().at(-1)?.query).toMatchObject({ search: '7e', page: '1' }),
    );
    fireEvent.change(screen.getByLabelText('Lignes par page'), { target: { value: '50' } });
    await waitFor(() => expect(classCalls().at(-1)?.query.pageSize).toBe('50'));
  });

  it('exports every filtered row through the server, which audits it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    open();
    await screen.findByText('7e A');
    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copier' }));
    expect(await screen.findByText(/Export terminé/)).toBeInTheDocument();
    expect(classCalls().at(-1)?.query).toMatchObject({ export: 'COPY', yearId: 'y-2' });
    // The action column stays on the screen; an empty capacity is an empty cell.
    expect(writeText).toHaveBeenCalledWith(
      'Classe\tNiveau\tSection\tCapacité\n7e A\t7e année\tCollège\t45\n7e B\t7e année\tCollège\t',
    );
  });

  it('follows the year chosen in the top bar and freezes a closed year', async () => {
    open();
    await screen.findByText('7e A');
    expect(screen.getByRole('button', { name: 'Nouvelle classe' })).toBeInTheDocument();
    const picker = screen.getByRole('combobox', { name: 'Année scolaire' });
    expect(picker).toHaveValue('2026-2027');
    fireEvent.click(picker);
    fireEvent.mouseDown(screen.getByRole('option', { name: /2025-2026/ }));

    await waitFor(() => expect(classCalls().at(-1)?.query.yearId).toBe('y-1'));
    expect(await screen.findByRole('table', { name: 'Classes 2025-2026' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouvelle classe' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier 7e A' })).not.toBeInTheDocument();
    expect(screen.getByText('Motif de la clôture : Fin des cours')).toBeInTheDocument();
  });

  it('adds a class from a checked form: the section first, then its levels', async () => {
    open();
    await screen.findByText('7e A');
    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle classe' }));
    const dialog = screen.getByRole('dialog', { name: 'Nouvelle classe' });
    fireEvent.change(within(dialog).getByLabelText('Capacité'), { target: { value: '0' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer la classe' }));
    expect(await within(dialog).findAllByText('Ce champ est obligatoire.')).toHaveLength(3);
    expect(within(dialog).getByText('Un nombre entier de 1 à 500.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    // No section yet: the levels wait for it.
    const level = within(dialog).getByRole('combobox', { name: 'Niveau' });
    fireEvent.click(level);
    expect(within(dialog).getByText("Choisissez d'abord la section")).toBeInTheDocument();
    // A section without a level says where to add one.
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Section' }));
    fireEvent.mouseDown(within(dialog).getByRole('option', { name: 'Primaire' }));
    fireEvent.click(level);
    expect(within(dialog).getByText(/Aucun niveau en Primaire/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Section' }));
    fireEvent.mouseDown(within(dialog).getByRole('option', { name: 'Collège' }));
    fireEvent.click(level);
    expect(
      within(dialog)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['7e année']);
    fireEvent.mouseDown(within(dialog).getByRole('option', { name: /7e année/ }));
    fireEvent.change(within(dialog).getByLabelText('Nom de la classe'), {
      target: { value: ' 7e C ' },
    });
    fireEvent.change(within(dialog).getByLabelText('Capacité'), { target: { value: '30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer la classe' }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        path: '/classes',
        body: { schoolYearId: 'y-2', levelId: LEVEL_ID, name: '7e C', capacity: 30 },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('adds a level from the line of its section, the section already chosen (05/12/2026)', async () => {
    open({
      '/levels': () => jsonReply(201, { items: SECTIONS }),
    });
    const card = (await screen.findByRole('heading', { name: 'Sections et niveaux' })).closest(
      'section',
    ) as HTMLElement;
    fireEvent.click(
      await within(card).findByRole('button', { name: 'Ajouter un niveau : Primaire' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Ajouter un niveau : Primaire' });
    expect(within(dialog).getByRole('combobox', { name: 'Section' })).toHaveValue('Primaire');
    fireEvent.change(within(dialog).getByLabelText(/Nom du niveau/), { target: { value: 'CP1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer le niveau' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/levels')).toMatchObject({
        method: 'POST',
        body: { sectionId: SECTION_ID, name: 'CP1' },
      }),
    );
  });

  it('duplicates a class with a free name proposed, its level, subjects and fees (TP-61)', async () => {
    signedInAs({
      ...DIRECTOR,
      permissions: [...DIRECTOR.permissions, 'ACADEMICS_MANAGE', 'FEE_MANAGE'],
    });
    open({
      // 7e C is withdrawn: it keeps its name, so the next free one is 7e D.
      '/classes': (call) =>
        jsonReply(200, {
          items:
            call.query.includeInactive === 'true'
              ? [...CLASSES, { ...klass('c-9', '7e C', null), isActive: false }]
              : CLASSES,
          total: 60,
        }),
      '/classes/c-1/duplicate': () =>
        jsonReply(201, { classId: 'c-4', name: '7e D', subjectCount: 2, feeCount: 3 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer 7e A' }));
    const dialog = screen.getByRole('dialog', { name: 'Dupliquer 7e A' });
    expect(await within(dialog).findByLabelText('Nom de la classe')).toHaveValue('7e D');
    expect(within(dialog).getByLabelText('Capacité')).toHaveValue('45');
    expect(
      within(dialog).getByText(
        /reprend de 7e A : le niveau 7e année \(Collège\), les matières et leurs coefficients et la grille de frais\. Les élèves ne sont pas repris/,
      ),
    ).toBeInTheDocument();
    expect(
      calls.find((call) => call.path === '/classes' && call.query.includeInactive === 'true'),
    ).toMatchObject({ query: { yearId: 'y-2', search: '7e' } });

    fireEvent.change(within(dialog).getByLabelText('Capacité'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dupliquer la classe' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        path: '/classes/c-1/duplicate',
        body: { name: '7e D', capacity: null },
      }),
    );
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      '7e D est créée, avec 2 matières et 3 frais.',
    );
  });

  it('says what a duplicate keeps without the rights on subjects and fees', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer 7e B' }));
    const dialog = screen.getByRole('dialog', { name: 'Dupliquer 7e B' });
    expect(await within(dialog).findByLabelText('Nom de la classe')).toHaveValue('7e C');
    expect(within(dialog).getByLabelText('Capacité')).toHaveValue('');
    expect(
      within(dialog).getByText(/reprend de 7e B : le niveau 7e année \(Collège\)\. Les élèves/),
    ).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Nom de la classe'), { target: { value: ' ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dupliquer la classe' }));
    expect(await within(dialog).findByText('Ce champ est obligatoire.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('lists the steps of the closing and keeps it locked while a point blocks it (TP-56)', async () => {
    open({
      '/years/y-2/closing-check': () =>
        jsonReply(200, {
          schoolYearId: 'y-2',
          endsOn: '2027-07-15',
          lastMonth: '2027-07',
          canClose: false,
          items: [
            { code: 'PENDING_PAYMENTS', count: 2, isBlocking: true },
            { code: 'NOT_REENROLLED', count: 5, isBlocking: false },
            { code: 'BEFORE_END_DATE', count: 1, isBlocking: false },
          ],
        }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Clôturer 2026-2027' }));
    const dialog = screen.getByRole('dialog', { name: 'Préparer la clôture de 2026-2027' });
    const steps = within(await within(dialog).findByRole('list', { name: 'Étapes de la clôture' }))
      .getAllByRole('listitem')
      .map((step) => step.textContent);
    // The modules of the school decide the steps: no expenses, grades nor pay here.
    expect(steps).toEqual([
      expect.stringContaining('Valider les reçus'),
      expect.stringContaining('Réinscrire les élèves'),
      expect.stringContaining("Attendre la fin de l'année"),
    ]);
    expect(steps[0]).toContain('Reçus en attente de validation : 2.');
    expect(steps[0]).toContain('À faire');
    expect(steps[1]).toContain('À vérifier');
    expect(within(dialog).getAllByRole('link', { name: "Ouvrir l'écran" })[0]).toHaveAttribute(
      'href',
      '/payments/receipts',
    );
    expect(within(dialog).getByRole('button', { name: "Clôturer l'année" })).toBeDisabled();
    expect(calls.some((call) => call.path === '/years/y-2/close')).toBe(false);
  });

  it('sends the open grading periods to the results, where a period closes (TP-56)', async () => {
    signedInAs({
      ...DIRECTOR,
      school: {
        ...DIRECTOR.school,
        enabledModules: [...DIRECTOR.school.enabledModules, 'ACADEMICS'],
      },
    });
    open({
      '/years/y-2/closing-check': () =>
        jsonReply(200, {
          schoolYearId: 'y-2',
          endsOn: '2027-07-15',
          lastMonth: '2027-07',
          canClose: false,
          items: [{ code: 'OPEN_PERIODS', count: 3, isBlocking: true }],
        }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Clôturer 2026-2027' }));
    const dialog = screen.getByRole('dialog', { name: 'Préparer la clôture de 2026-2027' });
    expect(await within(dialog).findByText(/Périodes encore ouvertes : 3\./)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: "Ouvrir l'écran" })).toHaveAttribute(
      'href',
      '/academics/results',
    );
  });

  it('closes the open year with a reason only, and shows the structure to its managers only', async () => {
    open({
      '/years/y-2/closing-check': () =>
        jsonReply(200, {
          schoolYearId: 'y-2',
          endsOn: '2027-07-15',
          lastMonth: '2027-07',
          canClose: true,
          items: [{ code: 'NOT_REENROLLED', count: 5, isBlocking: false }],
        }),
      '/years/y-2/close': () => jsonReply(200, { ...YEARS[0], status: 'CLOSED' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Clôturer 2026-2027' }));
    const dialog = screen.getByRole('dialog', { name: 'Préparer la clôture de 2026-2027' });
    expect(
      await within(dialog).findByText("Plus rien ne bloque : l'année peut être clôturée."),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: "Clôturer l'année" }));
    expect(await within(dialog).findByText('Texte trop court.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Motif de la clôture'), {
      target: { value: 'Fin des cours' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Clôturer l'année" }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/years/y-2/close')?.body).toEqual({
        reason: 'Fin des cours',
      }),
    );
  });

  const COPY_PLAN = {
    targetYear: { schoolYearId: 'y-2', label: '2026-2027' },
    sourceYear: { schoolYearId: 'y-1', label: '2025-2026' },
    includesSubjects: true,
    includesFees: true,
    classes: [
      {
        classId: 'c-a',
        name: '7e A',
        capacity: 45,
        levelName: '7e année',
        sectionCode: 'MIDDLE_SCHOOL',
        state: 'READY',
        subjectCount: 2,
        feeCount: 3,
      },
      {
        classId: 'c-b',
        name: '7e B',
        capacity: null,
        levelName: '7e année',
        sectionCode: 'MIDDLE_SCHOOL',
        state: 'READY',
        subjectCount: 0,
        feeCount: 1,
      },
      {
        classId: 'c-c',
        name: '7e C',
        capacity: null,
        levelName: '7e année',
        sectionCode: 'MIDDLE_SCHOOL',
        state: 'ALREADY_PRESENT',
        subjectCount: 0,
        feeCount: 0,
      },
    ],
    feeTypes: [
      {
        name: 'Tranche 1',
        category: 'TUITION',
        state: 'NEW',
        dueOn: '2026-11-05',
        isDueDateDropped: false,
      },
      { name: 'Tranche 3', category: 'TUITION', state: 'NEW', dueOn: null, isDueDateDropped: true },
      {
        name: 'Assurance',
        category: 'INSURANCE',
        state: 'CONFLICT',
        dueOn: null,
        isDueDateDropped: false,
      },
    ],
  };

  it('copies the classes of the previous year left ticked, on confirmation (TP-59)', async () => {
    open({
      '/years/y-2/class-copy': (call) =>
        call.method === 'POST'
          ? jsonReply(200, { created: 1, skipped: 0, feeTypesCreated: 1 })
          : jsonReply(200, COPY_PLAN),
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Recopier les classes de 2025-2026' }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Recopier les classes de 2025-2026 dans 2026-2027',
    });
    const tickA = await within(dialog).findByRole('checkbox', { name: 'Recopier 7e A' });
    const tickB = within(dialog).getByRole('checkbox', { name: 'Recopier 7e B' });
    const tickC = within(dialog).getByRole('checkbox', { name: 'Recopier 7e C' });
    expect(tickA).toBeChecked();
    expect(tickB).toBeChecked();
    expect(tickC).not.toBeChecked();
    expect(tickC).toBeDisabled();
    expect(within(dialog).getByText('Déjà présente')).toBeInTheDocument();
    expect(within(dialog).getByText(/45 places · 2 matières · 3 frais/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        /Chaque classe reprend son niveau et sa capacité, ses matières et leurs coefficients et sa grille de frais/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Échéance le 5 nov. 2026')).toBeInTheDocument();
    expect(within(dialog).getByText('Échéance à saisir')).toBeInTheDocument();
    expect(within(dialog).getByText('Non recopié')).toBeInTheDocument();

    // 7e B is rejected: only 7e A is sent.
    fireEvent.click(tickB);
    expect(tickB).not.toBeChecked();
    expect(within(dialog).getByText('Rejetée')).toBeInTheDocument();
    expect(within(dialog).getByText('1 classe sera créée. 1 rejetée.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recopier 1 classe' }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        path: '/years/y-2/class-copy',
        body: { sourceYearId: 'y-1', classIds: ['c-a'] },
      }),
    );
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      '1 classe créée dans 2026-2027. 1 type de frais créé.',
    );
    // The cross of the sheet and the button under the summary both close it.
    const closeButtons = within(dialog).getAllByRole('button', { name: 'Fermer' });
    fireEvent.click(closeButtons[closeButtons.length - 1] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('rejects the whole copy with Cancel, and offers none from the first year', async () => {
    open({ '/years/y-2/class-copy': () => jsonReply(200, COPY_PLAN) });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Recopier les classes de 2025-2026' }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Recopier les classes de 2025-2026 dans 2026-2027',
    });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    // 2025-2026 is the first year, and closed: nothing to copy into it.
    fireEvent.click(screen.getByRole('combobox', { name: 'Année scolaire' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: /2025-2026/ }));
    expect(await screen.findByRole('table', { name: 'Classes 2025-2026' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recopier les classes/ })).not.toBeInTheDocument();
  });

  it('shows a teacher the classes without the structure settings', async () => {
    signedInAs({ ...DIRECTOR, roles: ['TEACHER'], permissions: ['STUDENT_READ'] });
    open();
    expect(await screen.findByText('7e A')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Années scolaires' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouvelle classe' })).not.toBeInTheDocument();
  });
});

describe('Menu of the panel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows two blocks in the order of the application, with no way to rearrange them', async () => {
    // An order and a hidden entry saved before the organiser was withdrawn are not applied.
    signedInAs({
      ...DIRECTOR,
      user: { ...DIRECTOR.user, menu: { order: ['/fees'], hidden: ['/payments'] } },
    });
    mockApi({});
    await router.navigate('/');
    render(<App />);
    const blocks = within(screen.getByRole('navigation')).getAllByRole('group');
    expect(
      blocks.map(
        (block) =>
          document.getElementById(block.getAttribute('aria-labelledby') ?? '')?.textContent,
      ),
    ).toEqual(['Au quotidien', 'Paramètres']);
    expect(
      blocks.map((block) =>
        within(block)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ),
    ).toEqual([
      ['Accueil', 'Élèves', 'Encaissement et caisse', 'Recouvrement'],
      ['Classes', 'Frais et scolarité', 'Comptes'],
    ]);
    expect(screen.queryByRole('button', { name: 'Organiser mon menu' })).not.toBeInTheDocument();
  });
});
