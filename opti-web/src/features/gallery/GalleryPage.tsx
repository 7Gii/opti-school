import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { dangerButton, ghostButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { CLASSES_KEY, fetchClasses, useActiveYear } from '../structure/structure-api';
import {
  GALLERY_KEY,
  GALLERY_PAGE_SIZE,
  type GalleryFilter,
  type GalleryPhoto,
  useGallery,
  withdrawPhoto,
} from './gallery-api';
import { PhotoViewer } from './PhotoViewer';
import { PublishPhotosForm } from './PublishPhotosForm';

const SCHOOL = 'SCHOOL';
// Prints glued in a notebook never sit quite straight; a print straightens under the hand.
const TILTS = ['-rotate-1', 'rotate-1', 'rotate-0', '-rotate-[0.5deg]', 'rotate-[0.75deg]'];

/** Withdraws a photo with its reason: it leaves the gallery. */
function WithdrawForm({ photo, onDone }: { photo: GalleryPhoto; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const withdraw = useMutation({
    mutationFn: () => withdrawPhoto(photo.galleryPhotoId, reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: GALLERY_KEY });
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (reason.trim().length >= 3) withdraw.mutate();
      }}
    >
      <div>
        <TextField
          required
          label={t('gallery.withdraw.reason')}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-invalid={isChecked && reason.trim().length < 3 ? true : undefined}
        />
        {isChecked && reason.trim().length < 3 ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.reason')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={withdraw.error} />
      <div>
        <button type="submit" className={dangerButton} disabled={withdraw.isPending}>
          {t('gallery.withdraw.submit')}
        </button>
      </div>
    </form>
  );
}

/**
 * Gallery of the school (US-06): the photos of the year as a wall of prints, month by month,
 * filtered by class; a print opens in large in the viewer.
 */
export function GalleryPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const [choice, setChoice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [isPublishing, setIsPublishing] = useState(false);
  const [withdrawing, setWithdrawing] = useState<GalleryPhoto | null>(null);
  const [viewed, setViewed] = useState<number | null>(null);
  const classes = useQuery({
    queryKey: [...CLASSES_KEY, 'options', yearId],
    enabled: yearId !== null,
    queryFn: () =>
      fetchClasses(yearId ?? '', null, {
        search: '',
        sort: null,
        direction: 'asc',
        page: 1,
        pageSize: 100,
      }),
  });
  const classOptions = (classes.data?.items ?? []).map((item) => ({
    value: item.classId,
    label: item.name,
  }));
  const filter: GalleryFilter =
    choice === null
      ? { scope: 'ALL' }
      : choice === SCHOOL
        ? { scope: 'SCHOOL' }
        : { scope: 'CLASS', classId: choice };
  const gallery = useGallery(yearId, filter, page);
  const canManage = hasPermission(me, 'GALLERY_MANAGE') && year?.status !== 'CLOSED';
  const items = useMemo(() => gallery.data?.items ?? [], [gallery.data]);
  // The prints the viewer can show, and the wall cut by month, in the order of the page.
  const viewable = useMemo(() => items.filter((photo) => photo.photo !== null), [items]);
  const groups = useMemo(() => {
    const month = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' });
    const byMonth = new Map<string, { key: string; label: string; photos: GalleryPhoto[] }>();
    for (const photo of items) {
      const day = photo.takenOn ?? photo.publishedAt;
      const key = day.slice(0, 7);
      // A heading starts with a capital, which the month of a French date does not.
      const name = month.format(new Date(day));
      const label = `${name.charAt(0).toLocaleUpperCase(i18n.language)}${name.slice(1)}`;
      const group = byMonth.get(key) ?? { key, label, photos: [] };
      group.photos.push(photo);
      byMonth.set(key, group);
    }
    return [...byMonth.values()];
  }, [items, i18n.language]);
  const pageCount = Math.max(1, Math.ceil((gallery.data?.total ?? 0) / GALLERY_PAGE_SIZE));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        titleKey="gallery.title"
        introKey="gallery.intro"
        actions={
          canManage ? (
            <button type="button" className="btn" onClick={() => setIsPublishing(true)}>
              {t('gallery.publish.open')}
            </button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-sm">
          <SearchableSelect
            label={t('gallery.filter')}
            options={[{ value: SCHOOL, label: t('gallery.wholeSchool') }, ...classOptions]}
            value={choice}
            onChange={(value) => {
              setChoice(value);
              setPage(1);
            }}
            placeholder={t('gallery.allPhotos')}
            clearLabel={t('gallery.allPhotos')}
          />
        </div>
        {gallery.data && items.length > 0 ? (
          <p className="hand -rotate-2">{t('gallery.count', { count: gallery.data.total })}</p>
        ) : null}
      </div>
      {gallery.error ? (
        <ErrorState error={gallery.error} onRetry={() => void gallery.refetch()} />
      ) : null}
      {gallery.data ? (
        items.length ? (
          groups.map((group) => (
            <section key={group.key} aria-label={group.label} className="flex flex-col gap-4">
              <h2 className="flex items-baseline gap-2 font-display text-xl font-semibold">
                {group.label}
                <span className="text-sm font-normal tabular-nums text-fg-muted">
                  {group.photos.length}
                </span>
              </h2>
              {/* Columns keep each print at its own height: no photo is cropped to fit a grid. */}
              <ul className="columns-2 gap-4 sm:columns-3 xl:columns-4">
                {group.photos.map((photo) => {
                  const place = photo.className ?? t('gallery.wholeSchool');
                  const name = photo.caption ?? t('gallery.photoOf', { place });
                  const position = viewable.indexOf(photo);
                  return (
                    <li key={photo.galleryPhotoId} className="mb-4 break-inside-avoid">
                      <figure
                        className={`rounded-md border border-border bg-surface p-2 transition-transform focus-within:rotate-0 hover:-translate-y-1 hover:rotate-0 hover:shadow-[4px_4px_0_var(--fg)] motion-reduce:transition-none ${TILTS[items.indexOf(photo) % TILTS.length] ?? ''}`}
                      >
                        {photo.photo ? (
                          <button
                            type="button"
                            className="block w-full cursor-zoom-in overflow-hidden rounded-sm bg-surface-2"
                            onClick={() => setViewed(position)}
                            aria-label={t('gallery.enlarge', { name })}
                            title={t('gallery.enlarge', { name })}
                          >
                            <img
                              src={photo.photo.url}
                              alt={name}
                              loading="lazy"
                              className="block h-auto w-full"
                            />
                          </button>
                        ) : (
                          <p className="grid aspect-[4/3] place-items-center rounded-sm bg-surface-2 p-3 text-center text-sm text-fg-muted">
                            {t('gallery.notCleared')}
                          </p>
                        )}
                        <figcaption className="flex items-start justify-between gap-2 px-1 pt-2">
                          <span className="flex min-w-0 flex-col gap-1">
                            {photo.caption ? (
                              <span className="font-medium leading-snug">{photo.caption}</span>
                            ) : null}
                            <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                              <StatusBadge tone="neutral">{place}</StatusBadge>
                              {formatDate(photo.takenOn ?? photo.publishedAt, i18n.language)}
                            </span>
                          </span>
                          {canManage ? (
                            <RowActions>
                              <RowAction
                                icon={DeactivateIcon}
                                label={t('gallery.withdraw.named', {
                                  caption: photo.caption ?? place,
                                })}
                                tone="danger"
                                onClick={() => setWithdrawing(photo)}
                              />
                            </RowActions>
                          ) : null}
                        </figcaption>
                      </figure>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        ) : (
          <section className="card">
            <EmptyState title={t('gallery.none')}>{t('gallery.noneHelp')}</EmptyState>
          </section>
        )
      ) : null}
      {pageCount > 1 ? (
        <div className="flex items-center gap-3 text-sm">
          <button
            type="button"
            className={ghostButton}
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('gallery.previous')}
          </button>
          <span>{t('gallery.page', { page, pages: pageCount })}</span>
          <button
            type="button"
            className={ghostButton}
            disabled={page >= pageCount}
            onClick={() => setPage(page + 1)}
          >
            {t('gallery.next')}
          </button>
        </div>
      ) : null}
      {isPublishing && yearId ? (
        <Modal title={t('gallery.publish.title')} onClose={() => setIsPublishing(false)}>
          <PublishPhotosForm
            yearId={yearId}
            classes={classOptions}
            onDone={() => setIsPublishing(false)}
          />
        </Modal>
      ) : null}
      {viewed !== null && viewable[viewed] ? (
        <PhotoViewer
          photos={viewable}
          index={viewed}
          onIndex={setViewed}
          onClose={() => setViewed(null)}
        />
      ) : null}
      {withdrawing ? (
        <Modal title={t('gallery.withdraw.title')} onClose={() => setWithdrawing(null)}>
          <WithdrawForm photo={withdrawing} onDone={() => setWithdrawing(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
