import { rm } from 'node:fs/promises';
import { createServer, type Server as TcpServer } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { resetBreakers } from '../../src/common/storage/breaker.js';
import { setRate, topUp } from '../../src/modules/messaging/credit.service.js';
import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'SCOA:DIRECTOR';
const ACCOUNTANT = 'SCOA:ACCOUNTANT';
const TEACHER = 'SCOA:TEACHER';
const OTHER = 'SCOA:Second';
const operator = { userId: SYSTEM_ACTOR_ID, correlationId: 'test' };
let clamd: TcpServer;

/** Stands in for clamd: every stream is clean. */
function fakeClamd(): TcpServer {
  return createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).subarray(-4).equals(Buffer.alloc(4))) socket.end('stream: OK\0');
    });
  }).listen(3399, '127.0.0.1');
}
const today = new Date().toISOString().slice(0, 10);

type Line = { enrollmentId: string; attendanceMarkId: string | null; status: string | null };
const messages = async (): Promise<
  { body: string; recipient_phone: string; template_code: string }[]
> =>
  (
    await h.db('SCOA', (db) =>
      db.query<{ body: string; recipient_phone: string; template_code: string }>(
        'SELECT body, recipient_phone, template_code FROM message_logs ORDER BY created_at, recipient_phone',
      ),
    )
  ).rows;
const school = () => {
  const found = h.schools.SCOA;
  if (!found) throw new Error('School missing');
  return found;
};
// Every line is entered once here: none has a version yet.
const graded = (name: string, value: string) => ({
  enrollmentId: h.id(name),
  status: 'GRADED',
  value,
  version: null,
});
const cards = () => ({ classId: h.id('class:CP A'), periodId: h.id('period:1') });

beforeAll(async () => {
  await h.start();
  await rm('./storage-test', { recursive: true, force: true });
  resetBreakers();
  clamd = fakeClamd();
  await h.open('SCOA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['ACADEMICS']);
  await h.account('SCOA', 'TEACHER', 'Second');
  await h.structure('SCOA', ['CP A', 'CP B']);
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION');
  await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, ACCOUNTANT, {
    items: [{ feeTypeId: h.id('fee:Tranche 1'), amount: '500000' }],
  });
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620400001');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620400002');
  await h.student(ACCOUNTANT, 'Cire', 'CP A', '+224620400003');
  for (const name of ['Awa', 'Binta'])
    await h.call('POST', '/waivers', DIRECTOR, { kind: 'SCHOLARSHIP', enrollmentId: h.id(name) });
  const applied = await h.call('POST', '/grading/settings/propose', DIRECTOR, {
    yearId: h.id('year'),
  });
  const sections = applied.body.sections as {
    sectionCode: string;
    periods: { gradingPeriodId: string }[];
  }[];
  h.ids['period:1'] =
    sections.find((section) => section.sectionCode === 'PRIMARY')?.periods[0]?.gradingPeriodId ??
    '';
  const subject = await h.call('POST', '/subjects', DIRECTOR, { name: 'Maths' });
  h.ids.maths = subject.body.subjectId as string;
  await h.call('PUT', '/class-subjects', DIRECTOR, {
    classIds: [h.id('class:CP A')],
    items: [{ subjectId: h.id('maths'), coefficient: '1' }],
  });
  await h.call('PUT', `/teachers/${h.userIds[TEACHER]}/assignments`, DIRECTOR, {
    yearId: h.id('year'),
    items: [{ classId: h.id('class:CP A'), subjectId: h.id('maths') }],
  });
  await setRate({ countryCode: 'GN', channel: 'SMS', unitPrice: 250 }, operator);
});
afterAll(async () => {
  await h.stop();
  await new Promise<void>((resolve) => clamd.close(() => resolve()));
  await rm('./storage-test', { recursive: true, force: true });
});

describe('TP-41 roll call, excuses and absence alert', () => {
  const session = { heldOn: today, halfDay: 'MORNING' };

  it('opens the roll call of a class taught, once per half day, never in the future', async () => {
    const body = { classId: h.id('class:CP A'), ...session };
    expect((await h.call('POST', '/attendance/sessions', OTHER, body)).status).toBe(403);
    const future = await h.call('POST', '/attendance/sessions', TEACHER, {
      ...body,
      heldOn: '2027-07-01',
    });
    expect(future.body.code).toBe('ATTENDANCE_DATE_INVALID');
    const opened = await h.call('POST', '/attendance/sessions', TEACHER, body);
    expect(opened.status).toBe(200);
    expect(opened.body.lines).toHaveLength(3);
    expect((opened.body.lines as Line[]).every((line) => line.status === null)).toBe(true);
    const again = await h.call('POST', '/attendance/sessions', DIRECTOR, body);
    expect(again.body.attendanceSessionId).toBe(opened.body.attendanceSessionId);
    h.ids.session = opened.body.attendanceSessionId as string;
  });

  it('keeps the roll call when the alert cannot leave, and alerts once when it can', async () => {
    const settings = { absenceAlertEnabled: true, absenceAlertChannel: 'SMS' };
    expect((await h.call('PUT', '/attendance/settings', TEACHER, settings)).status).toBe(403);
    expect((await h.call('PUT', '/attendance/settings', DIRECTOR, settings)).body).toEqual(
      settings,
    );
    const items = [
      { enrollmentId: h.id('Awa'), status: 'PRESENT' },
      { enrollmentId: h.id('Binta'), status: 'ABSENT' },
      { enrollmentId: h.id('Cire'), status: 'LATE' },
    ];
    const path = `/attendance/sessions/${h.id('session')}/marks`;
    expect((await h.call('PUT', path, OTHER, { items })).status).toBe(403);
    const blocked = await h.call('PUT', path, TEACHER, { items });
    expect(blocked.status).toBe(200);
    expect(blocked.body.alerts).toEqual({ queued: 0, blockedBy: 'CREDIT_INSUFFICIENT' });
    const lines = blocked.body.lines as Line[];
    expect(lines.find((line) => line.enrollmentId === h.id('Binta'))?.status).toBe('ABSENT');
    h.ids.mark = lines.find((line) => line.enrollmentId === h.id('Binta'))?.attendanceMarkId ?? '';
    await topUp(school().schoolId, { amount: 5000, reference: 'PAY-SCO-1' }, operator);
    const alerted = await h.call('PUT', path, TEACHER, { items });
    expect(alerted.body.alerts).toEqual({ queued: 1, blockedBy: null });
    const logged = await messages();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      recipient_phone: '+224620400002',
      template_code: 'ABSENCE_ALERT',
    });
    expect(logged[0]?.body).toContain('Binta');
    expect(logged[0]?.body).not.toContain('Testeur');
    const twice = await h.call('PUT', path, TEACHER, { items });
    expect(twice.body.alerts).toEqual({ queued: 0, blockedBy: null });
    expect(await messages()).toHaveLength(1);
  });

  it('excuses an absence with a reason, by the office only', async () => {
    const path = `/attendance/marks/${h.id('mark')}`;
    const excuse = { isExcused: true, reason: 'Certificat médical' };
    expect((await h.call('PATCH', path, TEACHER, excuse)).status).toBe(403);
    expect((await h.call('PATCH', path, ACCOUNTANT, { isExcused: true })).status).toBe(400);
    expect((await h.call('PATCH', path, ACCOUNTANT, excuse)).status).toBe(204);
  });

  it('counts absences and lateness by student, inside the classes one may read', async () => {
    const body = { yearId: h.id('year') };
    const stats = await h.call('POST', '/attendance/stats/query', DIRECTOR, body);
    expect(stats.status).toBe(200);
    const items = stats.body.items as (Record<string, number> & { enrollmentId: string })[];
    expect(items.find((item) => item.enrollmentId === h.id('Binta'))).toMatchObject({
      halfDayCount: 1,
      absenceCount: 1,
      unexcusedCount: 0,
      lateCount: 0,
      presenceRate: 0,
    });
    expect(items.find((item) => item.enrollmentId === h.id('Cire'))).toMatchObject({
      lateCount: 1,
      presenceRate: 100,
    });
    expect(stats.body.totals).toMatchObject({ halfDayCount: 3, absenceCount: 1, lateCount: 1 });
    const none = await h.call('POST', '/attendance/stats/query', OTHER, body);
    expect(none.body.items).toEqual([]);
  });
});

describe('TP-40 report cards', () => {
  it('waits for every grade of the period', async () => {
    const empty = await h.call('POST', '/report-cards/generate', DIRECTOR, cards());
    expect(empty.status).toBe(409);
    expect(empty.body.code).toBe('NO_ASSESSMENT');
    const created = await h.call('POST', '/assessments', TEACHER, {
      classId: h.id('class:CP A'),
      gradingPeriodId: h.id('period:1'),
      subjectId: h.id('maths'),
      kind: 'COMPOSITION',
      title: 'Composition 1',
      heldOn: '2026-11-10',
    });
    h.ids.composition = created.body.assessmentId as string;
    await h.call('PUT', `/assessments/${h.id('composition')}/grades`, TEACHER, {
      items: [graded('Awa', '8'), graded('Binta', '4.6')],
    });
    const missing = await h.call('POST', '/report-cards/generate', DIRECTOR, cards());
    expect(missing.body.code).toBe('GRADES_MISSING');
    await h.call('PUT', `/assessments/${h.id('composition')}/grades`, TEACHER, {
      items: [graded('Cire', '3')],
    });
  });

  it('generates one PDF per student and one for the class, kept in the bucket', async () => {
    expect((await h.call('POST', '/report-cards/generate', TEACHER, cards())).status).toBe(403);
    const made = await h.call('POST', '/report-cards/generate', DIRECTOR, cards());
    expect(made.status).toBe(200);
    const items = made.body.items as { attachmentId: string; status: string }[];
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.status === 'GENERATED' && item.attachmentId)).toBe(true);
    expect(made.body.batchAttachmentId).toBeTruthy();
    const files = await h.db('SCOA', (db) =>
      db.query<{ object_key: string; content_type: string }>(
        `SELECT object_key, content_type FROM attachments WHERE entity = 'report_card' AND is_active`,
      ),
    );
    expect(files.rows).toHaveLength(4);
    expect(files.rows.every((row) => row.object_key.includes('/content/report_card/'))).toBe(true);
    expect(files.rows.every((row) => row.content_type === 'application/pdf')).toBe(true);
    const link = `/files/${items[0]?.attachmentId}/download-url`;
    expect((await h.call('GET', link, TEACHER)).status).toBe(200);
    expect((await h.call('GET', link, OTHER)).status).toBe(403);
    // Generating again replaces the files instead of piling them up.
    await h.call('POST', '/report-cards/generate', DIRECTOR, cards());
    const after = await h.db('SCOA', (db) =>
      db.query(`SELECT 1 FROM attachments WHERE entity = 'report_card' AND is_active`),
    );
    expect(after.rowCount).toBe(4);
    const listed = await h.call(
      'GET',
      `/report-cards?classId=${h.id('class:CP A')}&periodId=${h.id('period:1')}`,
      TEACHER,
    );
    expect(listed.body.items).toHaveLength(3);
  });

  it('tells the guardians once, after an estimate', async () => {
    const body = { ...cards(), channel: 'SMS' };
    const estimate = await h.call('POST', '/report-cards/send', DIRECTOR, {
      ...body,
      dryRun: true,
    });
    expect(estimate.body).toMatchObject({ dryRun: true, cardCount: 3, queued: 3, cost: 750 });
    expect(await messages()).toHaveLength(1);
    const sent = await h.call('POST', '/report-cards/send', DIRECTOR, body);
    expect(sent.body).toMatchObject({ dryRun: false, queued: 3, cost: 750 });
    const logged = (await messages()).filter((item) => item.template_code === 'REPORT_CARD_READY');
    expect(logged).toHaveLength(3);
    expect(logged[0]?.body).toContain('Trimestre 1');
    const again = await h.call('POST', '/report-cards/send', DIRECTOR, body);
    expect(again.body).toMatchObject({ cardCount: 0, queued: 0 });
  });
});

describe('TP-42 re-enrollment and conditional passes', () => {
  const proposal = (name: string) =>
    h.call(
      'GET',
      `/reenrollment/${h.id(`student:${name}`)}/proposal?yearId=${h.id('next')}`,
      ACCOUNTANT,
    );

  it('prepares the next year', async () => {
    // Step 7.4: the grading periods of the year are closed before the year itself.
    const blocked = await h.call('POST', `/years/${h.id('year')}/close`, DIRECTOR, {
      reason: 'Fin de l annee',
    });
    expect(blocked.body.code).toBe('SCHOOL_YEAR_CLOSE_BLOCKED');
    const sections = (await h.call('GET', `/grading/settings?yearId=${h.id('year')}`, DIRECTOR))
      .body.sections as { periods: { gradingPeriodId: string; status: string }[] }[];
    for (const period of sections.flatMap((section) => section.periods))
      if (period.status === 'OPEN')
        await h.call('POST', `/grading/periods/${period.gradingPeriodId}/close`, DIRECTOR, {});
    const closed = await h.call('POST', `/years/${h.id('year')}/close`, DIRECTOR, {
      reason: 'Fin de l annee',
    });
    expect(closed.status).toBe(200);
    const year = await h.call('POST', '/years', DIRECTOR, {
      label: '2027-2028',
      startsOn: '2027-10-01',
      endsOn: '2028-07-15',
    });
    h.ids.next = year.body.schoolYearId as string;
    const levels = (
      await h.call('POST', '/levels', DIRECTOR, { sectionId: h.id('section'), name: 'CE1' })
    ).body.items as { levels: { levelId: string; name: string }[] }[];
    const level = (name: string): string =>
      levels.flatMap((section) => section.levels).find((item) => item.name === name)?.levelId ?? '';
    for (const [name, levelName] of [
      ['CE1 A', 'CE1'],
      ['CP Z', 'CP'],
    ] as const) {
      const created = await h.call('POST', '/classes', DIRECTOR, {
        schoolYearId: h.id('next'),
        levelId: level(levelName),
        name,
      });
      h.ids[`next:${name}`] = created.body.classId as string;
    }
  });

  it('finds the students of the school by name, never through the URL', async () => {
    const body = { yearId: h.id('next'), search: 'Testeur' };
    expect((await h.call('POST', '/reenrollment/search', TEACHER, body)).status).toBe(403);
    const found = await h.call('POST', '/reenrollment/search', ACCOUNTANT, body);
    expect(found.body.items).toHaveLength(3);
    expect((found.body.items as unknown[])[0]).toMatchObject({
      lastClassName: 'CP A',
      lastYearLabel: '2026-2027',
      isEnrolled: false,
    });
  });

  it('proposes the next level with what the school knows of the student', async () => {
    const awa = (await proposal('Awa')).body;
    expect(awa).toMatchObject({
      level: 'RECOMMENDED',
      reasons: [],
      yearCount: 1,
      unpaidAmount: '0.00',
      isConditionalPass: false,
      nextLevel: { levelName: 'CE1' },
      classes: [{ className: 'CE1 A' }],
    });
    expect(awa.last).toMatchObject({ annualAverage: 8, decision: 'PASS', className: 'CP A' });
    expect(awa.history).toMatchObject([
      { yearLabel: '2026-2027', annualAverage: 8, scaleMax: '10.00', presenceRate: 100 },
    ]);
    const binta = (await proposal('Binta')).body;
    expect(binta).toMatchObject({ level: 'RECOMMENDED', isConditionalPass: true });
    expect(binta.last).toMatchObject({
      decision: 'CONDITIONAL_PASS',
      attendance: { absenceCount: 1, unexcusedCount: 0 },
    });
    const cire = (await proposal('Cire')).body;
    expect(cire).toMatchObject({
      level: 'NOT_RECOMMENDED',
      reasons: ['DECISION_REPEAT', 'UNPAID'],
      unpaidAmount: '500000.00',
      nextLevel: { levelName: 'CP' },
      classes: [{ className: 'CP Z' }],
    });
  });

  it('takes a student back once a year, and flags the conditional pass', async () => {
    const body = { studentId: h.id('student:Awa'), classId: h.id('next:CE1 A') };
    expect((await h.call('POST', '/enrollments', TEACHER, body)).status).toBe(403);
    const closedYear = await h.call('POST', '/enrollments', ACCOUNTANT, {
      ...body,
      classId: h.id('class:CP B'),
    });
    expect(closedYear.body.code).toBe('SCHOOL_YEAR_CLOSED');
    const done = await h.call('POST', '/enrollments', ACCOUNTANT, body);
    expect(done.status).toBe(201);
    const twice = await h.call('POST', '/enrollments', ACCOUNTANT, body);
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('ALREADY_ENROLLED');
    const binta = await h.call('POST', '/enrollments', ACCOUNTANT, {
      studentId: h.id('student:Binta'),
      classId: h.id('next:CE1 A'),
      isConditionalPass: true,
    });
    expect(binta.status).toBe(201);
    expect((await proposal('Awa')).body.isEnrolled).toBe(true);
    const kinds = await h.db('SCOA', (db) =>
      db.query<{ kind: string }>('SELECT kind FROM enrollments WHERE school_year_id = $1', [
        h.id('next'),
      ]),
    );
    expect(kinds.rows.map((row) => row.kind)).toEqual(['RETURNING', 'RETURNING']);
  });

  it('lists the conditional passes with what they missed', async () => {
    const listed = await h.call('POST', '/conditional-passes/query', ACCOUNTANT, {
      yearId: h.id('next'),
    });
    expect(listed.body).toMatchObject({
      total: 1,
      enrollmentCount: 2,
      onTrackCount: 0,
      girlCount: 1,
      boyCount: 0,
      classCount: 1,
      lowestAverage: 4.6,
    });
    expect((listed.body.items as unknown[])[0]).toMatchObject({
      className: 'CE1 A',
      previousAverage: 4.6,
      passThreshold: '5.00',
      gap: 0.4,
      currentAverage: null,
      isOnTrack: null,
    });
  });
});
