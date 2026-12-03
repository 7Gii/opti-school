import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';

const MANAGER = { ...DIRECTOR, permissions: [...DIRECTOR.permissions, 'STUDENT_MANAGE'] };
const YEARS = [
  {
    schoolYearId: '44444444-4444-4444-8444-444444444444',
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 1,
  },
];
const HEADER =
  'Prénom;Nom;Genre;Date de naissance;Lieu de naissance;Prénom du père;Nom de la mère;Tuteur;Numéro du tuteur;Classe';
const FILE = [
  HEADER,
  'Awa;Testeur;F;12/03/2015;Ville Test;Pere;Mere Testeur;Tuteur Testeur;620000001;CP A',
  'Ibou;Testeur;G;05/09/2014;Ville Test;Pere;Mere Testeur;Tuteur Testeur;abc;CP Z',
].join('\r\n');

describe('Import of students', () => {
  let calls: ApiCall[];
  const imports = (): ApiCall[] => calls.filter((call) => call.path === '/students/import');

  function open(me = MANAGER): void {
    signedInAs(me);
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/students/import': (call) => {
        const { dryRun } = call.body as { dryRun: boolean };
        return jsonReply(200, {
          dryRun,
          total: 2,
          valid: 1,
          invalid: 1,
          created: dryRun ? 0 : 1,
          lines: [
            { line: 2, errors: [], registrationNumber: dryRun ? null : '260001C' },
            {
              line: 3,
              errors: [
                { field: 'className', code: 'CLASS_UNKNOWN' },
                { field: 'guardianPhone', code: 'GUARDIAN_PHONE_INVALID' },
              ],
              registrationNumber: null,
            },
          ],
        });
      },
    });
    render(<App />);
  }

  const choose = async (content: string, name = 'eleves.csv'): Promise<void> => {
    const input = await screen.findByLabelText('Choisir le fichier (.xlsx ou .csv)');
    fireEvent.change(input, {
      target: { files: [new File([content], name, { type: 'text/csv' })] },
    });
  };

  beforeEach(async () => {
    localStorage.clear();
    await router.navigate('/students/import');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tries the file without saving, says why a line is refused, then imports on demand', async () => {
    open();
    await choose(FILE);
    const report = (
      await screen.findByRole('heading', { name: 'Vérification de eleves.csv' })
    ).closest('section') as HTMLElement;
    expect(imports()).toHaveLength(1);
    expect(imports()[0]?.body).toMatchObject({
      yearId: YEARS[0]?.schoolYearId,
      dryRun: true,
      rows: [
        {
          line: 2,
          data: {
            firstName: 'Awa',
            gender: 'FEMALE',
            bornOn: '2015-03-12',
            guardianPhone: '620000001',
            className: 'CP A',
          },
        },
        { line: 3, data: { firstName: 'Ibou', gender: 'MALE', bornOn: '2014-09-05' } },
      ],
    });
    const refused = within(report).getByRole('table', { name: 'Lignes à corriger' });
    expect(within(refused).getByText('Ibou Testeur')).toBeInTheDocument();
    expect(
      within(refused).getByText('Classe : aucune classe de ce nom cette année.'),
    ).toBeInTheDocument();
    expect(within(refused).getByText('Numéro du tuteur : numéro invalide.')).toBeInTheDocument();

    fireEvent.click(within(report).getByRole('button', { name: 'Importer 1 élève' }));
    expect(await screen.findByText('1 élève importé')).toBeInTheDocument();
    expect(imports()).toHaveLength(2);
    expect(imports()[1]?.body).toMatchObject({ dryRun: false });
  });

  it('names the columns a file lacks and sends nothing', async () => {
    open();
    await choose('Prénom;Nom\r\nAwa;Testeur');
    expect(
      await screen.findByText(/Colonnes manquantes dans le fichier : Genre,/),
    ).toBeInTheDocument();
    await waitFor(() => expect(imports()).toHaveLength(0));
  });

  it('keeps the import to the accounts that manage the students', async () => {
    open({ ...DIRECTOR, permissions: ['STUDENT_READ'] });
    expect(
      await screen.findByText("Vous n'avez pas le droit d'importer des élèves."),
    ).toBeInTheDocument();
  });
});
