import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';

export type Gender = 'MALE' | 'FEMALE';
export type Relationship = 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';
export const GENDERS: readonly Gender[] = ['FEMALE', 'MALE'];
export const RELATIONSHIPS: readonly Relationship[] = ['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER'];

export interface StudentGuardian {
  guardianId: string;
  fullName: string;
  phone: string;
  occupation: string | null;
  neighborhood: string | null;
  relationship: Relationship;
  isPrimary: boolean;
}

export interface StudentEnrollment {
  enrollmentId: string;
  schoolYearId: string;
  schoolYearLabel: string;
  classId: string;
  className: string;
  kind: 'NEW' | 'RETURNING';
  status: 'ACTIVE' | 'INACTIVE';
  enrolledOn: string;
  isConditionalPass: boolean;
  isBoarding: boolean;
}

export interface Student {
  studentId: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string | null;
  healthNotes: string | null;
  hasPhoto: boolean;
  isActive: boolean;
  guardians: StudentGuardian[];
  enrollments: StudentEnrollment[];
}

export interface KnownGuardian {
  guardianId: string;
  fullName: string;
  phone: string;
  occupation: string | null;
  neighborhood: string | null;
}

export interface StudentRegistration {
  registrationNumber?: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string | null;
  healthNotes: string | null;
  guardian:
    | { guardianId: string; relationship: Relationship }
    | { fullName: string; phone: string; occupation: string | null; relationship: Relationship };
  classId: string;
  isBoarding: boolean;
}

export const STUDENTS_KEY = ['students'];

export const registerStudent = (body: StudentRegistration): Promise<Student> =>
  authedRequest<Student>('/api/v1/students', { method: 'POST', body });

/** Guardian already known under this phone number, or null. The number travels in the body. */
export const lookupGuardian = async (phone: string): Promise<KnownGuardian | null> =>
  (
    await authedRequest<{ guardian: KnownGuardian | null }>('/api/v1/guardians/lookup', {
      method: 'POST',
      body: { phone },
    })
  ).guardian;

export function sendStudentPhoto(studentId: string, file: File): Promise<Student> {
  const body = new FormData();
  body.append('file', file);
  return authedRequest<Student>(`/api/v1/students/${studentId}/photo`, { method: 'POST', body });
}

export interface StudentListItem {
  studentId: string;
  enrollmentId: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  hasPhoto: boolean;
  classId: string;
  className: string;
  sectionCode: string;
  kind: 'NEW' | 'RETURNING';
  status: 'ACTIVE' | 'INACTIVE';
  isBoarding: boolean;
  enrolledOn: string;
  guardianName: string | null;
  guardianPhone: string | null;
}

export interface StudentCounts {
  total: number;
  active: number;
  inactive: number;
  boarding: number;
}

export interface StudentFilters {
  classId: string | null;
  status: 'ACTIVE' | 'INACTIVE' | null;
  kind: 'NEW' | 'RETURNING' | null;
  gender: Gender | null;
  isBoarding: boolean;
  isIncomplete: boolean;
}

export const NO_FILTER: StudentFilters = {
  classId: null,
  status: null,
  kind: null,
  gender: null,
  isBoarding: false,
  isIncomplete: false,
};

/** The list is asked for by POST: a name or a number searched never travels in a URL. */
export function fetchStudents(
  yearId: string,
  filters: StudentFilters,
  query: ListQuery,
): Promise<{ items: StudentListItem[]; total: number; counts: StudentCounts }> {
  return authedRequest('/api/v1/students/query', {
    method: 'POST',
    body: {
      yearId,
      page: query.page,
      pageSize: query.pageSize,
      ...(filters.classId ? { classId: filters.classId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.gender ? { gender: filters.gender } : {}),
      ...(filters.isBoarding ? { boarding: true } : {}),
      ...(filters.isIncomplete ? { incomplete: true } : {}),
      ...(query.search ? { search: query.search } : {}),
      ...(query.sort ? { sort: query.sort, direction: query.direction } : {}),
      ...(query.exportFormat ? { export: query.exportFormat } : {}),
    },
  });
}

export const studentKey = (studentId: string): string[] => [...STUDENTS_KEY, 'file', studentId];

export const useStudent = (studentId: string) =>
  useQuery({
    queryKey: studentKey(studentId),
    queryFn: () => authedRequest<Student>(`/api/v1/students/${studentId}`),
  });

/** Signed link to the photo of a student, renewed before its 15 minutes end. */
export function useStudentPhoto(studentId: string, hasPhoto: boolean): string | null {
  const photo = useQuery({
    queryKey: [...studentKey(studentId), 'photo'],
    queryFn: () =>
      authedRequest<{ photo: { url: string } | null }>(`/api/v1/students/${studentId}/photo-url`),
    enabled: hasPhoto,
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
  });
  return hasPhoto ? (photo.data?.photo?.url ?? null) : null;
}

/**
 * Signed links to the photos of one page of students, asked in one request and renewed before
 * their 15 minutes end. Only the students who have a photo are asked for.
 */
export function useStudentPhotos(
  students: readonly { studentId: string; hasPhoto: boolean }[],
): Map<string, string> {
  const studentIds = students.filter((item) => item.hasPhoto).map((item) => item.studentId);
  const photos = useQuery({
    queryKey: [...STUDENTS_KEY, 'photos', studentIds],
    queryFn: () =>
      authedRequest<{ items: { studentId: string; url: string }[] }>(
        '/api/v1/students/photo-urls',
        { method: 'POST', body: { studentIds } },
      ),
    enabled: studentIds.length > 0,
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
  });
  return new Map((photos.data?.items ?? []).map((item) => [item.studentId, item.url]));
}

export const removeStudentPhoto = (studentId: string): Promise<Student> =>
  authedRequest<Student>(`/api/v1/students/${studentId}/photo`, { method: 'DELETE' });

export interface StudentChange {
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string | null;
  healthNotes: string | null;
  guardian?: {
    fullName: string;
    phone?: string;
    occupation: string | null;
    relationship: Relationship;
  };
  enrollment?: {
    yearId: string;
    classId: string;
    status: 'ACTIVE' | 'INACTIVE';
    isBoarding: boolean;
  };
}

export const updateStudent = (studentId: string, body: StudentChange): Promise<Student> =>
  authedRequest<Student>(`/api/v1/students/${studentId}`, { method: 'PATCH', body });

/** Digits of an E.164 number, as the wa.me links take them. */
export const whatsAppLink = (phone: string): string => `https://wa.me/${phone.replace(/\D/g, '')}`;
