import PDFDocument from 'pdfkit';

import { type Appreciation } from './assessment.service.js';
import { type Mention } from './averages.js';

/**
 * Words printed on a report card. French, the reference language of the school documents
 * (i18n.md): this is content shown to guardians, not code.
 */
const LABELS = {
  title: 'Bulletin de notes',
  year: 'Année scolaire',
  student: 'Élève',
  registrationNumber: 'Matricule',
  class: 'Classe',
  subject: 'Matière',
  coefficient: 'Coef.',
  average: 'Moyenne',
  classAverage: 'Moy. classe',
  appreciation: 'Appréciation',
  generalAverage: 'Moyenne générale',
  rank: 'Rang',
  mention: 'Mention',
  honorRoll: "Tableau d'honneur",
  attendance: 'Assiduité',
  absences: 'Demi-journées absentes',
  unexcused: 'dont non justifiées',
  lates: 'Retards',
  signature: 'Le directeur',
  none: '-',
};
const MENTIONS: Record<Mention, string> = {
  VERY_GOOD: 'Très bien',
  GOOD: 'Bien',
  FAIRLY_GOOD: 'Assez bien',
  PASSABLE: 'Passable',
  INSUFFICIENT: 'Insuffisant',
};
const APPRECIATIONS: Record<Appreciation, string> = {
  ACQUIRED: 'Acquis',
  IN_PROGRESS: 'En cours',
  NOT_ACQUIRED: 'Non acquis',
};

export interface ReportCardData {
  schoolName: string;
  /** PNG or JPEG of the logo of the school, when it has one. */
  logo: Buffer | null;
  /** Brand colour of the school (#rrggbb), or the neutral ink. */
  accent: string;
  yearLabel: string;
  periodName: string;
  className: string;
  studentName: string;
  registrationNumber: string;
  scaleMax: number | null;
  subjects: {
    name: string;
    coefficient: string;
    average: number | null;
    classAverage: number | null;
    appreciation: Appreciation | null;
  }[];
  average: number | null;
  classAverage: number | null;
  rank: number | null;
  classSize: number;
  mention: Mention | null;
  isOnHonorRoll: boolean;
  absenceCount: number;
  unexcusedCount: number;
  lateCount: number;
}

const INK = '#1f2933';
const MUTED = '#6b7280';
const LEFT = 48;
const WIDTH = 499;

const figure = (value: number | null, scaleMax: number | null): string =>
  value === null
    ? LABELS.none
    : `${value.toFixed(2).replace('.', ',')}${scaleMax === null ? '' : ` / ${scaleMax}`}`;

function drawCard(doc: PDFKit.PDFDocument, card: ReportCardData): void {
  doc.rect(0, 0, doc.page.width, 10).fill(card.accent);
  let top = 36;
  if (card.logo) {
    try {
      doc.image(card.logo, LEFT, top, { fit: [56, 56] });
    } catch {
      // A logo PDFKit cannot read is left out: the report card matters more than its header.
    }
  }
  const textLeft = card.logo ? LEFT + 70 : LEFT;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(card.schoolName, textLeft, top);
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text(`${LABELS.year} ${card.yearLabel}`, textLeft, top + 22);
  top += 72;
  doc
    .fillColor(card.accent)
    .font('Helvetica-Bold')
    .fontSize(14)
    .text(`${LABELS.title} - ${card.periodName}`, LEFT, top);
  top += 26;
  const identity: [string, string][] = [
    [LABELS.student, card.studentName],
    [LABELS.registrationNumber, card.registrationNumber],
    [LABELS.class, card.className],
  ];
  for (const [label, value] of identity) {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(label, LEFT, top);
    doc
      .font('Helvetica-Bold')
      .fillColor(INK)
      .text(value, LEFT + 110, top);
    top += 16;
  }
  top += 10;

  const isNumeric = card.scaleMax !== null;
  const columns = isNumeric
    ? [
        { label: LABELS.subject, x: LEFT, width: 229, align: 'left' as const },
        { label: LABELS.coefficient, x: LEFT + 229, width: 60, align: 'right' as const },
        { label: LABELS.average, x: LEFT + 289, width: 100, align: 'right' as const },
        { label: LABELS.classAverage, x: LEFT + 389, width: 110, align: 'right' as const },
      ]
    : [
        { label: LABELS.subject, x: LEFT, width: 299, align: 'left' as const },
        { label: LABELS.appreciation, x: LEFT + 299, width: 200, align: 'left' as const },
      ];
  doc.rect(LEFT, top, WIDTH, 20).fill(card.accent);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
  for (const column of columns)
    doc.text(column.label, column.x + 6, top + 6, {
      width: column.width - 12,
      align: column.align,
    });
  top += 20;
  doc.font('Helvetica').fontSize(10);
  for (const subject of card.subjects) {
    const cells = isNumeric
      ? [
          subject.name,
          subject.coefficient.replace(/\.00$/, '').replace('.', ','),
          figure(subject.average, null),
          figure(subject.classAverage, null),
        ]
      : [subject.name, subject.appreciation ? APPRECIATIONS[subject.appreciation] : LABELS.none];
    doc.fillColor(INK);
    columns.forEach((column, index) =>
      doc.text(cells[index] ?? '', column.x + 6, top + 6, {
        width: column.width - 12,
        align: column.align,
        lineBreak: false,
        ellipsis: true,
      }),
    );
    top += 20;
    doc
      .moveTo(LEFT, top)
      .lineTo(LEFT + WIDTH, top)
      .lineWidth(0.5)
      .strokeColor('#d1d5db')
      .stroke();
  }
  top += 16;

  const summary: [string, string][] = isNumeric
    ? [
        [LABELS.generalAverage, figure(card.average, card.scaleMax)],
        [LABELS.classAverage, figure(card.classAverage, card.scaleMax)],
        [LABELS.rank, card.rank === null ? LABELS.none : `${card.rank} / ${card.classSize}`],
        [
          LABELS.mention,
          card.mention
            ? `${MENTIONS[card.mention]}${card.isOnHonorRoll ? ` - ${LABELS.honorRoll}` : ''}`
            : LABELS.none,
        ],
      ]
    : [];
  for (const [label, value] of summary) {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(label, LEFT, top);
    doc
      .font('Helvetica-Bold')
      .fillColor(INK)
      .text(value, LEFT + 150, top);
    top += 16;
  }
  top += 10;
  doc.font('Helvetica-Bold').fontSize(10).fillColor(card.accent).text(LABELS.attendance, LEFT, top);
  top += 16;
  doc
    .font('Helvetica')
    .fillColor(INK)
    .text(
      `${LABELS.absences} : ${card.absenceCount} (${LABELS.unexcused} : ${card.unexcusedCount})   ${LABELS.lates} : ${card.lateCount}`,
      LEFT,
      top,
    );
  top += 48;
  doc
    .font('Helvetica')
    .fillColor(MUTED)
    .text(LABELS.signature, LEFT + 340, top);
  doc
    .moveTo(LEFT + 340, top + 50)
    .lineTo(LEFT + WIDTH, top + 50)
    .lineWidth(0.5)
    .strokeColor(MUTED)
    .stroke();
}

/** One PDF with a page per report card: a single card for a student, the batch for a class. */
export function renderReportCards(cards: ReportCardData[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    for (const card of cards) {
      doc.addPage();
      drawCard(doc, card);
    }
    doc.end();
  });
}
