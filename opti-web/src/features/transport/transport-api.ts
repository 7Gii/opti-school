import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export interface Bus {
  busId: string;
  name: string;
  registrationPlate: string;
  make: string | null;
  model: string | null;
  capacity: number;
  mileageKm: number | null;
  driverUserId: string | null;
  driverName: string | null;
  inServiceOn: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface BusZone {
  busZoneId: string;
  name: string;
  monthAmount: string;
  quarterAmount: string;
  yearAmount: string;
  currencyCode: string;
  isActive: boolean;
}

export interface BusStop {
  busStopId: string;
  rank: number;
  name: string;
  morningAt: string | null;
  eveningAt: string | null;
  busZoneId: string | null;
  busZoneName: string | null;
}

export interface BusRoute {
  busRouteId: string;
  busId: string;
  busName: string;
  name: string;
  monthlyAmount: string;
  currencyCode: string;
  morningDepartsAt: string | null;
  eveningDepartsAt: string | null;
  isActive: boolean;
  riderCount: number;
  stops: BusStop[];
}

export interface FleetLog {
  fleetLogId: string;
  kind: 'FUEL' | 'MAINTENANCE';
  busId: string;
  occurredOn: string;
  liters: string | null;
  description: string | null;
  garage: string | null;
  amount: string;
  currencyCode: string;
  mileageKm: number | null;
  notes: string | null;
  isActive: boolean;
  cancelReason: string | null;
}

export interface StopDraft {
  busStopId?: string;
  name: string;
  morningAt: string | null;
  eveningAt: string | null;
  busZoneId: string | null;
}

export interface BusBody {
  name: string;
  registrationPlate: string;
  make: string | null;
  model: string | null;
  capacity: number;
  mileageKm: number | null;
  driverUserId: string | null;
  inServiceOn: string | null;
  notes: string | null;
}

export const TRANSPORT_KEY = ['transport'];
const api = (path: string): string => `/api/v1${path}`;

export const useBuses = (isEnabled = true) =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'buses'],
    enabled: isEnabled,
    queryFn: () => authedRequest<{ items: Bus[] }>(api('/buses')),
  });

export const useDrivers = () =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'drivers'],
    queryFn: () =>
      authedRequest<{ items: { userId: string; name: string }[] }>(api('/transport/drivers')),
  });

export const saveBus = (
  busId: string | null,
  body: Partial<BusBody> & { isActive?: boolean },
): Promise<Bus> =>
  authedRequest(api(busId ? `/buses/${busId}` : '/buses'), {
    method: busId ? 'PATCH' : 'POST',
    body,
  });

export const useZones = (yearId: string | null, isEnabled = true) =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'zones', yearId],
    enabled: yearId !== null && isEnabled,
    queryFn: () => authedRequest<{ items: BusZone[] }>(api(`/bus-zones?yearId=${yearId ?? ''}`)),
  });

export const saveZone = (
  target: { yearId: string } | { busZoneId: string },
  body: Partial<{
    name: string;
    monthAmount: string;
    quarterAmount: string;
    yearAmount: string;
    isActive: boolean;
  }>,
): Promise<{ items: BusZone[] }> =>
  'yearId' in target
    ? authedRequest(api('/bus-zones'), { method: 'POST', body: { yearId: target.yearId, ...body } })
    : authedRequest(api(`/bus-zones/${target.busZoneId}`), { method: 'PATCH', body });

export const useRoutes = (yearId: string | null) =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'routes', yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<{ items: BusRoute[] }>(api(`/bus-routes?yearId=${yearId ?? ''}`)),
  });

export const saveRoute = (
  target: { yearId: string } | { busRouteId: string },
  body: Partial<{
    busId: string;
    name: string;
    monthlyAmount: string;
    morningDepartsAt: string | null;
    eveningDepartsAt: string | null;
    stops: StopDraft[];
    isActive: boolean;
  }>,
): Promise<{ items: BusRoute[] }> =>
  'yearId' in target
    ? authedRequest(api('/bus-routes'), {
        method: 'POST',
        body: { yearId: target.yearId, ...body },
      })
    : authedRequest(api(`/bus-routes/${target.busRouteId}`), { method: 'PATCH', body });

export const copyTariffs = (
  fromYearId: string,
  toYearId: string,
): Promise<{ zones: number; routes: number }> =>
  authedRequest(api('/transport/copy-tariffs'), { method: 'POST', body: { fromYearId, toYearId } });

export const useMyRoutes = (yearId: string | null, isEnabled: boolean) =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'mine', yearId],
    enabled: yearId !== null && isEnabled,
    queryFn: () =>
      authedRequest<{
        items: (BusRoute & {
          riders: { studentName: string; className: string; busStopId: string | null }[];
        })[];
      }>(api(`/transport/my-routes?yearId=${yearId ?? ''}`)),
  });

export const useFleetLogs = (busId: string) =>
  useQuery({
    queryKey: [...TRANSPORT_KEY, 'logs', busId],
    queryFn: () => authedRequest<{ items: FleetLog[] }>(api(`/buses/${busId}/logs`)),
  });

export const addFleetLog = (
  busId: string,
  kind: 'FUEL' | 'MAINTENANCE',
  body: {
    occurredOn: string;
    amount: string;
    mileageKm: number | null;
    liters?: string;
    description?: string;
    garage?: string | null;
    notes?: string | null;
  },
): Promise<{ items: FleetLog[] }> =>
  authedRequest(api(`/buses/${busId}/${kind === 'FUEL' ? 'fuel' : 'maintenance'}`), {
    method: 'POST',
    body,
  });

export const cancelFleetLog = (kind: 'FUEL' | 'MAINTENANCE', id: string, reason: string) =>
  authedRequest(api(`/${kind === 'FUEL' ? 'fuel-logs' : 'maintenance-logs'}/${id}/cancel`), {
    method: 'POST',
    body: { reason },
  });
