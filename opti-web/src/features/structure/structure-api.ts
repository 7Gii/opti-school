import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';

export type YearStatus = 'PLANNED' | 'OPEN' | 'CLOSED';

export interface SchoolYear {
  schoolYearId: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: YearStatus;
  closeReason: string | null;
  classCount: number;
}

export interface Level {
  levelId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Section {
  sectionId: string;
  code: string;
  isActive: boolean;
  levels: Level[];
}

export interface SchoolClass {
  classId: string;
  schoolYearId: string;
  name: string;
  capacity: number | null;
  isActive: boolean;
  levelId: string;
  levelName: string;
  sectionId: string;
  sectionCode: string;
}

export const YEARS_KEY = ['years'];
export const SECTIONS_KEY = ['sections'];
export const CLASSES_KEY = ['classes'];

export const useYears = () =>
  useQuery({
    queryKey: YEARS_KEY,
    queryFn: async () => (await authedRequest<{ items: SchoolYear[] }>('/api/v1/years')).items,
  });

export const useSections = () =>
  useQuery({
    queryKey: SECTIONS_KEY,
    queryFn: async () => (await authedRequest<{ items: Section[] }>('/api/v1/sections')).items,
  });

/**
 * School year the screens filter on (US-02). Kept in memory for the session only; without a
 * choice it is the open year, else the most recent one.
 */
export const useYearChoice = create<{
  yearId: string | null;
  choose: (id: string | null) => void;
}>()((set) => ({ yearId: null, choose: (yearId) => set({ yearId }) }));

export function useActiveYear(): SchoolYear | null {
  const years = useYears().data;
  const chosen = useYearChoice((state) => state.yearId);
  if (!years) return null;
  return (
    years.find((year) => year.schoolYearId === chosen) ??
    years.find((year) => year.status === 'OPEN') ??
    years[0] ??
    null
  );
}

export function fetchClasses(
  yearId: string,
  sectionId: string | null,
  query: ListQuery,
): Promise<{ items: SchoolClass[]; total: number }> {
  const params = new URLSearchParams({
    yearId,
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (sectionId) params.set('sectionId', sectionId);
  if (query.search) params.set('search', query.search);
  if (query.sort) {
    params.set('sort', query.sort);
    params.set('direction', query.direction);
  }
  if (query.exportFormat) params.set('export', query.exportFormat);
  return authedRequest(`/api/v1/classes?${params.toString()}`);
}

/**
 * Names of the classes of a year matching a search, withdrawn ones included: a withdrawn class
 * keeps its name, so a new class cannot take it.
 */
export async function fetchClassNames(yearId: string, search: string): Promise<string[]> {
  const params = new URLSearchParams({ yearId, search, pageSize: '100', includeInactive: 'true' });
  const page = await authedRequest<{ items: SchoolClass[] }>(
    `/api/v1/classes?${params.toString()}`,
  );
  return page.items.map((item) => item.name);
}

export interface ClassDuplicate {
  classId: string;
  name: string;
  subjectCount: number;
  feeCount: number;
}

export const duplicateClass = (
  classId: string,
  body: { name: string; capacity: number | null },
): Promise<ClassDuplicate> =>
  authedRequest(`/api/v1/classes/${classId}/duplicate`, { method: 'POST', body });

/** The year just before a year, the source of a copy of its classes; null for the first year. */
export function previousYear(years: SchoolYear[], year: SchoolYear): SchoolYear | null {
  // The filter gives a new array, so sorting it leaves the list of the query untouched.
  return (
    years
      .filter((candidate) => candidate.startsOn < year.startsOn)
      .sort((left, right) => right.startsOn.localeCompare(left.startsOn))[0] ?? null
  );
}

export type ClassCopyState = 'READY' | 'ALREADY_PRESENT' | 'LEVEL_INACTIVE';
export type FeeTypeCopyState = 'NEW' | 'EXISTING' | 'CONFLICT';

/** What a copy of the classes of the previous year would do (decision of 01/12/2026). */
export interface ClassCopyPlan {
  targetYear: { schoolYearId: string; label: string };
  sourceYear: { schoolYearId: string; label: string } | null;
  includesSubjects: boolean;
  includesFees: boolean;
  classes: {
    classId: string;
    name: string;
    capacity: number | null;
    levelName: string;
    sectionCode: string;
    state: ClassCopyState;
    subjectCount: number;
    feeCount: number;
  }[];
  feeTypes: {
    name: string;
    category: string;
    state: FeeTypeCopyState;
    dueOn: string | null;
    isDueDateDropped: boolean;
  }[];
}

export interface ClassCopyResult {
  created: number;
  skipped: number;
  feeTypesCreated: number;
}

export const fetchClassCopy = (yearId: string): Promise<ClassCopyPlan> =>
  authedRequest(`/api/v1/years/${yearId}/class-copy`);

export const copyClasses = (
  yearId: string,
  body: { sourceYearId: string; classIds: string[] },
): Promise<ClassCopyResult> =>
  authedRequest(`/api/v1/years/${yearId}/class-copy`, { method: 'POST', body });
