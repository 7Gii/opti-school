import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { StatusBadge } from '../../components/StatusBadge';
import { CloseIcon, NextIcon, PreviousIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { useScrollLock } from '../../lib/use-scroll-lock';
import { type GalleryPhoto } from './gallery-api';

const roundButton =
  'grid size-11 shrink-0 place-items-center rounded-full border-[1.5px] border-input-border bg-surface text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40';

interface PhotoViewerProps {
  /** The photos of the page that can be shown, in the order of the wall. */
  photos: GalleryPhoto[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

/**
 * One photo of the gallery in large, laid on the page: the arrows of the keyboard or of the
 * screen go to the next print, Escape closes. The focus stays inside and goes back to the
 * print that was opened.
 */
export function PhotoViewer({ photos, index, onIndex, onClose }: PhotoViewerProps) {
  const { t, i18n } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const photo = photos[index];
  const last = photos.length - 1;
  // The handlers of the keyboard read the latest position without being bound again.
  const state = useRef({ index, last, onIndex, onClose });
  // The gallery behind stays where it is while a photo is looked at.
  useScrollLock();
  useEffect(() => {
    state.current = { index, last, onIndex, onClose };
  }, [index, last, onIndex, onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent): void => {
      const now = state.current;
      if (event.key === 'Escape') {
        event.stopPropagation();
        now.onClose();
      } else if (event.key === 'ArrowRight' && now.index < now.last) {
        now.onIndex(now.index + 1);
      } else if (event.key === 'ArrowLeft' && now.index > 0) {
        now.onIndex(now.index - 1);
      } else if (event.key === 'Tab') {
        const items = [
          ...(panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []),
        ];
        const first = items[0];
        const end = items.at(-1);
        if (!first || !end) return;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          end.focus();
        } else if (!event.shiftKey && document.activeElement === end) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  if (!photo?.photo) return null;
  const place = photo.className ?? t('gallery.wholeSchool');
  const name = photo.caption ?? t('gallery.photoOf', { place });

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('gallery.viewer.label', { name })}
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-bg/95 p-4 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-sm tabular-nums text-fg-muted">
          {t('gallery.viewer.position', { index: index + 1, total: photos.length })}
        </p>
        <button
          ref={closeRef}
          type="button"
          className={roundButton}
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('common.close')}
        >
          <CloseIcon className="size-5" aria-hidden />
        </button>
      </div>
      {/* A click beside the print closes the viewer, as the backdrop of a dialog does. */}
      <div className="flex min-h-0 flex-1 items-center gap-2 sm:gap-4" onClick={onClose}>
        <button
          type="button"
          className={roundButton}
          disabled={index === 0}
          onClick={(event) => {
            event.stopPropagation();
            onIndex(index - 1);
          }}
          aria-label={t('gallery.viewer.previous')}
          title={t('gallery.viewer.previous')}
        >
          <PreviousIcon className="size-5" aria-hidden />
        </button>
        <figure
          className="mx-auto flex max-h-full min-h-0 min-w-0 flex-col rounded-md border border-border bg-surface p-2 shadow-[6px_6px_0_var(--fg)] sm:p-3"
          onClick={(event) => event.stopPropagation()}
        >
          <img
            src={photo.photo.url}
            alt={name}
            className="min-h-0 max-w-full flex-1 rounded-sm object-contain"
          />
          <figcaption className="flex flex-col gap-1.5 px-1 pt-3">
            {photo.caption ? (
              <span className="font-display text-lg font-semibold leading-snug">
                {photo.caption}
              </span>
            ) : null}
            <span className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
              <StatusBadge tone="neutral">{place}</StatusBadge>
              {formatDate(photo.takenOn ?? photo.publishedAt, i18n.language)}
              <span>{t('gallery.viewer.publishedBy', { name: photo.publishedBy })}</span>
            </span>
          </figcaption>
        </figure>
        <button
          type="button"
          className={roundButton}
          disabled={index === last}
          onClick={(event) => {
            event.stopPropagation();
            onIndex(index + 1);
          }}
          aria-label={t('gallery.viewer.next')}
          title={t('gallery.viewer.next')}
        >
          <NextIcon className="size-5" aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
