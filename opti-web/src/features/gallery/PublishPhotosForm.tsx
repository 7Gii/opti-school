import { useQueryClient } from '@tanstack/react-query';
import { type DragEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RequiredMark } from '../../components/RequiredMark';
import { RowAction } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { GalleryIcon, RemoveIcon } from '../../icons';
import { PICTURE_ACCEPT, PICTURE_TYPES } from '../../lib/pictures';
import { formatBytes } from '../settings/StorageCard';
import { GALLERY_KEY, publishPhoto } from './gallery-api';

/** Same limit as the API: a heavier file is refused before it leaves the browser. */
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
/** Photos sent in one go: each is its own request, so the sheet stays short to follow. */
export const MAX_PHOTOS = 20;

interface Picked {
  /** Tells two files apart, and the same file chosen twice. */
  id: string;
  file: File;
  preview: string;
  /** The server refused it: it stays in the list so the sender can try again. */
  hasFailed: boolean;
}

const idOf = (file: File): string => `${file.name}|${file.size}|${file.lastModified}`;

/**
 * Publishes one or several photos at once for the whole school or one class (US-06): one zone
 * to click or to drop files on, the chosen pictures shown before they leave, then one request
 * per photo with its progress. A photo the server refuses stays in the list.
 */
export function PublishPhotosForm({
  yearId,
  classes,
  onDone,
}: {
  yearId: string;
  classes: { value: string; label: string }[];
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [takenOn, setTakenOn] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  // The previews live in the browser only: their links are given back when the sheet closes.
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const links = previews.current;
    return () => {
      for (const link of links) URL.revokeObjectURL(link);
    };
  }, []);
  const forget = (item: Picked): void => {
    URL.revokeObjectURL(item.preview);
    previews.current.delete(item.preview);
  };

  const add = (files: File[]): void => {
    const known = new Set(picked.map((item) => item.id));
    const kept: Picked[] = [];
    const problems: string[] = [];
    for (const file of files) {
      if (known.has(idOf(file))) continue;
      if (!PICTURE_TYPES.includes(file.type)) {
        problems.push(`${file.name} : ${t('errors.PICTURE_TYPE_REFUSED')}`);
      } else if (file.size > MAX_PHOTO_BYTES) {
        problems.push(`${file.name} : ${t('errors.FILE_TOO_LARGE')}`);
      } else if (picked.length + kept.length >= MAX_PHOTOS) {
        problems.push(t('gallery.publish.tooMany', { max: MAX_PHOTOS }));
        break;
      } else {
        const preview = URL.createObjectURL(file);
        previews.current.add(preview);
        kept.push({ id: idOf(file), file, preview, hasFailed: false });
        known.add(idOf(file));
      }
    }
    setRefused(problems.length > 0 ? problems.join(' ') : null);
    if (kept.length > 0) setPicked([...picked, ...kept]);
  };
  const remove = (item: Picked): void => {
    forget(item);
    setPicked(picked.filter((other) => other.id !== item.id));
  };
  const drop = (event: DragEvent<HTMLLabelElement>): void => {
    event.preventDefault();
    add([...event.dataTransfer.files]);
  };

  async function publish(): Promise<void> {
    const queue = picked;
    const failed: Picked[] = [];
    let lastError: unknown = null;
    setFailure(null);
    for (const [index, item] of queue.entries()) {
      setProgress({ done: index + 1, total: queue.length });
      try {
        await publishPhoto({ yearId, classId, caption, takenOn, file: item.file });
        forget(item);
      } catch (error) {
        lastError = error;
        failed.push({ ...item, hasFailed: true });
      }
    }
    setProgress(null);
    await queryClient.invalidateQueries({ queryKey: GALLERY_KEY });
    if (failed.length === 0) {
      onDone();
      return;
    }
    setPicked(failed);
    setFailure(lastError);
  }

  const isSending = progress !== null;
  const isMissing = isChecked && picked.length === 0;
  const totalBytes = picked.reduce((sum, item) => sum + item.file.size, 0);
  const error = refused ?? (isMissing ? t('validation.required') : null);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (picked.length > 0 && !isSending) void publish();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span id={`${id}-label`} className="text-sm font-medium">
          {t('gallery.publish.file')}
          <RequiredMark />
        </span>
        <label
          htmlFor={id}
          onDragOver={(event) => event.preventDefault()}
          onDrop={drop}
          className={`flex cursor-pointer items-center gap-4 rounded-xl border-[1.5px] border-dashed bg-surface p-3 hover:bg-surface-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${error ? 'border-danger' : 'border-input-border'}`}
        >
          <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-pastel text-pastel-fg">
            <GalleryIcon className="size-6" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">
              {picked.length > 0 ? t('gallery.publish.add') : t('gallery.publish.choose')}
            </span>
            <span id={`${id}-hint`} className="text-xs text-fg-muted">
              {t('gallery.publish.fileHint', { max: MAX_PHOTOS })}
            </span>
          </span>
          <input
            id={id}
            type="file"
            multiple
            required
            accept={PICTURE_ACCEPT}
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
            aria-invalid={error ? true : undefined}
            className="sr-only"
            disabled={isSending}
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              // The same file can then be chosen again after it was taken off the list.
              event.target.value = '';
            }}
          />
        </label>
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {picked.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-fg-muted">
            {t('gallery.publish.selected', { count: picked.length })} ·{' '}
            {formatBytes(totalBytes, i18n.language)}
          </p>
          <ul
            aria-label={t('gallery.publish.file')}
            className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2"
          >
            {picked.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface p-2"
              >
                <img
                  src={item.preview}
                  alt=""
                  className="size-12 shrink-0 rounded-lg object-cover"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{item.file.name}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    {formatBytes(item.file.size, i18n.language)}
                    {item.hasFailed ? (
                      <StatusBadge tone="danger">{t('gallery.publish.notSent')}</StatusBadge>
                    ) : null}
                  </span>
                </span>
                <RowAction
                  icon={RemoveIcon}
                  tone="danger"
                  label={t('gallery.publish.remove', { name: item.file.name })}
                  disabled={isSending}
                  onClick={() => remove(item)}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <TextField
        label={t('gallery.publish.caption')}
        help={picked.length > 1 ? t('gallery.publish.captionHelp') : undefined}
        maxLength={200}
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SearchableSelect
          label={t('gallery.publish.class')}
          options={classes}
          value={classId}
          onChange={setClassId}
          placeholder={t('gallery.wholeSchool')}
          clearLabel={t('gallery.wholeSchool')}
        />
        <TextField
          label={t('gallery.publish.takenOn')}
          type="date"
          value={takenOn}
          onChange={(event) => setTakenOn(event.target.value)}
        />
      </div>
      {failure ? (
        <div className="flex flex-col gap-1">
          <p role="alert" className="text-sm font-medium text-danger">
            {t('gallery.publish.failed', { count: picked.length })}
          </p>
          <ErrorNote error={failure} />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn" disabled={isSending}>
          {picked.length > 1
            ? t('gallery.publish.submitMany', { count: picked.length })
            : t('gallery.publish.submit')}
        </button>
        {progress ? (
          <p role="status" className="text-sm text-fg-muted">
            {t('gallery.publish.progress', progress)}
          </p>
        ) : null}
      </div>
    </form>
  );
}
