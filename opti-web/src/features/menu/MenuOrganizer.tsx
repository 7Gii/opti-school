import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { groupOf, NAV_GROUPS, type RankedNavItem } from '../../app/navigation';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { ChevronDownIcon, ChevronUpIcon } from '../../icons';
import { saveMenu } from '../auth/session';

interface MenuOrganizerProps {
  /** Entries the account may see, in its current order, the hidden ones included. */
  items: RankedNavItem[];
  hidden: string[];
  onClose: () => void;
}

/**
 * "Organise my menu" (US-03): the account reorders its entries and hides those it does not use.
 * The order is kept on the account; hiding an entry changes no permission.
 */
export function MenuOrganizer({ items, hidden, onClose }: MenuOrganizerProps) {
  const { t } = useTranslation();
  const [order, setOrder] = useState(items);
  const [hiddenPaths, setHiddenPaths] = useState(hidden);
  const save = useMutation({
    mutationFn: () => saveMenu({ order: order.map((item) => item.path), hidden: hiddenPaths }),
    onSuccess: onClose,
  });

  // An entry moves inside its block only: it trades places with its neighbour of that block.
  const move = (item: RankedNavItem, step: -1 | 1): void => {
    const block = order.filter((other) => groupOf(other) === groupOf(item));
    const neighbour = block[block.indexOf(item) + step];
    if (!neighbour) return;
    setOrder(
      order.map((other) => (other === item ? neighbour : other === neighbour ? item : other)),
    );
  };
  const toggle = (path: string): void =>
    setHiddenPaths(
      hiddenPaths.includes(path)
        ? hiddenPaths.filter((item) => item !== path)
        : [...hiddenPaths, path],
    );

  return (
    <Modal title={t('menu.organize')} onClose={onClose}>
      <p className="text-sm text-fg-muted">{t('menu.help')}</p>
      {NAV_GROUPS.map((group) => {
        const block = order.filter((item) => groupOf(item) === group);
        if (block.length === 0) return null;
        return (
          <section key={group} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{t(`nav.groups.${group}`)}</h3>
            <ol className="flex flex-col gap-1">
              {block.map((item, index) => {
                const label = t(item.labelKey);
                const isShown = !hiddenPaths.includes(item.path);
                return (
                  <li
                    key={item.path}
                    className="flex items-center gap-2 rounded-xl border border-border px-3 py-1.5"
                  >
                    <item.icon className="size-4 shrink-0 text-fg-muted" aria-hidden />
                    <span
                      className={`flex-1 text-sm ${isShown ? '' : 'text-fg-muted line-through'}`}
                    >
                      {label}
                    </span>
                    <label className="flex items-center gap-1.5 text-xs text-fg-muted">
                      <input
                        type="checkbox"
                        checked={isShown}
                        onChange={() => toggle(item.path)}
                        aria-label={t('menu.show', { entry: label })}
                      />
                      {t('menu.shown')}
                    </label>
                    <button
                      type="button"
                      onClick={() => move(item, -1)}
                      disabled={index === 0}
                      aria-label={t('menu.up', { entry: label })}
                      title={t('menu.up', { entry: label })}
                      className="rounded-full p-1 hover:bg-surface-2 disabled:opacity-30"
                    >
                      <ChevronUpIcon className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(item, 1)}
                      disabled={index === block.length - 1}
                      aria-label={t('menu.down', { entry: label })}
                      title={t('menu.down', { entry: label })}
                      className="rounded-full p-1 hover:bg-surface-2 disabled:opacity-30"
                    >
                      <ChevronDownIcon className="size-4" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {t('menu.save')}
        </button>
        <button
          type="button"
          className="rounded-full px-3 py-2 text-sm font-medium hover:bg-surface-2"
          onClick={() => {
            setOrder([...items].sort((a, b) => a.defaultRank - b.defaultRank));
            setHiddenPaths([]);
          }}
        >
          {t('menu.reset')}
        </button>
      </div>
    </Modal>
  );
}
