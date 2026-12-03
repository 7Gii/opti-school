import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { storage } from '../../common/storage/storage.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { removeFile, uploadFile } from '../files/file.service.js';
import { queueMessages } from '../messaging/message.service.js';
import { type Channel } from '../messaging/units.js';
import { assertYearWritable } from '../structure/year.service.js';
import { attendanceTotals } from './attendance.service.js';
import { buildPeriodAverages, computeClass } from './average.service.js';
import { type ReportCardData, renderReportCards } from './report-card.pdf.js';
import { readableClass } from './scope.js';

export interface ReportCardLine {
  enrollmentId: string;
  studentName: string;
  registrationNumber: string;
  reportCardId: string | null;
  attachmentId: string | null;
  status: 'GENERATED' | 'SENT' | null;
  generatedAt: string | null;
  sentAt: string | null;
  hasGuardianPhone: boolean;
}

export interface ReportCardList {
  items: ReportCardLine[];
  /** The PDF of the whole class, for printing; null until the cards are generated. */
  batchAttachmentId: string | null;
}

async function readCards(
  db: Db,
  classId: string,
  gradingPeriodId: string,
): Promise<ReportCardList> {
  const rows = await db.query<{
    enrollment_id: string;
    student_name: string;
    registration_number: string;
    report_card_id: string | null;
    attachment_id: string | null;
    status: 'GENERATED' | 'SENT' | null;
    generated_at: Date | null;
    sent_at: Date | null;
    has_phone: boolean;
  }>(
    `SELECT e.enrollment_id, st.last_name || ' ' || st.first_name AS student_name,
            st.registration_number, r.report_card_id, r.attachment_id, r.status, r.generated_at,
            r.sent_at, g.phone_e164 IS NOT NULL AS has_phone
       FROM enrollments e
       JOIN students st ON st.student_id = e.student_id
       LEFT JOIN report_cards r
         ON r.enrollment_id = e.enrollment_id AND r.grading_period_id = $2
       LEFT JOIN student_guardians sg
         ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
       LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id AND g.is_active
      WHERE e.class_id = $1 AND e.status = 'ACTIVE'
      ORDER BY lower(st.last_name), lower(st.first_name), st.registration_number`,
    [classId, gradingPeriodId],
  );
  const batch = await db.query<{ attachment_id: string }>(
    'SELECT attachment_id FROM report_card_batches WHERE class_id = $1 AND grading_period_id = $2',
    [classId, gradingPeriodId],
  );
  return {
    items: rows.rows.map((row) => ({
      enrollmentId: row.enrollment_id,
      studentName: row.student_name,
      registrationNumber: row.registration_number,
      reportCardId: row.report_card_id,
      attachmentId: row.attachment_id,
      status: row.status,
      generatedAt: row.generated_at?.toISOString() ?? null,
      sentAt: row.sent_at?.toISOString() ?? null,
      hasGuardianPhone: row.has_phone,
    })),
    batchAttachmentId: batch.rows[0]?.attachment_id ?? null,
  };
}

/** Report cards of a class for a period, generated or not (US-52). */
export const listReportCards = (
  school: SchoolContext,
  actor: Actor,
  classId: string,
  gradingPeriodId: string,
): Promise<ReportCardList> =>
  withTenant(school, async (db) => {
    await readableClass(db, actor, classId);
    return readCards(db, classId, gradingPeriodId);
  });

/**
 * Generates the report cards of a class for a period (US-52): one PDF per student and one for
 * the class, archived in the bucket under content/report_card. Refused while a grade of the
 * period is neither entered nor marked absent. Generating again replaces the files.
 */
export async function generateReportCards(
  school: SchoolContext,
  actor: Actor,
  classId: string,
  gradingPeriodId: string,
  correlationId: string,
): Promise<ReportCardList> {
  const prepared = await withTenant(school, async (db) => {
    const target = await readableClass(db, actor, classId);
    await assertYearWritable(db, target.schoolYearId);
    const computed = await computeClass(db, target);
    const averages = buildPeriodAverages(computed, gradingPeriodId);
    if (averages.assessmentCount === 0)
      throw new AppError('NO_ASSESSMENT', 409, 'The period has no assessment for this class');
    if (averages.missingGradeCount > 0)
      throw new AppError('GRADES_MISSING', 409, 'Grades of the period are not all entered', {
        missingGradeCount: averages.missingGradeCount,
      });
    const profile = await db.query<{
      brand_color: string | null;
      logo_key: string | null;
      year_label: string;
    }>(
      `SELECT p.brand_color, a.object_key AS logo_key,
              (SELECT label FROM school_years WHERE school_year_id = $1) AS year_label
         FROM school_profile p
         LEFT JOIN attachments a ON a.attachment_id = p.logo_attachment_id AND a.is_active`,
      [target.schoolYearId],
    );
    const attendance = await attendanceTotals(
      db,
      averages.students.map((student) => student.enrollmentId),
      averages.period.startsOn,
      averages.period.endsOn,
    );
    const previous = await db.query<{ attachment_id: string }>(
      `SELECT r.attachment_id FROM report_cards r
         JOIN enrollments e ON e.enrollment_id = r.enrollment_id
        WHERE e.class_id = $1 AND r.grading_period_id = $2
        UNION ALL
       SELECT attachment_id FROM report_card_batches
        WHERE class_id = $1 AND grading_period_id = $2`,
      [classId, gradingPeriodId],
    );
    return {
      averages,
      attendance,
      profile: profile.rows[0],
      previous: previous.rows.map((row) => row.attachment_id),
    };
  });
  const { averages, attendance, profile } = prepared;
  const logo = profile?.logo_key
    ? await storage()
        .get(profile.logo_key)
        .catch(() => null)
    : null;
  const scaleMax = averages.scaleMax === null ? null : Number(averages.scaleMax);
  const cards = averages.students.map((student) => {
    const totals = attendance.get(student.enrollmentId);
    const data: ReportCardData = {
      schoolName: school.name,
      logo,
      accent: profile?.brand_color ?? '#1f2933',
      yearLabel: profile?.year_label ?? '',
      periodName: averages.period.name,
      className: averages.className,
      studentName: student.studentName,
      registrationNumber: student.registrationNumber,
      scaleMax,
      subjects: averages.subjects.map((subject) => ({
        name: subject.name,
        coefficient: subject.coefficient,
        average: student.subjects[subject.subjectId] ?? null,
        classAverage: subject.classAverage,
        appreciation: student.appreciations[subject.subjectId] ?? null,
      })),
      average: student.average,
      classAverage: averages.classAverage,
      rank: student.rank,
      classSize: averages.students.length,
      mention: student.mention,
      isOnHonorRoll: student.isOnHonorRoll,
      absenceCount: totals?.absenceCount ?? 0,
      unexcusedCount: totals?.unexcusedCount ?? 0,
      lateCount: totals?.lateCount ?? 0,
    };
    return { student, data };
  });

  // The files first, each under its own key; the rows follow in one transaction.
  const stored: { enrollmentId: string; attachmentId: string; index: number }[] = [];
  for (const [index, card] of cards.entries()) {
    const file = await uploadFile(
      school,
      actor,
      {
        dataClass: 'content',
        entity: 'report_card',
        entityId: card.student.enrollmentId,
        originalName: `bulletin-${card.student.registrationNumber}.pdf`,
        content: await renderReportCards([card.data]),
      },
      correlationId,
    );
    stored.push({
      enrollmentId: card.student.enrollmentId,
      attachmentId: file.attachmentId,
      index,
    });
  }
  const batch = await uploadFile(
    school,
    actor,
    {
      dataClass: 'content',
      entity: 'report_card',
      entityId: classId,
      originalName: 'bulletins-classe.pdf',
      content: await renderReportCards(cards.map((card) => card.data)),
    },
    correlationId,
  );
  const list = await withTenant(school, async (db) => {
    for (const item of stored) {
      const student = cards[item.index]?.student;
      await db.query(
        `INSERT INTO report_cards (enrollment_id, grading_period_id, attachment_id,
           general_average, class_rank, class_size, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (enrollment_id, grading_period_id) DO UPDATE SET
           attachment_id = EXCLUDED.attachment_id, general_average = EXCLUDED.general_average,
           class_rank = EXCLUDED.class_rank, class_size = EXCLUDED.class_size,
           status = 'GENERATED', sent_at = NULL, generated_at = now(),
           updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [
          item.enrollmentId,
          gradingPeriodId,
          item.attachmentId,
          student?.average ?? null,
          student?.rank ?? null,
          cards.length,
          actor.userId,
        ],
      );
    }
    await db.query(
      `INSERT INTO report_card_batches (class_id, grading_period_id, attachment_id, card_count,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (class_id, grading_period_id) DO UPDATE SET
         attachment_id = EXCLUDED.attachment_id, card_count = EXCLUDED.card_count,
         updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [classId, gradingPeriodId, batch.attachmentId, cards.length, actor.userId],
    );
    await record(db, {
      action: 'CREATE',
      entity: 'report_cards',
      entityId: classId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Report cards of a class generated for a period',
      afterState: { gradingPeriodId, cardCount: cards.length },
      correlationId,
    });
    return readCards(db, classId, gradingPeriodId);
  });
  // The files replaced leave the bucket; a failure here costs an orphan object, nothing else.
  for (const attachmentId of prepared.previous)
    await removeFile(school, actor, attachmentId, correlationId).catch((error: unknown) =>
      logger.error({ err: error, attachmentId }, 'Former report card not withdrawn'),
    );
  return list;
}

export interface SendResult {
  dryRun: boolean;
  /** Cards generated and not sent yet. */
  cardCount: number;
  queued: number;
  excludedCount: number;
  cost: number;
  balance: number;
  currencyCode: string;
}

/**
 * Tells the main guardian of each student that the report card is available (US-52), by the
 * REPORT_CARD_READY message of the school. A dry run gives the cost; a card is told once.
 */
export async function sendReportCards(
  school: SchoolContext,
  actor: Actor,
  input: { classId: string; gradingPeriodId: string; channel: Channel; dryRun: boolean },
  correlationId: string,
): Promise<SendResult> {
  const pending = await withTenant(school, async (db) => {
    const target = await readableClass(db, actor, input.classId);
    await assertYearWritable(db, target.schoolYearId);
    const rows = await db.query<{
      report_card_id: string;
      first_name: string;
      phone: string | null;
      period_name: string;
    }>(
      `SELECT r.report_card_id, st.first_name, g.phone_e164 AS phone, p.name AS period_name
         FROM report_cards r
         JOIN grading_periods p ON p.grading_period_id = r.grading_period_id
         JOIN enrollments e ON e.enrollment_id = r.enrollment_id
         JOIN students st ON st.student_id = e.student_id
         LEFT JOIN student_guardians sg
           ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
         LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id AND g.is_active
        WHERE e.class_id = $1 AND r.grading_period_id = $2 AND r.status = 'GENERATED'
          AND e.status = 'ACTIVE'
        ORDER BY r.report_card_id`,
      [input.classId, input.gradingPeriodId],
    );
    return rows.rows;
  });
  const reachable = pending.filter((row) => row.phone);
  const result: SendResult = {
    dryRun: input.dryRun,
    cardCount: pending.length,
    queued: 0,
    excludedCount: pending.length - reachable.length,
    cost: 0,
    balance: 0,
    currencyCode: school.currencyCode,
  };
  if (reachable.length === 0) return result;
  const sent = await queueMessages(
    school,
    actor,
    {
      channel: input.channel,
      templateCode: 'REPORT_CARD_READY',
      recipients: reachable.map((row) => ({
        phone: row.phone ?? '',
        variables: { student_first_name: row.first_name, period_name: row.period_name },
      })),
      dryRun: input.dryRun,
    },
    correlationId,
  );
  const left = new Set(sent.excluded.map((item) => item.index));
  const told = reachable.filter((_row, index) => !left.has(index));
  result.queued = input.dryRun ? told.length : sent.queued;
  result.excludedCount += sent.excluded.length;
  result.cost = sent.cost;
  result.balance = sent.balance;
  result.currencyCode = sent.currencyCode;
  if (input.dryRun) return result;
  await withTenant(school, async (db) => {
    await db.query(
      `UPDATE report_cards SET status = 'SENT', sent_at = now(), updated_at = now(),
              updated_by = $2
        WHERE report_card_id = ANY($1::uuid[])`,
      [told.map((row) => row.report_card_id), actor.userId],
    );
    await record(db, {
      action: 'STATUS_CHANGE',
      entity: 'report_cards',
      entityId: input.classId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Guardians told that the report cards are available',
      afterState: {
        gradingPeriodId: input.gradingPeriodId,
        channel: input.channel,
        sentCount: told.length,
      },
      correlationId,
    });
  });
  return result;
}
