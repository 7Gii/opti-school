import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'SVA:DIRECTOR';
const ACCOUNTANT = 'SVA:ACCOUNTANT';
const TEACHER = 'SVA:TEACHER';
const DRIVER = 'SVA:DRIVER';

type Line = {
  feeTypeId: string;
  name: string;
  category: string;
  expectedAmount: string;
  remainingAmount: string;
  paidAmount: string;
};

const subscribe = (name: string, body: object): Promise<Reply> =>
  h.call('POST', '/subscriptions', ACCOUNTANT, { enrollmentId: h.id(name), ...body });

const dues = async (name: string): Promise<Line[]> =>
  (await h.call('GET', `/enrollments/${h.id(name)}/dues`, ACCOUNTANT)).body.lines as Line[];

const serviceLine = async (name: string, category: string): Promise<Line | undefined> =>
  (await dues(name)).find((line) => line.category === category);

async function auditText(entities: string[]): Promise<string[]> {
  const rows = await h.db('SVA', (db) =>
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
  await h.open('SVA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'DRIVER'], ['CANTEEN', 'TRANSPORT']);
  await h.open('SVB', ['DIRECTOR'], []);
  await h.structure('SVA', ['CP A', 'CP B']);
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620000301');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620000302');
  await h.student(ACCOUNTANT, 'Cheick', 'CP B', '+224620000303');
});

afterAll(async () => {
  await h.stop();
});

describe('TP-50 canteen and daycare: tariffs, subscriptions, check-ins, payment (US-38, US-39)', () => {
  it('keeps the canteen to who has the module and the right', async () => {
    const off = await h.call('GET', `/canteen/settings?yearId=${h.id('year')}`, 'SVB:DIRECTOR');
    expect(off.body.code).toBe('MODULE_DISABLED');
    expect((await h.call('GET', `/canteen/settings?yearId=${h.id('year')}`, TEACHER)).status).toBe(
      403,
    );
  });

  it('sets the categories, the classes and the daycare brackets of the year', async () => {
    const created = await h.call('POST', '/canteen/categories', ACCOUNTANT, {
      yearId: h.id('year'),
      name: 'Primaire',
      dayAmount: '5000',
      weekAmount: '20000',
      monthAmount: '70000',
    });
    expect(created.status).toBe(201);
    const category = (created.body.categories as { canteenCategoryId: string }[])[0];
    h.ids.category = category?.canteenCategoryId ?? '';
    const twice = await h.call('POST', '/canteen/categories', ACCOUNTANT, {
      yearId: h.id('year'),
      name: 'primaire',
      dayAmount: '1',
      weekAmount: '1',
      monthAmount: '1',
    });
    expect(twice.body.code).toBe('CANTEEN_CATEGORY_EXISTS');
    const assigned = await h.call('PUT', '/canteen/classes', ACCOUNTANT, {
      yearId: h.id('year'),
      assignments: [{ classId: h.id('class:CP A'), canteenCategoryId: h.id('category') }],
    });
    expect(
      (assigned.body.classes as { className: string; canteenCategoryId: string | null }[]).map(
        (row) => [row.className, row.canteenCategoryId],
      ),
    ).toEqual([
      ['CP A', h.id('category')],
      ['CP B', null],
    ]);
    const brackets = await h.call('PUT', '/daycare/brackets', ACCOUNTANT, {
      yearId: h.id('year'),
      brackets: [
        { pickedUpBefore: '18:00', amount: '3000' },
        { pickedUpBefore: '17:00', amount: '2000' },
      ],
    });
    expect(brackets.body.brackets).toEqual([
      { pickedUpBefore: '17:00', amount: '2000.00' },
      { pickedUpBefore: '18:00', amount: '3000.00' },
    ]);
  });

  it('subscribes at the price of the category of the class, one subscription at a time', async () => {
    expect(
      (await subscribe('Cheick', { service: 'CANTEEN', formula: 'MONTH', startsOn: '2026-10-01' }))
        .body.code,
    ).toBe('CANTEEN_CATEGORY_MISSING');
    expect(
      (await subscribe('Awa', { service: 'CANTEEN', formula: 'YEAR', startsOn: '2026-10-01' })).body
        .code,
    ).toBe('SUBSCRIPTION_FORMULA_INVALID');
    expect(
      (await subscribe('Awa', { service: 'CANTEEN', formula: 'MONTH', startsOn: '2025-10-01' }))
        .body.code,
    ).toBe('SUBSCRIPTION_OUT_OF_YEAR');
    const monthly = await subscribe('Awa', {
      service: 'CANTEEN',
      formula: 'MONTH',
      startsOn: '2026-10-01',
    });
    expect(monthly.status).toBe(201);
    expect(monthly.body).toMatchObject({ unitAmount: '70000.00', canteenCategoryName: 'Primaire' });
    h.ids.monthly = monthly.body.serviceSubscriptionId as string;
    expect(
      (await subscribe('Awa', { service: 'CANTEEN', formula: 'DAY', startsOn: '2026-11-01' })).body
        .code,
    ).toBe('SUBSCRIPTION_OVERLAP');
    expect(
      (
        await h.call('POST', '/subscriptions', TEACHER, {
          enrollmentId: h.id('Binta'),
          service: 'CANTEEN',
          formula: 'DAY',
          startsOn: '2026-10-01',
        })
      ).status,
    ).toBe(403);
    // A later price never changes what was agreed.
    await h.call('PATCH', `/canteen/categories/${h.id('category')}`, ACCOUNTANT, {
      monthAmount: '90000',
    });
    const daily = await subscribe('Binta', {
      service: 'CANTEEN',
      formula: 'DAY',
      startsOn: '2026-10-01',
    });
    expect(daily.body).toMatchObject({ unitAmount: '5000.00' });
    // Awa owes October and November at least: two months started at the price agreed.
    const line = await serviceLine('Awa', 'CANTEEN');
    expect(Number(line?.expectedAmount)).toBeGreaterThanOrEqual(140000);
    expect(Number(line?.expectedAmount) % 70000).toBe(0);
    expect(line?.name).toBe('Cantine');
  });

  it('points the canteen of a day: a day present is owed by a subscription by the day', async () => {
    const point = (date: string, marks: object[]) =>
      h.call('PUT', '/canteen/checkins', ACCOUNTANT, { date, marks });
    await point('2026-10-05', [
      { enrollmentId: h.id('Binta'), isPresent: true },
      { enrollmentId: h.id('Awa'), isPresent: true },
    ]);
    await point('2026-10-06', [{ enrollmentId: h.id('Binta'), isPresent: true }]);
    await point('2026-10-07', [{ enrollmentId: h.id('Binta'), isPresent: false }]);
    expect((await serviceLine('Binta', 'CANTEEN'))?.expectedAmount).toBe('10000.00');
    expect(
      (await point('2099-01-05', [{ enrollmentId: h.id('Binta'), isPresent: true }])).body.code,
    ).toBe('CHECKIN_IN_FUTURE');
    expect(
      (await point('2026-10-05', [{ enrollmentId: h.id('Cheick'), isPresent: true }])).body.code,
    ).toBe('SERVICE_NOT_SUBSCRIBED');
    const day = await h.call('POST', '/canteen/day/query', ACCOUNTANT, {
      yearId: h.id('year'),
      service: 'CANTEEN',
      date: '2026-10-05',
    });
    expect(
      (day.body.rows as { studentName: string; isPresent: boolean | null }[]).map((row) => [
        row.studentName,
        row.isPresent,
      ]),
    ).toEqual([
      ['Awa Testeur', true],
      ['Binta Testeur', true],
    ]);
  });

  it('prices each day of daycare by the time the child was picked up', async () => {
    expect(
      (await subscribe('Cheick', { service: 'DAYCARE', formula: 'DAY', startsOn: '2026-10-01' }))
        .status,
    ).toBe(201);
    await h.call('PUT', '/daycare/checkins', ACCOUNTANT, {
      date: '2026-10-05',
      marks: [{ enrollmentId: h.id('Cheick'), pickedUpAt: '16:30' }],
    });
    await h.call('PUT', '/daycare/checkins', ACCOUNTANT, {
      date: '2026-10-06',
      marks: [{ enrollmentId: h.id('Cheick'), pickedUpAt: '17:30' }],
    });
    expect((await serviceLine('Cheick', 'DAYCARE'))?.expectedAmount).toBe('5000.00');
    // A new schedule never reprices a day already pointed.
    await h.call('PUT', '/daycare/brackets', ACCOUNTANT, {
      yearId: h.id('year'),
      brackets: [{ pickedUpBefore: '19:00', amount: '9000' }],
    });
    expect((await serviceLine('Cheick', 'DAYCARE'))?.expectedAmount).toBe('5000.00');
  });

  it('collects a service with the quick payment, never above what it owes', async () => {
    const line = await serviceLine('Binta', 'CANTEEN');
    h.ids.canteenFee = line?.feeTypeId ?? '';
    const above = await h.call('POST', '/payments', ACCOUNTANT, {
      enrollmentId: h.id('Binta'),
      items: [{ feeTypeId: h.id('canteenFee'), amount: '15000' }],
    });
    expect(above.body.code).toBe('PAYMENT_ABOVE_DUE');
    const paid = await h.call('POST', '/payments', ACCOUNTANT, {
      enrollmentId: h.id('Binta'),
      items: [{ feeTypeId: h.id('canteenFee'), amount: '5000' }],
      method: 'CASH',
    });
    expect(paid.status).toBe(201);
    expect(paid.body.lines).toEqual([
      { feeTypeId: h.id('canteenFee'), name: 'Cantine', amount: '5000.00' },
    ]);
    await h.call('POST', '/payments/validate', ACCOUNTANT, { ids: [paid.body.paymentId] });
    expect(await serviceLine('Binta', 'CANTEEN')).toMatchObject({
      paidAmount: '5000.00',
      remainingAmount: '5000.00',
    });
    // The grid of the classes never sees the fee types of the services.
    const types = await h.call(
      'GET',
      `/fee-types?yearId=${h.id('year')}&includeInactive=true`,
      DIRECTOR,
    );
    expect(types.body.items).toEqual([]);
    const grid = await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, DIRECTOR, {
      items: [{ feeTypeId: h.id('canteenFee'), amount: '1000' }],
    });
    expect(grid.body.code).toBe('FEE_TYPE_UNKNOWN');
  });

  it('never takes back a day or a period already paid', async () => {
    const absent = await h.call('PUT', '/canteen/checkins', ACCOUNTANT, {
      date: '2026-10-05',
      marks: [{ enrollmentId: h.id('Binta'), isPresent: false }],
    });
    expect(absent.status).toBe(200);
    const both = await h.call('PUT', '/canteen/checkins', ACCOUNTANT, {
      date: '2026-10-06',
      marks: [{ enrollmentId: h.id('Binta'), isPresent: false }],
    });
    expect(both.body.code).toBe('SERVICE_ALREADY_PAID');
    expect((await serviceLine('Binta', 'CANTEEN'))?.expectedAmount).toBe('5000.00');
  });

  it('ends a subscription with a reason and follows it period by period', async () => {
    const path = `/subscriptions/${h.id('monthly')}/end`;
    expect((await h.call('POST', path, ACCOUNTANT, { endsOn: '2026-10-31' })).status).toBe(400);
    const ended = await h.call('POST', path, ACCOUNTANT, {
      endsOn: '2026-10-31',
      reason: 'Repas a la maison',
    });
    expect(ended.body).toMatchObject({ endsOn: '2026-10-31', endReason: 'Repas a la maison' });
    expect(
      (await h.call('POST', path, ACCOUNTANT, { endsOn: '2026-11-30', reason: 'Encore' })).body
        .code,
    ).toBe('SUBSCRIPTION_ENDED');
    const follow = await h.call('GET', `/subscriptions/${h.id('monthly')}/follow-up`, ACCOUNTANT);
    expect(follow.body).toMatchObject({ owedAmount: '70000.00', paidAmount: '0.00' });
    expect(follow.body.periods).toEqual([
      {
        startsOn: '2026-10-01',
        endsOn: '2026-10-31',
        kind: 'PERIOD',
        amount: '70000.00',
        paidAmount: '0.00',
        situation: 'UNPAID',
      },
    ]);
    const listed = await h.call('POST', '/subscriptions/query', ACCOUNTANT, {
      yearId: h.id('year'),
      service: 'CANTEEN',
      search: 'binta',
    });
    expect(listed.body.total).toBe(1);
  });
});

describe('TP-51 reports of the parents (US-40)', () => {
  it('shows a report on the check-in of the days it covers, an allergy on every day', async () => {
    const report = (body: object) =>
      h.call('POST', '/parent-reports', ACCOUNTANT, {
        yearId: h.id('year'),
        studentId: h.id('student:Binta'),
        channel: 'WHATSAPP',
        ...body,
      });
    expect(
      (
        await report({
          kind: 'CANTEEN_ABSENCE',
          startsOn: '2026-10-08',
          note: 'Malade, reste a la maison',
        })
      ).status,
    ).toBe(201);
    const allergy = await report({ kind: 'ALLERGY', startsOn: '2026-10-01', note: 'Arachides' });
    h.ids.allergy = allergy.body.parentReportId as string;
    const kinds = async (date: string) =>
      (
        (
          await h.call('POST', '/canteen/day/query', ACCOUNTANT, {
            yearId: h.id('year'),
            service: 'CANTEEN',
            date,
          })
        ).body.rows as { studentName: string; reports: { kind: string }[] }[]
      )
        .find((row) => row.studentName === 'Binta Testeur')
        ?.reports.map((item) => item.kind);
    expect(await kinds('2026-10-08')).toEqual(['CANTEEN_ABSENCE', 'ALLERGY']);
    expect(await kinds('2026-10-09')).toEqual(['ALLERGY']);
    const closed = await h.call('POST', `/parent-reports/${h.id('allergy')}/close`, ACCOUNTANT, {
      yearId: h.id('year'),
      reason: 'Erreur de saisie',
    });
    expect(closed.body).toMatchObject({ isActive: false, closeReason: 'Erreur de saisie' });
    expect(await kinds('2026-10-09')).toEqual([]);
    expect(
      (await h.call('POST', '/parent-reports/query', TEACHER, { yearId: h.id('year') })).status,
    ).toBe(403);
    for (const text of await auditText(['parent_reports']))
      expect(text).not.toMatch(/Arachides|Malade|ALLERGY/);
  });
});

describe('TP-52 fleet, routes, zones, bus subscriptions, fuel and maintenance (US-41, US-42)', () => {
  it('adds a bus with a driver of role DRIVER, under a plate of its own', async () => {
    const bus = (body: object) =>
      h.call('POST', '/buses', ACCOUNTANT, {
        name: 'Bus 1',
        registrationPlate: 'rc-1234-a',
        capacity: 30,
        ...body,
      });
    expect((await bus({ driverUserId: h.userIds[TEACHER] })).body.code).toBe('BUS_DRIVER_INVALID');
    const created = await bus({ driverUserId: h.userIds[DRIVER], mileageKm: 1000 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      registrationPlate: 'RC-1234-A',
      driverName: 'DRIVER SVA',
    });
    h.ids.bus = created.body.busId as string;
    expect((await bus({ registrationPlate: 'RC-1234-A' })).body.code).toBe('BUS_PLATE_TAKEN');
    expect((await h.call('GET', '/buses', TEACHER)).status).toBe(403);
  });

  it('sets the zones and a route with its stops, then subscribes by the route or the zone', async () => {
    const zones = await h.call('POST', '/bus-zones', ACCOUNTANT, {
      yearId: h.id('year'),
      name: 'Zone A',
      monthAmount: '50000',
      quarterAmount: '140000',
      yearAmount: '400000',
    });
    h.ids.zone = (zones.body.items as { busZoneId: string }[])[0]?.busZoneId ?? '';
    const route = await h.call('POST', '/bus-routes', ACCOUNTANT, {
      yearId: h.id('year'),
      busId: h.id('bus'),
      name: 'Ligne Nord',
      monthlyAmount: '60000',
      morningDepartsAt: '06:30',
      stops: [
        { name: 'Marche', morningAt: '06:45', busZoneId: h.id('zone') },
        { name: 'Carrefour', morningAt: '07:00' },
      ],
    });
    const created = (
      route.body.items as { busRouteId: string; stops: { busStopId: string; name: string }[] }[]
    )[0];
    h.ids.route = created?.busRouteId ?? '';
    h.ids.zoneStop = created?.stops.find((stop) => stop.name === 'Marche')?.busStopId ?? '';
    h.ids.plainStop = created?.stops.find((stop) => stop.name === 'Carrefour')?.busStopId ?? '';
    const byRoute = await subscribe('Awa', {
      service: 'TRANSPORT',
      formula: 'MONTH',
      startsOn: '2026-10-01',
      busRouteId: h.id('route'),
      busStopId: h.id('plainStop'),
    });
    expect(byRoute.body).toMatchObject({ unitAmount: '60000.00', busRouteName: 'Ligne Nord' });
    expect(
      (
        await subscribe('Binta', {
          service: 'TRANSPORT',
          formula: 'QUARTER',
          startsOn: '2026-10-01',
          busRouteId: h.id('route'),
          busStopId: h.id('plainStop'),
        })
      ).body.code,
    ).toBe('BUS_ZONE_REQUIRED');
    const byZone = await subscribe('Binta', {
      service: 'TRANSPORT',
      formula: 'QUARTER',
      startsOn: '2026-10-01',
      busRouteId: h.id('route'),
      busStopId: h.id('zoneStop'),
    });
    expect(byZone.body).toMatchObject({ unitAmount: '140000.00', busZoneName: 'Zone A' });
    // The first quarter, October to December, has started.
    expect(await serviceLine('Binta', 'TRANSPORT')).toMatchObject({
      name: 'Transport scolaire',
      expectedAmount: '140000.00',
    });
  });

  it('shows a driver the routes it drives and the students to pick up, nothing else', async () => {
    const mine = await h.call('GET', `/transport/my-routes?yearId=${h.id('year')}`, DRIVER);
    const route = (mine.body.items as { name: string; riders: { studentName: string }[] }[])[0];
    expect(route?.name).toBe('Ligne Nord');
    expect(route?.riders.map((rider) => rider.studentName)).toEqual([
      'Awa Testeur',
      'Binta Testeur',
    ]);
    expect(JSON.stringify(mine.body)).not.toMatch(/62000|amount"?:\s*"1/);
    expect((await h.call('GET', '/buses', DRIVER)).status).toBe(403);
    // Neither the subscribers of the school nor their payments, nor every route and its fees.
    const subscribers = await h.call('POST', '/subscriptions/query', DRIVER, {
      yearId: h.id('year'),
      service: 'TRANSPORT',
    });
    expect(subscribers.status).toBe(403);
    expect((await h.call('GET', `/bus-routes?yearId=${h.id('year')}`, DRIVER)).status).toBe(403);
  });

  it('follows fuel and maintenance, moves the mileage forward, cancels with a reason', async () => {
    const fuel = await h.call('POST', `/buses/${h.id('bus')}/fuel`, ACCOUNTANT, {
      occurredOn: '2026-10-10',
      liters: '60.5',
      amount: '700000',
      mileageKm: 1500,
    });
    expect(fuel.status).toBe(201);
    await h.call('POST', `/buses/${h.id('bus')}/maintenance`, ACCOUNTANT, {
      occurredOn: '2026-10-12',
      description: 'Vidange et filtres',
      amount: '350000',
      garage: 'Garage Central',
    });
    const logs = (await h.call('GET', `/buses/${h.id('bus')}/logs`, ACCOUNTANT)).body.items as {
      fleetLogId: string;
      kind: string;
    }[];
    expect(logs.map((log) => log.kind)).toEqual(['MAINTENANCE', 'FUEL']);
    const bus = (await h.call('GET', '/buses', ACCOUNTANT)).body.items as { mileageKm: number }[];
    expect(bus[0]?.mileageKm).toBe(1500);
    expect(
      (
        await h.call('POST', `/buses/${h.id('bus')}/fuel`, ACCOUNTANT, {
          occurredOn: '2099-01-01',
          liters: '10',
          amount: '1',
        })
      ).status,
    ).toBe(400);
    const fuelId = logs.find((log) => log.kind === 'FUEL')?.fleetLogId ?? '';
    expect((await h.call('POST', `/fuel-logs/${fuelId}/cancel`, ACCOUNTANT, {})).status).toBe(400);
    expect(
      (
        await h.call('POST', `/fuel-logs/${fuelId}/cancel`, ACCOUNTANT, {
          reason: 'Saisie en double',
        })
      ).body,
    ).toMatchObject({ busId: h.id('bus') });
  });

  it('copies the zones and the routes of a year into the next one', async () => {
    const next = await h.call('POST', '/years', DIRECTOR, {
      label: '2027-2028',
      startsOn: '2027-10-01',
      endsOn: '2028-07-15',
    });
    const copied = await h.call('POST', '/transport/copy-tariffs', ACCOUNTANT, {
      fromYearId: h.id('year'),
      toYearId: next.body.schoolYearId,
    });
    expect(copied.body).toEqual({ zones: 1, routes: 1 });
    const routes = await h.call(
      'GET',
      `/bus-routes?yearId=${String(next.body.schoolYearId)}`,
      ACCOUNTANT,
    );
    const route = (
      routes.body.items as {
        monthlyAmount: string;
        stops: { name: string; busZoneName: string | null }[];
      }[]
    )[0];
    expect(route?.monthlyAmount).toBe('60000.00');
    expect(route?.stops).toMatchObject([
      { name: 'Marche', busZoneName: 'Zone A' },
      { name: 'Carrefour', busZoneName: null },
    ]);
    const again = await h.call('POST', '/transport/copy-tariffs', ACCOUNTANT, {
      fromYearId: h.id('year'),
      toYearId: next.body.schoolYearId,
    });
    expect(again.body).toEqual({ zones: 0, routes: 0 });
  });

  it('writes no name, note or phone of a student in the audit log of the services', async () => {
    const texts = await auditText([
      'service_subscriptions',
      'canteen_checkins',
      'daycare_checkins',
      'buses',
      'bus_routes',
    ]);
    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) expect(text).not.toMatch(/Awa|Binta|Cheick|Testeur|62000/);
  });
});
