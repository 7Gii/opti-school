import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export interface GalleryPhoto {
  galleryPhotoId: string;
  classId: string | null;
  className: string | null;
  caption: string | null;
  takenOn: string | null;
  publishedAt: string;
  publishedBy: string;
  photo: { url: string; expiresInSeconds: number; warning?: 'NOT_SCANNED' } | null;
}

/** A class, the photos of the whole school, or all of them. */
export type GalleryFilter =
  { scope: 'ALL' } | { scope: 'SCHOOL' } | { scope: 'CLASS'; classId: string };

export const GALLERY_KEY = ['gallery'];
export const GALLERY_PAGE_SIZE = 24;
const api = (path: string): string => `/api/v1${path}`;

export const useGallery = (yearId: string | null, filter: GalleryFilter, page: number) =>
  useQuery({
    queryKey: [...GALLERY_KEY, yearId, filter, page],
    enabled: yearId !== null,
    // Signed links last 15 minutes: the page asks for new ones before they end.
    staleTime: 10 * 60 * 1000,
    queryFn: () => {
      const params = new URLSearchParams({
        yearId: yearId ?? '',
        page: String(page),
        pageSize: String(GALLERY_PAGE_SIZE),
      });
      if (filter.scope === 'SCHOOL') params.set('scope', 'SCHOOL');
      if (filter.scope === 'CLASS') params.set('classId', filter.classId);
      return authedRequest<{ items: GalleryPhoto[]; total: number }>(
        api(`/gallery/photos?${params}`),
      );
    },
  });

export function publishPhoto(input: {
  yearId: string;
  classId: string | null;
  caption: string;
  takenOn: string;
  file: File;
}): Promise<{ galleryPhotoId: string }> {
  const body = new FormData();
  body.append('yearId', input.yearId);
  if (input.classId) body.append('classId', input.classId);
  if (input.caption.trim()) body.append('caption', input.caption.trim());
  if (input.takenOn) body.append('takenOn', input.takenOn);
  body.append('file', input.file);
  return authedRequest(api('/gallery/photos'), { method: 'POST', body });
}

export const withdrawPhoto = (galleryPhotoId: string, reason: string): Promise<void> =>
  authedRequest(api(`/gallery/photos/${galleryPhotoId}/withdraw`), {
    method: 'POST',
    body: { reason },
  });
