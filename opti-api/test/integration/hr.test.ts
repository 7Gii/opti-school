import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clockStep, clockToken } from '../../src/modules/clock/clock-token.js';
import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'HRA:DIRECTOR';
const ACCOUNTANT = 'HRA:ACCOUNTANT';
const TEACHER = 'HRA:TEACHER';
const GUARD = 'HRA:GUARD';
const COOK = 'HRA:COOK';
// October 2026 lies in the year of the harness and is over: its days are entered by hand.
const MONTH = '2026-10';

type Rules = Record<string, unknown>;
type Line = { staffMemberId: string; clock: Record<string, unknown> | null; payment: Rules | null };

const hire = (firstName: string, phone: string, more: object = {}): Promise<Reply> =>
  h.call('POST', '/staff', DIRECTOR, {
    kind: 'EMPLOYEE',
    firstName,
    lastName: 'Agent',
    jobTitle: 'Agent',
    gender: 'MALE',
    phone,
    email: `staff${phone.replace(/\D/g, '')}@example.org`,
    ...more,
  });

async function rulesOf(who: string): Promise<Reply> {
  return h.call('GET', `/hr/rules?yearId=${h.id('year')}`, who);
}

async function publish(who: string, change: Rules): Promise<Reply> {
  const current = (await rulesOf(DIRECTOR)).body;
  return h.call('PUT', '/hr/rules', who, {
    yearId: h.id('year'),
    version: current.version,
    rules: { ...(current.rules as Rules), ...change },
  });
}

const enter = (name: string, workedOn: string, kind: string, time: string, more: object = {}) =>
  h.call('POST', '/clock', ACCOUNTANT, {
    staffMemberId: h.id(name),
    workedOn,
    kind,
    time,
    reason: 'Saisie du bureau',
    ...more,
  });

const history = (who: string, body: object): Promise<Reply> =>
  h.call('POST', '/clock/history/query', who, {
    yearId: h.id('year'),
    from: `${MONTH}-01`,
    to: `${MONTH}-31`,
    ...body,
  });

async function today(): Promise<string> {
  const found = await h.db('HRA', (db) =>
    db.query<{ today: string }>(
      `SELECT to_char((now() AT TIME ZONE 'Africa/Conakry')::date, 'YYYY-MM-DD') AS today`,
    ),
  );
  return found.rows[0]?.today ?? '';
}

async function auditText(entities: string[]): Promise<string[]> {
  const rows = await h.db('HRA', (db) =>
    db.query<{ text: string }>(
      `SELECT concat(description, reason, before_state::text, after_state::text) AS text
         FROM audit_logs WHERE entity = ANY($1)`,
      [entities],
    ),
  );
  return rows.rows.map((row) => row.text);
}

beforeAll(async () => {
  await h.start();
  await h.open('HRA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['STAFF', 'PAYROLL']);
  await h.account('HRA', 'NON_TEACHING_STAFF', 'GUARD');
  await h.account('HRA', 'NON_TEACHING_STAFF', 'COOK');
  await h.open('HRB', ['DIRECTOR', 'ACCOUNTANT'], ['STAFF']);
  await h.open('HRC', ['DIRECTOR'], []);
  await h.structure('HRA', ['CP A']);
});

afterAll(async () => {
  await h.stop();
});

describe('TP-46 HR rules of the year (US-34)', () => {
  it('starts from the recommended values, in observation', async () => {
    const read = await rulesOf(DIRECTOR);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ source: 'RECOMMENDED', version: 0, currencyCode: 'GNF' });
    expect((read.body.rules as Rules).mode).toBe('OBSERVATION');
    expect((await rulesOf(TEACHER)).status).toBe(403);
    // The accountant reaches the HR rules only through a mandate.
    expect((await rulesOf(ACCOUNTANT)).status).toBe(403);
    const off = await h.call('GET', `/hr/rules?yearId=${h.id('year')}`, 'HRC:DIRECTOR');
    expect(off.body.code).toBe('MODULE_DISABLED');
  });

  it('publishes a version, refuses a stale or incoherent one, and skips a change of nothing', async () => {
    const first = await publish(DIRECTOR, { mode: 'ENFORCEMENT', lateFine: '8' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ source: 'YEAR', version: 1 });
    expect((first.body.rules as Rules).lateFine).toBe('8.00');
    const stale = await h.call('PUT', '/hr/rules', DIRECTOR, {
      yearId: h.id('year'),
      version: 0,
      rules: first.body.rules,
    });
    expect(stale.body.code).toBe('HR_RULES_STALE');
    const incoherent = await publish(DIRECTOR, { lateToleranceMinutes: 40, lateMajorMinutes: 30 });
    expect(incoherent.body).toMatchObject({ code: 'HR_RULES_INVALID' });
    expect((await publish(DIRECTOR, {})).body.version).toBe(1);
  });

  it('keeps the history with date, author, before and after, and resets to the recommended values', async () => {
    const changes = await h.call('GET', `/hr/changes?yearId=${h.id('year')}`, DIRECTOR);
    expect(changes.body.items).toHaveLength(1);
    expect((changes.body.items as Rules[])[0]).toMatchObject({
      version: 1,
      isReset: false,
      changedBy: { name: 'DIRECTOR HRA' },
      changes: [
        { field: 'mode', before: 'OBSERVATION', after: 'ENFORCEMENT' },
        { field: 'lateFine', before: '5.00', after: '8.00' },
      ],
    });
    const reset = await h.call('POST', '/hr/rules/reset', DIRECTOR, {
      yearId: h.id('year'),
      version: 1,
    });
    expect(reset.body).toMatchObject({ version: 2 });
    expect((reset.body.rules as Rules).mode).toBe('OBSERVATION');
    const after = await h.call('GET', `/hr/changes?yearId=${h.id('year')}`, DIRECTOR);
    expect((after.body.items as Rules[])[0]).toMatchObject({ version: 2, isReset: true });
    await expect(
      h.db('HRA', (db) => db.query(`UPDATE hr_rule_versions SET mode = 'ENFORCEMENT'`)),
    ).rejects.toThrow(/append-only/);
    const audit = await h.db('HRA', (db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE action = 'CONFIG_PUBLISH'
                   AND entity = 'hr_rule_versions'`),
    );
    expect(audit.rowCount).toBe(2);
  });
});

describe('TP-49 mandates (US-37)', () => {
  it('lends the HR rules to the accountant for the time of the mandate', async () => {
    const granted = await h.call('POST', '/mandates', DIRECTOR, {
      userId: h.userIds[ACCOUNTANT],
      moduleCode: 'STAFF',
      level: 'READ',
      startsOn: '2026-01-01',
      reason: 'Suivi du personnel',
    });
    expect(granted.status).toBe(201);
    h.ids.mandate = granted.body.mandateId as string;
    expect((await rulesOf(ACCOUNTANT)).status).toBe(200);
    expect((await publish(ACCOUNTANT, { lateFine: '9' })).status).toBe(403);
    const listed = await h.call('GET', '/mandates', DIRECTOR);
    expect((listed.body.items as Rules[])[0]).toMatchObject({
      holderName: 'ACCOUNTANT HRA',
      grantedByName: 'DIRECTOR HRA',
      moduleCode: 'STAFF',
      level: 'READ',
      status: 'ACTIVE',
    });
    const modules = listed.body.modules as { moduleCode: string; levels: { READ: string[] } }[];
    expect(modules.map((item) => item.moduleCode)).toEqual(['STAFF']);
    expect(modules[0]?.levels.READ).toContain('HR_RULES_READ');
  });

  it('never lets a person mandate itself, nor an accountant mandate anybody', async () => {
    const self = await h.call('POST', '/mandates', DIRECTOR, {
      userId: h.userIds[DIRECTOR],
      moduleCode: 'STAFF',
      level: 'MANAGE',
      startsOn: '2026-01-01',
    });
    expect(self.body.code).toBe('MANDATE_SELF');
    const other = await h.call('POST', '/mandates', ACCOUNTANT, {
      userId: h.userIds[TEACHER],
      moduleCode: 'STAFF',
      level: 'READ',
      startsOn: '2026-01-01',
    });
    expect(other.status).toBe(403);
  });

  it('revokes with a reason, at once, and keeps the mandate in the history', async () => {
    const path = `/mandates/${h.id('mandate')}/revoke`;
    expect((await h.call('POST', path, DIRECTOR, {})).status).toBe(400);
    const revoked = await h.call('POST', path, DIRECTOR, { reason: 'Fin de mission' });
    expect(revoked.body.status).toBe('REVOKED');
    expect((await rulesOf(ACCOUNTANT)).status).toBe(403);
    const listed = await h.call('GET', '/mandates', DIRECTOR);
    expect((listed.body.items as Rules[])[0]).toMatchObject({
      status: 'REVOKED',
      revokedByName: 'DIRECTOR HRA',
      revocationReason: 'Fin de mission',
    });
    const audit = await h.db('HRA', (db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE action = 'PERMISSION_CHANGE'`),
    );
    expect(audit.rowCount).toBe(2);
  });
});

describe('TP-47 schedules of the staff (US-35)', () => {
  it('sets the days of an employee, never of a teacher, and goes back to the school hours', async () => {
    const guard = await hire('Gardien', '+224620000201', { userId: h.userIds[GUARD] });
    h.ids.guard = guard.body.staffMemberId as string;
    const teacher = await hire('Prof', '+224620000202', {
      kind: 'TEACHER',
      sectionId: h.id('section'),
    });
    h.ids.teacher = teacher.body.staffMemberId as string;
    const listed = await h.call('GET', '/hr/schedules', DIRECTOR);
    expect(listed.body.items).toEqual([
      expect.objectContaining({ staffMemberId: h.id('guard'), followsSchool: true, days: [] }),
    ]);
    const days = [1, 2, 3].map((weekday) => ({ weekday, startsAt: '07:00', endsAt: '15:00' }));
    const path = `/staff/${h.id('guard')}/schedule`;
    const set = await h.call('PUT', path, DIRECTOR, { days });
    expect(set.body).toMatchObject({ followsSchool: false });
    expect(set.body.days).toHaveLength(3);
    expect((await h.call('PUT', path, ACCOUNTANT, { days })).status).toBe(403);
    const teacherPath = `/staff/${h.id('teacher')}/schedule`;
    expect((await h.call('PUT', teacherPath, DIRECTOR, { days })).body.code).toBe(
      'STAFF_SCHEDULE_TEACHER',
    );
    const reversed = [{ weekday: 1, startsAt: '15:00', endsAt: '07:00' }];
    expect((await h.call('PUT', path, DIRECTOR, { days: reversed })).body.code).toBe(
      'STAFF_SCHEDULE_HOURS',
    );
    expect((await h.call('PUT', path, DIRECTOR, { days: [days[0], days[0]] })).status).toBe(400);
    const back = await h.call('PUT', path, DIRECTOR, { days: [] });
    expect(back.body).toMatchObject({ followsSchool: true, days: [] });
    const kept = await h.db('HRA', (db) =>
      db.query('SELECT is_active FROM staff_schedule_days WHERE staff_member_id = $1', [
        h.id('guard'),
      ]),
    );
    expect(kept.rows).toEqual([{ is_active: false }, { is_active: false }, { is_active: false }]);
  });
});

describe('TP-48 clocking by QR code or by the office (US-36)', () => {
  it('shows the QR code of the day to the office only', async () => {
    const qr = await h.call('GET', '/clock/qr', ACCOUNTANT);
    expect(qr.status).toBe(200);
    expect(qr.body.validOn).toBe(await today());
    expect(String(qr.body.url)).toContain('/clock/scan?t=');
    h.ids.token = qr.body.token as string;
    expect((await h.call('GET', '/clock/qr', TEACHER)).status).toBe(403);
  });

  it('clocks in at the first scan and out at a later one, with the session of the person', async () => {
    const cook = await hire('Cuisinier', '+224620000203', { userId: h.userIds[COOK] });
    h.ids.cook = cook.body.staffMemberId as string;
    const first = await h.call('POST', '/clock/scan', COOK, { token: h.id('token') });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ kind: 'ARRIVAL', workedOn: await today() });
    expect((await h.call('POST', '/clock/scan', COOK, { token: h.id('token') })).body.code).toBe(
      'CLOCK_TOO_SOON',
    );
    // An arrival scanned three hours ago: the next scan is the departure.
    await h.db('HRA', (db) =>
      db.query(
        `INSERT INTO clock_events (staff_member_id, worked_on, kind, occurred_at, source,
                                   created_by, updated_by)
         VALUES ($1, (now() AT TIME ZONE 'Africa/Conakry')::date, 'ARRIVAL',
                 now() - interval '3 hours', 'QR_SCAN', $2, $2)`,
        [h.id('guard'), h.userIds[GUARD]],
      ),
    );
    const out = await h.call('POST', '/clock/scan', GUARD, { token: h.id('token') });
    expect(out.body).toMatchObject({ kind: 'DEPARTURE' });
    const mine = await h.call('GET', `/clock/me?yearId=${h.id('year')}`, GUARD);
    expect(mine.body).toMatchObject({ hasStaffSheet: true, today: await today() });
    expect(mine.body.arrival).not.toBeNull();
    expect(mine.body.departure).toBe(out.body.time);
  });

  it('refuses a QR code of another school or day, and an account without a staff sheet', async () => {
    const other = await h.call('GET', '/clock/qr', 'HRB:DIRECTOR');
    expect((await h.call('POST', '/clock/scan', COOK, { token: other.body.token })).body.code).toBe(
      'CLOCK_QR_INVALID',
    );
    const old = clockToken(h.schools.HRA?.schoolId ?? '', clockStep(Date.now()) - 10);
    expect((await h.call('POST', '/clock/scan', COOK, { token: old })).body.code).toBe(
      'CLOCK_QR_EXPIRED',
    );
    expect((await h.call('POST', '/clock/scan', TEACHER, { token: h.id('token') })).body.code).toBe(
      'CLOCK_NO_STAFF_SHEET',
    );
    expect(
      (await h.call('POST', '/clock/scan', 'HRC:DIRECTOR', { token: 'x'.repeat(20) })).status,
    ).toBe(403);
  });

  it('enters and corrects a clocking by the office, with a reason kept in the history', async () => {
    h.ids.agent = (await hire('Retard', '+224620000204')).body.staffMemberId as string;
    h.ids.witness = (await hire('Temoin', '+224620000205')).body.staffMemberId as string;
    for (const day of ['05', '06', '07', '08', '09']) {
      expect((await enter('witness', `${MONTH}-${day}`, 'ARRIVAL', '08:00')).status).toBe(201);
      await enter('witness', `${MONTH}-${day}`, 'DEPARTURE', '16:00');
    }
    // Monday 5: entered late by mistake, then corrected.
    await enter('agent', `${MONTH}-05`, 'ARRIVAL', '08:45');
    const corrected = await enter('agent', `${MONTH}-05`, 'ARRIVAL', '08:05', {
      reason: 'Erreur de saisie',
    });
    expect(corrected.body).toMatchObject({ kind: 'ARRIVAL', time: '08:05' });
    await enter('agent', `${MONTH}-05`, 'DEPARTURE', '16:00');
    // Tuesday 6 late; Wednesday 7 late without clock-out; Thursday 8 and Friday 9 absent.
    await enter('agent', `${MONTH}-06`, 'ARRIVAL', '08:30');
    await enter('agent', `${MONTH}-06`, 'DEPARTURE', '16:00');
    await enter('agent', `${MONTH}-07`, 'ARRIVAL', '08:20');

    expect((await enter('agent', '2099-01-05', 'ARRIVAL', '08:00')).body.code).toBe(
      'CLOCK_IN_FUTURE',
    );
    expect((await enter('agent', `${MONTH}-06`, 'DEPARTURE', '08:00')).body.code).toBe(
      'CLOCK_ORDER_INVALID',
    );
    expect((await enter('agent', `${MONTH}-06`, 'ARRIVAL', '08:00', { reason: '' })).status).toBe(
      400,
    );
    expect(
      (
        await h.call('POST', '/clock', TEACHER, {
          staffMemberId: h.id('agent'),
          workedOn: `${MONTH}-06`,
          kind: 'ARRIVAL',
          time: '08:00',
          reason: 'Essai',
        })
      ).status,
    ).toBe(403);
    const events = await h.db('HRA', (db) =>
      db.query(
        `SELECT 1 FROM clock_events WHERE staff_member_id = $1 AND worked_on = '2026-10-05'
            AND kind = 'ARRIVAL'`,
        [h.id('agent')],
      ),
    );
    expect(events.rowCount).toBe(2);
    await expect(
      h.db('HRA', (db) => db.query(`UPDATE clock_events SET reason = 'x'`)),
    ).rejects.toThrow(/append-only/);
  });

  it('computes the history and the fines of the month under the enforced rules', async () => {
    const enforced = await publish(DIRECTOR, {
      mode: 'ENFORCEMENT',
      fineKind: 'FIXED',
      missedExitCredit: 'NONE',
      missedExitCreditPercent: null,
      missedExitFine: '2000',
      missedExitFreePerMonth: 0,
      lateToleranceMinutes: 10,
      lateMajorMinutes: 60,
      lateFine: '1000',
      lateCountBeforeSurcharge: 1,
      lateSurchargedFine: '3000',
      secondAbsenceFine: '5000',
      furtherAbsenceFine: '7000',
      isEarlyDepartureLate: false,
    });
    expect(enforced.status).toBe(200);
    const summary = await history(ACCOUNTANT, { staffMemberId: h.id('agent') });
    expect(summary.body.mode).toBe('ENFORCEMENT');
    // Late 1000, late surcharged 3000, missed clock-out 2000, second absence 5000.
    expect(summary.body.kpis).toEqual({
      clockedDays: 3,
      lateCount: 2,
      absenceCount: 2,
      missedExitCount: 1,
      fineAmount: '11000.00',
    });
    expect((summary.body.items as Rules[])[0]).toMatchObject({
      expectedDays: 5,
      excusedCount: 0,
      workedMinutes: 475 + 450,
      fineAmount: '11000.00',
    });
    const absent = await history(ACCOUNTANT, {
      staffMemberId: h.id('agent'),
      view: 'DAILY',
      situation: 'ABSENT',
    });
    expect((absent.body.items as Rules[]).map((row) => [row.date, row.fineAmount])).toEqual([
      ['2026-10-09', '5000.00'],
      ['2026-10-08', '0.00'],
    ]);
    const searched = await history(ACCOUNTANT, { search: 'retard' });
    expect((searched.body.items as Rules[]).map((row) => row.staffMemberId)).toEqual([
      h.id('agent'),
    ]);
    const monday = await history(ACCOUNTANT, {
      staffMemberId: h.id('agent'),
      view: 'DAILY',
      from: '2026-10-05',
      to: '2026-10-05',
    });
    expect((monday.body.items as Rules[])[0]).toMatchObject({
      situation: 'PRESENT',
      arrival: {
        time: '08:05',
        source: 'MANUAL',
        enteredBy: 'ACCOUNTANT HRA',
        reason: 'Erreur de saisie',
      },
    });
    const missed = await history(ACCOUNTANT, { view: 'DAILY', situation: 'MISSED_EXIT' });
    expect((missed.body.items as Rules[]).map((row) => row.date)).toEqual(['2026-10-07']);
    const teacher = await history(ACCOUNTANT, { staffMemberId: h.id('teacher') });
    expect((teacher.body.items as Rules[])[0]).toMatchObject({
      followsTimetable: true,
      absenceCount: 0,
    });
    expect((await history(TEACHER, {})).status).toBe(403);
    const long = await history(ACCOUNTANT, { from: '2025-01-01', to: '2026-10-31' });
    expect(long.body.code).toBe('CLOCK_PERIOD_INVALID');
  });

  it('hides the fines from who does not read the payroll, and audits the export', async () => {
    await h.call('POST', '/mandates', DIRECTOR, {
      userId: h.userIds[TEACHER],
      moduleCode: 'STAFF',
      level: 'READ',
      startsOn: '2026-01-01',
    });
    const read = await history(TEACHER, { staffMemberId: h.id('agent') });
    expect(read.status).toBe(200);
    expect(read.body.kpis).not.toHaveProperty('fineAmount');
    expect((read.body.items as Rules[])[0]).not.toHaveProperty('fineAmount');
    const exported = await history(ACCOUNTANT, { view: 'DAILY', export: 'CSV' });
    expect(exported.status).toBe(200);
    const audit = await h.db('HRA', (db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE action = 'EXPORT' AND entity = 'clock_events'`),
    );
    expect(audit.rowCount).toBe(1);
  });

  it('justifies an absence within the delay only, never a day worked', async () => {
    const justify = (name: string, absentOn: string) =>
      h.call('POST', '/clock/justifications', ACCOUNTANT, {
        yearId: h.id('year'),
        staffMemberId: h.id(name),
        absentOn,
        kind: 'SICK',
        note: 'Certificat medical',
      });
    expect((await justify('agent', `${MONTH}-08`)).body.code).toBe('HR_JUSTIFICATION_LATE');
    const now = await today();
    const yesterday = new Date(Date.parse(`${now}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect((await justify('agent', yesterday)).status).toBe(201);
    expect((await justify('agent', yesterday)).body.code).toBe('STAFF_ABSENCE_JUSTIFIED');
    expect((await justify('cook', now)).body.code).toBe('STAFF_WAS_PRESENT');
    expect((await justify('agent', '2099-01-05')).body.code).toBe('CLOCK_IN_FUTURE');
  });

  it('keeps the clocking of a school away from another', async () => {
    const staff = await h.call('GET', '/clock/staff', 'HRB:ACCOUNTANT');
    expect(staff.body.items).toEqual([]);
    const foreign = await h.call('POST', '/clock', 'HRB:ACCOUNTANT', {
      staffMemberId: h.id('agent'),
      workedOn: `${MONTH}-06`,
      kind: 'ARRIVAL',
      time: '08:00',
      reason: 'Essai',
    });
    expect(foreign.status).toBe(404);
  });

  it('writes no name, phone or note in the audit log of the clocking', async () => {
    const texts = await auditText([
      'clock_events',
      'staff_absence_justifications',
      'staff_schedule_days',
    ]);
    expect(texts.length).toBeGreaterThan(10);
    for (const text of texts) expect(text).not.toMatch(/Gardien|Retard|Temoin|62000|Certificat/);
  });
});

describe('TP-48 the pay takes the clocking into account (US-32, US-34)', () => {
  const pay = (more: object = {}): Promise<Reply> =>
    h.call('POST', `/payroll/${MONTH}/pay`, ACCOUNTANT, {
      yearId: h.id('year'),
      staffMemberId: h.id('agent'),
      absenceDays: 2,
      method: 'CASH',
      ...more,
    });
  const line = async (): Promise<Line | undefined> =>
    (
      (await h.call('GET', `/payroll?month=${MONTH}&yearId=${h.id('year')}`, ACCOUNTANT)).body
        .lines as Line[]
    ).find((item) => item.staffMemberId === h.id('agent'));

  it('shows the clocking of the month and retains the fines in the enforcement mode', async () => {
    await h.call('PUT', `/payroll/staff/${h.id('agent')}/salary`, ACCOUNTANT, {
      baseSalary: '2200000',
    });
    const sheet = await h.call('GET', `/payroll?month=${MONTH}&yearId=${h.id('year')}`, ACCOUNTANT);
    expect(sheet.body).toMatchObject({ workingDays: 22, hrMode: 'ENFORCEMENT' });
    expect((await line())?.clock).toEqual({
      absenceDays: 2,
      absenceCount: 2,
      lateCount: 2,
      missedExitCount: 1,
      fineAmount: '11000.00',
    });
    expect((await pay()).status).toBe(201);
    // 2 200 000 - 2 200 000 / 22 x 2 days - 11 000 of fines.
    expect((await line())?.payment).toMatchObject({
      absenceDeduction: '200000.00',
      fineDeduction: '11000.00',
      netAmount: '1989000.00',
    });
    const kept = await h.db('HRA', (db) =>
      db.query(`SELECT 1 FROM payroll_payments WHERE hr_rule_version_id IS NOT NULL`),
    );
    expect(kept.rowCount).toBe(1);
  });

  it('retains no fine in the observation mode', async () => {
    const paymentId = String((await line())?.payment?.payrollPaymentId);
    await h.call('POST', `/payroll/payments/${paymentId}/cancel`, ACCOUNTANT, {
      reason: 'Mode observation',
    });
    await publish(DIRECTOR, { mode: 'OBSERVATION' });
    expect((await pay()).status).toBe(201);
    expect((await line())?.payment).toMatchObject({
      fineDeduction: '0.00',
      netAmount: '2000000.00',
    });
  });

  it('keeps the clocking of a paid month, and pays only in the open year', async () => {
    expect((await enter('agent', `${MONTH}-14`, 'ARRIVAL', '08:00')).body.code).toBe(
      'CLOCK_MONTH_PAID',
    );
    const planned = await h.call('POST', '/years', DIRECTOR, {
      label: '2027-2028',
      startsOn: '2027-10-01',
      endsOn: '2028-07-15',
    });
    h.ids.planned = planned.body.schoolYearId as string;
    expect((await pay({ yearId: h.id('planned'), staffMemberId: h.id('witness') })).body.code).toBe(
      'SCHOOL_YEAR_NOT_OPEN',
    );
    const justified = await h.call('POST', '/clock/justifications', ACCOUNTANT, {
      yearId: h.id('planned'),
      staffMemberId: h.id('witness'),
      absentOn: await today(),
      kind: 'OTHER',
      note: 'Annee choisie',
    });
    expect(justified.body.code).toBe('SCHOOL_YEAR_NOT_OPEN');
  });

  it('never lets a person change its own clocking, schedule, salary or advances', async () => {
    const own = await hire('Comptable', '+224620000206', { userId: h.userIds[ACCOUNTANT] });
    h.ids.own = own.body.staffMemberId as string;
    expect((await enter('own', `${MONTH}-13`, 'ARRIVAL', '07:55')).body.code).toBe(
      'STAFF_SELF_CHANGE',
    );
    const salary = await h.call('PUT', `/payroll/staff/${h.id('own')}/salary`, ACCOUNTANT, {
      baseSalary: '9000000',
    });
    expect(salary.body.code).toBe('STAFF_SELF_CHANGE');
    const advance = await h.call('POST', '/salary-advances', ACCOUNTANT, {
      yearId: h.id('year'),
      staffMemberId: h.id('own'),
      amount: '1000',
      payrollMonth: MONTH,
    });
    expect(advance.body.code).toBe('STAFF_SELF_CHANGE');
    // The director sets it, as anybody else's.
    expect(
      (
        await h.call('PUT', `/payroll/staff/${h.id('own')}/salary`, DIRECTOR, {
          baseSalary: '1500000',
        })
      ).status,
    ).toBe(200);
  });
});
