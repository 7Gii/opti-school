import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from '../structure/structure-api';

const YEARS = [
  {
    schoolYearId: 'y-1',
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 2,
  },
];
const SERVICES = {
  ...DIRECTOR,
  school: {
    ...DIRECTOR.school,
    enabledModules: [...DIRECTOR.school.enabledModules, 'CANTEEN', 'TRANSPORT'],
  },
  permissions: [
    ...DIRECTOR.permissions,
    'CANTEEN_READ',
    'CANTEEN_MANAGE',
    'TRANSPORT_READ',
    'TRANSPORT_MANAGE',
  ],
};
const DRIVER = {
  ...SERVICES,
  roles: ['DRIVER'],
  permissions: ['TRANSPORT_READ'],
};
const STUDENT = {
  studentId: 'st-1',
  enrollmentId: 'e-1',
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
  guardianName: null,
  guardianPhone: null,
};
const SETTINGS = {
  schoolYearId: 'y-1',
  currencyCode: 'GNF',
  categories: [
    {
      canteenCategoryId: 'k-1',
      name: 'Primaire',
      dayAmount: '5000.00',
      weekAmount: '20000.00',
      monthAmount: '70000.00',
      isActive: true,
      classCount: 1,
    },
  ],
  classes: [
    { classId: 'c-1', className: 'CP A', canteenCategoryId: 'k-1' },
    { classId: 'c-2', className: 'CP B', canteenCategoryId: null },
  ],
  brackets: [{ pickedUpBefore: '17:00', amount: '2000.00' }],
};
const ROW = {
  enrollmentId: 'e-1',
  studentName: 'Awa Testeur',
  registrationNumber: '260001C',
  className: 'CP A',
  formula: 'DAY',
  isPresent: null,
  pickedUpAt: null,
  amount: null,
  reports: [{ parentReportId: 'r-1', kind: 'ALLERGY', channel: 'PHONE', note: 'Arachides' }],
};
const ROUTE = {
  busRouteId: 'rt-1',
  busId: 'b-1',
  busName: 'Bus 1',
  name: 'Ligne Nord',
  monthlyAmount: '60000.00',
  currencyCode: 'GNF',
  morningDepartsAt: '06:30',
  eveningDepartsAt: null,
  isActive: true,
  riderCount: 1,
  stops: [
    {
      busStopId: 's-1',
      rank: 1,
      name: 'Marche',
      morningAt: '06:45',
      eveningAt: null,
      busZoneId: null,
      busZoneName: null,
    },
  ],
};

describe('Lot 6: canteen, daycare and transport', () => {
  let calls: ApiCall[];
  const sent = (path: string, method = 'POST') =>
    calls.find((call) => call.path === path && call.method === method)?.body;

  function open() {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/canteen/settings': () => jsonReply(200, SETTINGS),
      '/canteen/categories': () => jsonReply(201, SETTINGS),
      '/daycare/brackets': () => jsonReply(200, SETTINGS),
      '/canteen/day/query': () =>
        jsonReply(200, {
          date: '2026-11-20',
          service: 'CANTEEN',
          currencyCode: 'GNF',
          rows: [ROW],
        }),
      '/canteen/checkins': () => jsonReply(200, { date: '2026-11-20', pointed: 1 }),
      '/subscriptions/query': () => jsonReply(200, { items: [], total: 0 }),
      '/subscriptions': () => jsonReply(201, {}),
      '/students/query': () =>
        jsonReply(200, {
          items: [STUDENT],
          total: 1,
          counts: { total: 1, active: 1, inactive: 0, boarding: 0 },
        }),
      '/bus-routes': () => jsonReply(200, { items: [ROUTE] }),
      '/transport/my-routes': () =>
        jsonReply(200, {
          items: [
            {
              ...ROUTE,
              riders: [{ studentName: 'Awa Testeur', className: 'CP A', busStopId: 's-1' }],
            },
          ],
        }),
      '/buses': () => jsonReply(200, { items: [] }),
      '/transport/drivers': () =>
        jsonReply(200, { items: [{ userId: 'd-1', name: 'Chauffeur Demo' }] }),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(SERVICES);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('points the canteen of the day and shows the allergy reported by the parent', async () => {
    await router.navigate('/canteen');
    open();
    expect(await screen.findByText('Arachides')).toBeInTheDocument();
    expect(screen.getByText('Allergie')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Enregistrer le pointage' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tous présents' }));
    fireEvent.click(save);
    await waitFor(() =>
      expect(sent('/canteen/checkins', 'PUT')).toMatchObject({
        marks: [{ enrollmentId: 'e-1', isPresent: true }],
      }),
    );
  });

  it('creates a canteen category and saves the daycare schedule', async () => {
    await router.navigate('/canteen/tariffs');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter une catégorie' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle catégorie' });
    fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Secondaire' } });
    fireEvent.change(within(dialog).getByLabelText('Prix du jour'), { target: { value: '6000' } });
    fireEvent.change(within(dialog).getByLabelText('Prix de la semaine'), {
      target: { value: '25 000' },
    });
    fireEvent.change(within(dialog).getByLabelText('Prix du mois'), { target: { value: '80000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(sent('/canteen/categories')).toEqual({
        yearId: 'y-1',
        name: 'Secondaire',
        dayAmount: '6000',
        weekAmount: '25000',
        monthAmount: '80000',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une tranche' }));
    fireEvent.change(screen.getByLabelText('Heure de la tranche 2'), {
      target: { value: '18:30' },
    });
    fireEvent.change(screen.getByLabelText('Montant de la tranche 2'), {
      target: { value: '3500' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le barème' }));
    await waitFor(() =>
      expect(sent('/daycare/brackets', 'PUT')).toEqual({
        yearId: 'y-1',
        brackets: [
          { pickedUpBefore: '17:00', amount: '2000' },
          { pickedUpBefore: '18:30', amount: '3500' },
        ],
      }),
    );
  });

  it('subscribes a student to the bus on a route and a stop', async () => {
    await router.navigate('/transport');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Abonner un élève' }));
    const dialog = await screen.findByRole('dialog', { name: 'Abonner un élève : Transport' });
    fireEvent.change(within(dialog).getByLabelText('Élève'), { target: { value: 'awa' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Awa Testeur/ }));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Trajet' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: /Ligne Nord/ }));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Arrêt' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: /Marche/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: "Enregistrer l'abonnement" }));
    await waitFor(() =>
      expect(sent('/subscriptions')).toMatchObject({
        enrollmentId: 'e-1',
        service: 'TRANSPORT',
        formula: 'MONTH',
        busRouteId: 'rt-1',
        busStopId: 's-1',
      }),
    );
  });

  it('shows a driver its route and the students to pick up, without the tabs of the office', async () => {
    signedInAs(DRIVER);
    await router.navigate('/transport');
    open();
    expect(await screen.findByText('Awa Testeur')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ligne Nord · Bus 1' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Flotte' })).toBeNull();
    expect(calls.some((call) => call.path === '/subscriptions/query')).toBe(false);
  });

  it('adds a bus with its driver chosen among the drivers', async () => {
    await router.navigate('/transport/fleet');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un bus' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouveau bus' });
    fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Bus 2' } });
    fireEvent.change(within(dialog).getByLabelText('Immatriculation'), {
      target: { value: 'RC-9' },
    });
    fireEvent.change(within(dialog).getByLabelText('Places'), { target: { value: '30' } });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Chauffeur' }));
    fireEvent.mouseDown(await within(dialog).findByRole('option', { name: /Chauffeur Demo/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(sent('/buses')).toMatchObject({
        name: 'Bus 2',
        registrationPlate: 'RC-9',
        capacity: 30,
        driverUserId: 'd-1',
        mileageKm: null,
      }),
    );
  });
});
