import { type StatusTone } from '../../components/StatusBadge';
import { atlasRequest } from './atlas-session';

export type SchoolStatus = 'PROVISIONING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export const SCHOOL_STATUSES: SchoolStatus[] = ['ACTIVE', 'SUSPENDED', 'PROVISIONING', 'ARCHIVED'];
export const STATUS_TONES: Record<SchoolStatus, StatusTone> = {
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  PROVISIONING: 'warning',
  ARCHIVED: 'neutral',
};

export interface SchoolSummary {
  schoolId: string;
  code: string;
  name: string;
  countryCode: string;
  status: SchoolStatus;
  registeredVia: 'ATLAS' | 'SELF_REGISTRATION' | 'SEED';
  createdAt: string;
  lastActivityAt: string | null;
}

export interface Dashboard {
  counts: Record<SchoolStatus, number>;
  schools: SchoolSummary[];
}

export interface SchoolDetails extends SchoolSummary {
  timezone: string;
  currencyCode: string;
  defaultTheme: string;
  enabledModules: string[];
  usage: { accounts: number; usedBytes: number; fileCount: number; migrations: number } | null;
  messageCredit: { balance: number; currencyCode: string };
}

export interface CatalogueModule {
  code: string;
  nameFr: string;
  nameEn: string;
  isCore: boolean;
}

export interface CatalogueTheme {
  code: string;
  nameFr: string;
  nameEn: string;
  isActive: boolean;
}

export interface ThemeCatalogue {
  items: CatalogueTheme[];
  defaultTheme: string;
}

export interface StorageReport {
  check: { driver: string; ok: boolean; steps: { step: string; ok: boolean }[] };
  schools: { schoolId: string; code: string; name: string; usedBytes: number; fileCount: number }[];
}

export function fetchDashboard(search: string, status: SchoolStatus | null): Promise<Dashboard> {
  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (status) query.set('status', status);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return atlasRequest<Dashboard>(`/schools${suffix}`);
}

export const fetchSchool = (schoolId: string): Promise<SchoolDetails> =>
  atlasRequest<SchoolDetails>(`/schools/${schoolId}`);

export const changeSchool = (
  schoolId: string,
  change: { status?: 'ACTIVE' | 'SUSPENDED'; enabledModules?: string[]; reason?: string },
): Promise<SchoolDetails> =>
  atlasRequest<SchoolDetails>(`/schools/${schoolId}`, { method: 'PATCH', body: change });

export const fetchModules = async (): Promise<CatalogueModule[]> =>
  (await atlasRequest<{ items: CatalogueModule[] }>('/modules')).items;

export const fetchThemes = (): Promise<ThemeCatalogue> => atlasRequest<ThemeCatalogue>('/themes');

export const changeTheme = (code: string, isActive: boolean): Promise<ThemeCatalogue> =>
  atlasRequest<ThemeCatalogue>(`/themes/${code}`, { method: 'PATCH', body: { isActive } });

export const fetchStorage = (): Promise<StorageReport> => atlasRequest<StorageReport>('/storage');

export interface MessageRate {
  countryCode: string;
  channel: 'SMS' | 'WHATSAPP';
  currencyCode: string;
  unitPrice: number | null;
}

export const fetchRates = async (): Promise<MessageRate[]> =>
  (await atlasRequest<{ items: MessageRate[] }>('/message-rates')).items;

export const saveRate = async (rate: {
  countryCode: string;
  channel: 'SMS' | 'WHATSAPP';
  unitPrice: number;
}): Promise<MessageRate[]> =>
  (await atlasRequest<{ items: MessageRate[] }>('/message-rates', { method: 'PUT', body: rate }))
    .items;

export const creditSchool = (
  schoolId: string,
  purchase: { amount: number; reference: string },
): Promise<{ balance: number; currencyCode: string }> =>
  atlasRequest(`/schools/${schoolId}/credits`, { method: 'POST', body: purchase });

export type OperatorStatus = 'INVITED' | 'ACTIVE' | 'DISABLED';
export const OPERATOR_TONES: Record<OperatorStatus, StatusTone> = {
  ACTIVE: 'success',
  INVITED: 'info',
  DISABLED: 'neutral',
};

export interface AtlasOperator {
  platformUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: OperatorStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export const fetchOperators = async (): Promise<AtlasOperator[]> =>
  (await atlasRequest<{ items: AtlasOperator[] }>('/operators')).items;

export const inviteOperator = (input: {
  email: string;
  firstName: string;
  lastName: string;
}): Promise<AtlasOperator> =>
  atlasRequest<AtlasOperator>('/operators', { method: 'POST', body: input });

export const resendOperatorInvitation = (platformUserId: string): Promise<void> =>
  atlasRequest<undefined>(`/operators/${platformUserId}/invitation`, { method: 'POST' });

export const changeOperatorStatus = (
  platformUserId: string,
  to: 'disable' | 'enable',
): Promise<AtlasOperator> =>
  atlasRequest<AtlasOperator>(`/operators/${platformUserId}/${to}`, { method: 'POST' });
