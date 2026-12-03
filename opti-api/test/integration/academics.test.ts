import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'ACAA:DIRECTOR';
const ACCOUNTANT = 'ACAA:ACCOUNTANT';
const TEACHER = 'ACAA:TEACHER';
const OTHER = 'ACAA:Second';

type Section = {
  sectionId: string;
  sectionCode: string;
  rules: Record<string, string | null> | null;
  periods: {
    gradingPeriodId: string;
    rank: number;
    name: string;
    weight: string;
    startsOn: string;
    endsOn: string;
    status: string;
  }[];
  isLocked: boolean;
};
type Student = {
  enrollmentId: string;
  subjects: Record<string, number | null>;
  average: number | null;
  rank: number | null;
  mention: string | null;
};

const primary = (sections: Section[]): Section =>
  sections.find((section) => section.sectionCode === 'PRIMARY') as Section;
async function grading(who = DIRECTOR): Promise<Section[]> {
  const reply = await h.call('GET', `/grading/settings?yearId=${h.id('year')}`, who);
  expect(reply.status).toBe(200);
  return reply.body.sections as Section[];
}
async function subject(name: string): Promise<string> {
  const created = await h.call('POST', '/subjects', DIRECTOR, { name });
  expect(created.status).toBe(201);
  h.ids[`subject:${name}`] = created.body.subjectId as string;
  return h.ids[`subject:${name}`] ?? '';
}
async function assessment(who: string, body: object): Promise<string> {
  const created = await h.call('POST', '/assessments', who, {
    classId: h.id('class:CP A'),
    gradingPeriodId: h.id('period:1'),
    heldOn: '2026-11-10',
    ...body,
  });
  expect(created.status).toBe(201);
  return created.body.assessmentId as string;
}
// A line without a grade yet has no version; a grade already saved is sent with its own.
const graded = (name: string, value: string, version: string | null = null) => ({
  enrollmentId: h.id(name),
  status: 'GRADED',
  value,
  version,
});
type SheetLine = { enrollmentId: string; status: string; value: string; version: string | null };
async function sheetLine(assessmentId: string, name: string): Promise<SheetLine> {
  const sheet = await h.call('GET', `/assessments/${assessmentId}/grades`, TEACHER);
  expect(sheet.status).toBe(200);
  const lines = sheet.body.lines as SheetLine[];
  return lines.find((line) => line.enrollmentId === h.id(name)) as SheetLine;
}
async function averages(who = DIRECTOR) {
  const reply = await h.call(
    'GET',
    `/classes/${h.id('class:CP A')}/averages?periodId=${h.id('period:1')}`,
    who,
  );
  expect(reply.status).toBe(200);
  return reply.body as unknown as {
    students: Student[];
    classAverage: number;
    missingGradeCount: number;
    assessmentCount: number;
  };
}
const of = (students: Student[], name: string): Student =>
  students.find((student) => student.enrollmentId === h.id(name)) as Student;

beforeAll(async () => {
  await h.start();
  await h.open('ACAA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['ACADEMICS']);
  await h.account('ACAA', 'TEACHER', 'Second');
  await h.open('ACAB', ['DIRECTOR'], ['ACADEMICS']);
  await h.open('ACAC', ['DIRECTOR']);
  await h.structure('ACAA', ['CP A', 'CP B']);
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620000101');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620000102');
  await h.student(ACCOUNTANT, 'Cire', 'CP A', '+224620000103');
});
afterAll(() => h.stop());

describe('TP-36 grading rules of a year', () => {
  it('refuses the academics to a school without the module', async () => {
    const reply = await h.call('GET', `/subjects`, 'ACAC:DIRECTOR');
    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe('MODULE_DISABLED');
  });

  it('applies the proposed rules once, with periods that share the year', async () => {
    expect(primary(await grading()).rules).toBeNull();
    const refused = await h.call('POST', '/grading/settings/propose', TEACHER, {
      yearId: h.id('year'),
    });
    expect(refused.status).toBe(403);
    const applied = await h.call('POST', '/grading/settings/propose', DIRECTOR, {
      yearId: h.id('year'),
    });
    expect(applied.status).toBe(200);
    const section = primary(applied.body.sections as Section[]);
    expect(section.rules).toMatchObject({
      scaleKind: 'NUMERIC',
      scaleMax: '10.00',
      homeworkWeight: '40.00',
      examWeight: '60.00',
      passThreshold: '5.00',
      conditionalThreshold: '4.50',
    });
    expect(section.periods.map((period) => period.name)).toEqual([
      'Trimestre 1',
      'Trimestre 2',
      'Trimestre 3',
    ]);
    expect(section.periods[0]?.startsOn).toBe('2026-10-01');
    expect(section.periods[2]?.endsOn).toBe('2027-07-15');
    const sections = applied.body.sections as Section[];
    expect(
      sections.find((item) => item.sectionCode === 'MIDDLE_SCHOOL')?.periods.map((p) => p.weight),
    ).toEqual(['1.00', '1.00', '2.00']);
    expect(sections.find((item) => item.sectionCode === 'HIGH_SCHOOL')?.periods).toHaveLength(2);
    expect(sections.find((item) => item.sectionCode === 'KINDERGARTEN')?.rules?.scaleKind).toBe(
      'APPRECIATION',
    );
    h.ids['period:1'] = section.periods[0]?.gradingPeriodId ?? '';
    h.ids['period:2'] = section.periods[1]?.gradingPeriodId ?? '';
  });

  it('lets the school change its rules, keeps the history and refuses broken periods', async () => {
    const section = primary(await grading());
    const body = {
      yearId: h.id('year'),
      sectionId: section.sectionId,
      ...section.rules,
      scaleMax: '20',
      passThreshold: '10',
      conditionalThreshold: '9',
      periods: section.periods.map(({ rank, name, weight, startsOn, endsOn }) => ({
        rank,
        name,
        weight,
        startsOn,
        endsOn,
      })),
    };
    const changed = await h.call('PUT', '/grading/settings', DIRECTOR, body);
    expect(changed.status).toBe(200);
    expect(primary(changed.body.sections as Section[]).rules?.scaleMax).toBe('20.00');
    // The proposal does not come back over the choice of the school.
    await h.call('POST', '/grading/settings/propose', DIRECTOR, { yearId: h.id('year') });
    expect(primary(await grading()).rules?.passThreshold).toBe('10.00');
    const overlapping = await h.call('PUT', '/grading/settings', DIRECTOR, {
      ...body,
      periods: body.periods.map((period, index) =>
        index === 1 ? { ...period, startsOn: body.periods[0]?.endsOn } : period,
      ),
    });
    expect(overlapping.status).toBe(400);
    expect(overlapping.body.code).toBe('PERIOD_DATES_INVALID');
    const unbalanced = await h.call('PUT', '/grading/settings', DIRECTOR, {
      ...body,
      homeworkWeight: '50',
    });
    expect(unbalanced.status).toBe(400);
    const history = await h.db('ACAA', (db) =>
      db.query<{ before_state: { rules: { scaleMax: string } } }>(
        `SELECT before_state FROM audit_logs
          WHERE entity = 'grading_settings' AND action = 'CONFIG_PUBLISH' AND entity_id = $1
          ORDER BY created_at`,
        [section.sectionId],
      ),
    );
    expect(history.rows[0]?.before_state.rules.scaleMax).toBe('10.00');
  });

  it('sets the subjects and the coefficients of classes', async () => {
    const maths = await subject('Maths');
    const french = await subject('Français');
    const twice = await h.call('POST', '/subjects', DIRECTOR, { name: 'maths' });
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('SUBJECT_EXISTS');
    const set = await h.call('PUT', '/class-subjects', DIRECTOR, {
      classIds: [h.id('class:CP A'), h.id('class:CP B')],
      items: [
        { subjectId: maths, coefficient: '3' },
        { subjectId: french, coefficient: '1' },
      ],
    });
    expect(set.status).toBe(204);
    const listed = await h.call('GET', `/classes/${h.id('class:CP B')}/subjects`, DIRECTOR);
    expect(listed.body.items).toMatchObject([
      { name: 'Français', coefficient: '1.00' },
      { name: 'Maths', coefficient: '3.00' },
    ]);
    const refused = await h.call('PUT', '/class-subjects', ACCOUNTANT, {
      classIds: [h.id('class:CP A')],
      items: [],
    });
    expect(refused.status).toBe(403);
  });
});

describe('TP-37 teachers of a class and subject', () => {
  it('gives a teacher its classes and subjects, and nothing else', async () => {
    const unknown = await h.call('PUT', `/teachers/${h.userIds[TEACHER]}/assignments`, DIRECTOR, {
      yearId: h.id('year'),
      items: [{ classId: h.id('class:CP A'), subjectId: h.id('year') }],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('CLASS_SUBJECT_UNKNOWN');
    const notTeacher = await h.call(
      'PUT',
      `/teachers/${h.userIds[ACCOUNTANT]}/assignments`,
      DIRECTOR,
      { yearId: h.id('year'), items: [] },
    );
    expect(notTeacher.body.code).toBe('TEACHER_UNKNOWN');
    const set = await h.call('PUT', `/teachers/${h.userIds[TEACHER]}/assignments`, DIRECTOR, {
      yearId: h.id('year'),
      items: [{ classId: h.id('class:CP A'), subjectId: h.id('subject:Maths') }],
    });
    expect(set.status).toBe(200);
    expect(set.body.assignments).toMatchObject([{ className: 'CP A', subjectName: 'Maths' }]);
    const teachers = await h.call('GET', `/teachers?yearId=${h.id('year')}`, DIRECTOR);
    expect(teachers.body.items).toHaveLength(2);
    expect((await h.call('GET', `/teachers?yearId=${h.id('year')}`, TEACHER)).status).toBe(403);
  });

  it('narrows a teacher to the classes taught, and leaves the accountant every class', async () => {
    const mine = await h.call('GET', `/academics/classes?yearId=${h.id('year')}`, TEACHER);
    expect((mine.body.items as { className: string }[]).map((item) => item.className)).toEqual([
      'CP A',
    ]);
    const none = await h.call('GET', `/academics/classes?yearId=${h.id('year')}`, OTHER);
    expect(none.body.items).toEqual([]);
    const all = await h.call('GET', `/academics/classes?yearId=${h.id('year')}`, ACCOUNTANT);
    expect(all.body.items).toHaveLength(2);
    const foreign = await h.call('GET', `/classes/${h.id('class:CP B')}/subjects`, TEACHER);
    expect(foreign.status).toBe(403);
  });
});

describe('TP-38 assessments and grades', () => {
  it('lets a teacher assess its subject only, inside the period', async () => {
    h.ids.homework = await assessment(TEACHER, {
      subjectId: h.id('subject:Maths'),
      kind: 'HOMEWORK',
      title: 'Devoir 1',
      scaleMax: '10',
    });
    h.ids.composition = await assessment(TEACHER, {
      subjectId: h.id('subject:Maths'),
      kind: 'COMPOSITION',
      title: 'Composition 1',
    });
    const body = {
      classId: h.id('class:CP A'),
      gradingPeriodId: h.id('period:1'),
      kind: 'HOMEWORK',
      title: 'Dictée',
      heldOn: '2026-11-12',
    };
    const notMine = await h.call('POST', '/assessments', TEACHER, {
      ...body,
      subjectId: h.id('subject:Français'),
    });
    expect(notMine.status).toBe(403);
    const stranger = await h.call('POST', '/assessments', OTHER, {
      ...body,
      subjectId: h.id('subject:Maths'),
    });
    expect(stranger.status).toBe(403);
    const late = await h.call('POST', '/assessments', DIRECTOR, {
      ...body,
      subjectId: h.id('subject:Français'),
      heldOn: '2027-06-01',
    });
    expect(late.body.code).toBe('ASSESSMENT_DATE_OUT_OF_PERIOD');
    h.ids.dictation = await assessment(DIRECTOR, {
      subjectId: h.id('subject:Français'),
      kind: 'HOMEWORK',
      title: 'Dictée',
    });
    const listed = await h.call(
      'GET',
      `/assessments?classId=${h.id('class:CP A')}&periodId=${h.id('period:1')}`,
      TEACHER,
    );
    expect(listed.body.items).toHaveLength(3);
    expect(
      (listed.body.items as { scaleMax: string }[]).map((item) => item.scaleMax).sort(),
    ).toEqual(['10.00', '20.00', '20.00']);
  });

  it('keeps a grade inside the scale, and absent or exempt apart from zero', async () => {
    const above = await h.call('PUT', `/assessments/${h.id('homework')}/grades`, TEACHER, {
      items: [graded('Awa', '10.5')],
    });
    expect(above.status).toBe(400);
    expect(above.body.code).toBe('GRADE_OUT_OF_SCALE');
    const empty = await h.call('PUT', `/assessments/${h.id('homework')}/grades`, TEACHER, {
      items: [{ enrollmentId: h.id('Awa'), status: 'GRADED', version: null }],
    });
    expect(empty.body.code).toBe('GRADE_OUT_OF_SCALE');
    const saved = await h.call('PUT', `/assessments/${h.id('homework')}/grades`, TEACHER, {
      items: [
        graded('Awa', '8'),
        { enrollmentId: h.id('Binta'), status: 'ABSENT', version: null },
        { enrollmentId: h.id('Cire'), status: 'ABSENT_EXCUSED', version: null },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.assessment).toMatchObject({ gradedCount: 3, studentCount: 3 });
    const lines = saved.body.lines as { enrollmentId: string; status: string; value: string }[];
    expect(lines.find((line) => line.enrollmentId === h.id('Binta'))).toMatchObject({
      status: 'ABSENT',
      value: null,
    });
    // Only two of the three students have their composition entered.
    await h.call('PUT', `/assessments/${h.id('composition')}/grades`, TEACHER, {
      items: [graded('Awa', '12'), graded('Binta', '15')],
    });
    const forbidden = await h.call('PUT', `/assessments/${h.id('dictation')}/grades`, TEACHER, {
      items: [graded('Awa', '10')],
    });
    expect(forbidden.status).toBe(403);
    // The director corrects, and the audit says so without any grade.
    const corrected = await h.call('PUT', `/assessments/${h.id('dictation')}/grades`, DIRECTOR, {
      items: [graded('Awa', '10'), graded('Binta', '14'), graded('Cire', '6')],
    });
    expect(corrected.status).toBe(200);
    const audit = await h.db('ACAA', (db) =>
      db.query<{ description: string; after_state: object }>(
        `SELECT description, after_state FROM audit_logs
          WHERE entity = 'grades' AND entity_id = $1`,
        [h.id('dictation')],
      ),
    );
    expect(audit.rows[0]?.description).toContain('corrected by the direction');
    expect(audit.rows[0]?.after_state).toEqual({ gradeCount: 3, isCorrection: true });
  });

  it('never overwrites a grade changed by someone else since the sheet was read', async () => {
    const homework = h.id('homework');
    const read = await sheetLine(homework, 'Awa');
    expect(read.version).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect((await sheetLine(homework, 'Binta')).version).not.toBeNull();
    // The director corrects Awa while the teacher still has the sheet it read before.
    const corrected = await h.call('PUT', `/assessments/${homework}/grades`, DIRECTOR, {
      items: [graded('Awa', '9', read.version)],
    });
    expect(corrected.status).toBe(200);
    const late = await h.call('PUT', `/assessments/${homework}/grades`, TEACHER, {
      items: [graded('Awa', '7', read.version)],
    });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('GRADES_STALE');
    // A line believed empty but graded meanwhile is refused the same way.
    const blind = await h.call('PUT', `/assessments/${homework}/grades`, TEACHER, {
      items: [graded('Awa', '7')],
    });
    expect(blind.body.code).toBe('GRADES_STALE');
    const kept = await sheetLine(homework, 'Awa');
    expect(kept.value).toBe('9.00');
    expect(kept.version).not.toBe(read.version);
    // Nothing of a refused save is written, even the lines that were up to date.
    const mixed = await h.call('PUT', `/assessments/${homework}/grades`, TEACHER, {
      items: [
        graded('Awa', '7', read.version),
        { enrollmentId: h.id('Binta'), status: 'EXEMPT', version: kept.version },
      ],
    });
    expect(mixed.body.code).toBe('GRADES_STALE');
    expect((await sheetLine(homework, 'Binta')).status).toBe('ABSENT');
    const twice = await h.call('PUT', `/assessments/${homework}/grades`, TEACHER, {
      items: [graded('Awa', '7', kept.version), graded('Awa', '6', kept.version)],
    });
    expect(twice.status).toBe(400);
    // With the version read again, the teacher puts Awa back to 8.
    const again = await h.call('PUT', `/assessments/${homework}/grades`, TEACHER, {
      items: [graded('Awa', '8', kept.version)],
    });
    expect(again.status).toBe(200);
    expect((await sheetLine(homework, 'Awa')).value).toBe('8.00');
  });

  it('keeps the weight of an assessment within its bounds', async () => {
    const heavy = await h.call('POST', '/assessments', TEACHER, {
      classId: h.id('class:CP A'),
      gradingPeriodId: h.id('period:1'),
      subjectId: h.id('subject:Maths'),
      kind: 'HOMEWORK',
      title: 'Devoir lourd',
      heldOn: '2026-11-10',
      weight: '11',
    });
    expect(heavy.status).toBe(400);
    expect(heavy.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('TP-39 averages, ranks and outcome', () => {
  it('computes the averages of the period from what is entered', async () => {
    const result = await averages(TEACHER);
    expect(result.assessmentCount).toBe(3);
    expect(result.missingGradeCount).toBe(1);
    const maths = h.id('subject:Maths');
    const french = h.id('subject:Français');
    // Awa: homework 8/10 gives 16, composition 12: 16 x 40 % + 12 x 60 % = 13.6.
    const awa = of(result.students, 'Awa');
    expect(awa.subjects[maths]).toBe(13.6);
    expect(awa.subjects[french]).toBe(10);
    // Maths weighs 3, French 1.
    expect(awa.average).toBe(12.7);
    // Binta: absent at the homework (0), composition 15: 9 in maths.
    const binta = of(result.students, 'Binta');
    expect(binta.subjects[maths]).toBe(9);
    expect(binta.average).toBe(10.25);
    // Cire: excused at the homework, no composition entered: no maths average, French alone.
    const cire = of(result.students, 'Cire');
    expect(cire.subjects[maths]).toBeNull();
    expect(cire.average).toBe(6);
    expect([awa.rank, binta.rank, cire.rank]).toEqual([1, 2, 3]);
    expect([awa.mention, binta.mention, cire.mention]).toEqual([
      'FAIRLY_GOOD',
      'PASSABLE',
      'INSUFFICIENT',
    ]);
    expect(result.classAverage).toBe(9.65);
  });

  it('freezes a closed period and the rules, until the director reopens it', async () => {
    expect(
      (await h.call('POST', `/grading/periods/${h.id('period:1')}/close`, TEACHER)).status,
    ).toBe(403);
    const closed = await h.call('POST', `/grading/periods/${h.id('period:1')}/close`, DIRECTOR);
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('CLOSED');
    const frozen = await h.call('PUT', `/assessments/${h.id('composition')}/grades`, TEACHER, {
      items: [graded('Cire', '9')],
    });
    expect(frozen.status).toBe(409);
    expect(frozen.body.code).toBe('PERIOD_CLOSED');
    const director = await h.call('PUT', `/assessments/${h.id('composition')}/grades`, DIRECTOR, {
      items: [graded('Cire', '9')],
    });
    expect(director.body.code).toBe('PERIOD_CLOSED');
    const section = primary(await grading());
    expect(section.isLocked).toBe(true);
    const locked = await h.call('PUT', '/class-subjects', DIRECTOR, {
      classIds: [h.id('class:CP A')],
      items: [{ subjectId: h.id('subject:Maths'), coefficient: '5' }],
    });
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('GRADING_LOCKED');
    const silent = await h.call(
      'POST',
      `/grading/periods/${h.id('period:1')}/reopen`,
      DIRECTOR,
      {},
    );
    expect(silent.status).toBe(400);
    const reopened = await h.call('POST', `/grading/periods/${h.id('period:1')}/reopen`, DIRECTOR, {
      reason: 'Composition de rattrapage',
    });
    expect(reopened.body.status).toBe('OPEN');
    const entered = await h.call('PUT', `/assessments/${h.id('composition')}/grades`, TEACHER, {
      items: [graded('Cire', '9')],
    });
    expect(entered.status).toBe(200);
    expect((await averages()).missingGradeCount).toBe(0);
  });

  it('decides the year from the average, the exam and the council', async () => {
    const path = `/classes/${h.id('class:CP A')}/annual-results`;
    const first = (await h.call('GET', path, DIRECTOR)).body as unknown as {
      isFinal: boolean;
      students: {
        enrollmentId: string;
        annualAverage: number;
        computedDecision: string;
        decision: string;
        rank: number;
      }[];
    };
    expect(first.isFinal).toBe(false);
    const line = (name: string) =>
      first.students.find((student) => student.enrollmentId === h.id(name));
    expect(line('Awa')).toMatchObject({ annualAverage: 12.7, decision: 'PASS', rank: 1 });
    // Cire: maths 9 (composition alone), French 6: (27 + 6) / 4 = 8.25, under 9.
    expect(line('Cire')).toMatchObject({ annualAverage: 8.25, decision: 'REPEAT' });
    const noReason = await h.call('PUT', `/enrollments/${h.id('Cire')}/annual-result`, DIRECTOR, {
      examOutcome: null,
      councilDecision: 'CONDITIONAL_PASS',
    });
    expect(noReason.status).toBe(400);
    expect(noReason.body.code).toBe('REASON_REQUIRED');
    const exam = await h.call('PUT', `/enrollments/${h.id('Awa')}/annual-result`, DIRECTOR, {
      examOutcome: 'FAILED',
      councilDecision: null,
    });
    expect(exam.status).toBe(204);
    const council = await h.call('PUT', `/enrollments/${h.id('Cire')}/annual-result`, DIRECTOR, {
      examOutcome: null,
      councilDecision: 'CONDITIONAL_PASS',
      reason: 'Progrès au dernier trimestre',
    });
    expect(council.status).toBe(204);
    expect(
      (
        await h.call('PUT', `/enrollments/${h.id('Awa')}/annual-result`, TEACHER, {
          examOutcome: null,
          councilDecision: null,
        })
      ).status,
    ).toBe(403);
    const after = (await h.call('GET', path, DIRECTOR)).body.students as {
      enrollmentId: string;
      decision: string;
      computedDecision: string;
    }[];
    expect(after.find((s) => s.enrollmentId === h.id('Awa'))).toMatchObject({
      computedDecision: 'PASS',
      decision: 'REPEAT',
    });
    expect(after.find((s) => s.enrollmentId === h.id('Cire'))?.decision).toBe('CONDITIONAL_PASS');
  });

  it('keeps the classes of a school away from another school', async () => {
    const reply = await h.call(
      'GET',
      `/classes/${h.id('class:CP A')}/annual-results`,
      'ACAB:DIRECTOR',
    );
    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe('CLASS_UNKNOWN');
    const sheet = await h.call('GET', `/assessments/${h.id('homework')}/grades`, 'ACAB:DIRECTOR');
    expect(sheet.status).toBe(404);
  });
});
