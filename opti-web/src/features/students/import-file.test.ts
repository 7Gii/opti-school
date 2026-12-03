import { describe, expect, it } from 'vitest';

import { type ImportColumn, IMPORT_COLUMNS, parseCsv, parseTable } from './import-file';

const LABELS = Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, [column]])) as Record<
  ImportColumn,
  string[]
>;
LABELS.firstName = ['Prénom', 'First name'];
LABELS.bornOn = ['Date de naissance'];
LABELS.gender = ['Genre'];
LABELS.isBoarding = ['Interne'];

describe('import file', () => {
  it('reads a CSV with semicolons, quotes and a byte order mark', () => {
    expect(parseCsv('﻿a;b\r\n"x;1";"say ""hi"""\r\n\r\nlast;')).toEqual([
      ['a', 'b'],
      ['x;1', 'say "hi"'],
      [''],
      ['last', ''],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('maps the columns by their name, whatever their order, and normalizes the cells', () => {
    const parsed = parseTable(
      [
        ['GENRE', 'prenom', 'Date de naissance', 'Interne', 'className', 'guardianPhone'],
        ['Fille', ' Awa ', new Date(Date.UTC(2015, 2, 12)), 'oui', 'CP A', 620000001],
        [null, '', null, null, null, null],
        ['g', 'Ibou', '5/9/2014', '', 'CP A', '+224 620 00 00 02'],
        ['?', 'Zed', 'hier', 'non', 'CP A', ''],
      ],
      LABELS,
    );
    expect(parsed.rows).toEqual([
      {
        line: 2,
        data: {
          gender: 'FEMALE',
          firstName: 'Awa',
          bornOn: '2015-03-12',
          isBoarding: true,
          className: 'CP A',
          guardianPhone: '620000001',
        },
      },
      {
        line: 4,
        data: {
          gender: 'MALE',
          firstName: 'Ibou',
          bornOn: '2014-09-05',
          isBoarding: false,
          className: 'CP A',
          guardianPhone: '+224 620 00 00 02',
        },
      },
      {
        line: 5,
        data: {
          gender: '?',
          firstName: 'Zed',
          bornOn: 'hier',
          isBoarding: false,
          className: 'CP A',
          guardianPhone: '',
        },
      },
    ]);
    expect(parsed.missing).toEqual([
      'lastName',
      'birthPlace',
      'fatherFirstName',
      'motherFullName',
      'guardianName',
    ]);
  });
});
