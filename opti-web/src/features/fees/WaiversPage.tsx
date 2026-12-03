import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { AddIcon, ReverseIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import { useFeeGrid, useProrataTypes, useWaivers, type Waiver } from './fees-api';
import { FeesTabs } from './FeesTabs';
import {
  AssignProrataForm,
  GrantWaiverForm,
  ProrataTypeForm,
  RevokeWaiverForm,
} from './WaiverForms';

type Dialog = { kind: 'grant' | 'type' | 'assign' } | { kind: 'revoke'; waiver: Waiver };

function WaiverTable({
  caption,
  waivers,
  currencyCode,
  canRevoke,
  onRevoke,
}: {
  caption: string;
  waivers: Waiver[];
  currencyCode: string;
  canRevoke: boolean;
  onRevoke: (waiver: Waiver) => void;
}) {
  const { t, i18n } = useTranslation();
  const detail = (waiver: Waiver) =>
    waiver.kind === 'PRORATA' ? (
      t('prorata.typeLabel', { name: waiver.prorataTypeName, rate: Number(waiver.rate) })
    ) : waiver.kind === 'DISCOUNT' ? (
      <>
        {waiver.feeTypeName} :{' '}
        <MoneyAmount amount={waiver.amount ?? '0'} currencyCode={currencyCode} />
      </>
    ) : waiver.kind === 'SCHOLARSHIP' ? (
      (waiver.feeTypeName ?? t('waivers.everyInstallment'))
    ) : (
      t('waivers.registrationNotOwed')
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-left text-fg-muted">
            {['student', 'class', 'kind', 'detail', 'grantedOn', 'status'].map((column) => (
              <th key={column} scope="col" className="px-2 py-2 font-medium first:pl-0">
                {t(`waivers.columns.${column}`)}
              </th>
            ))}
            {canRevoke ? (
              <th scope="col" className="py-2 pl-2 text-right font-medium">
                {t('table.actions')}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {waivers.map((waiver) => (
            <tr key={waiver.waiverId} className="border-b border-border last:border-b-0">
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                {waiver.studentName}
                <span className="block text-xs font-normal text-fg-muted">
                  {waiver.registrationNumber}
                </span>
              </th>
              <td className="px-2 py-2">{waiver.className}</td>
              <td className="px-2 py-2">{t(`waivers.kinds.${waiver.kind}`)}</td>
              <td className="px-2 py-2">{detail(waiver)}</td>
              <td className="px-2 py-2">{formatDate(waiver.grantedAt, i18n.language)}</td>
              <td className="px-2 py-2">
                <StatusBadge tone={waiver.isActive ? 'success' : 'neutral'}>
                  {waiver.isActive ? t('waivers.active') : t('waivers.revoked')}
                </StatusBadge>
                {waiver.revokeReason ? (
                  <span className="block text-xs text-fg-muted">{waiver.revokeReason}</span>
                ) : null}
              </td>
              {canRevoke ? (
                <td className="py-2 pl-2">
                  {waiver.isActive ? (
                    <RowActions>
                      <RowAction
                        icon={ReverseIcon}
                        label={t('waivers.revokeNamed', { name: waiver.studentName })}
                        tone="danger"
                        onClick={() => onRevoke(waiver)}
                      />
                    </RowActions>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Scholarships, discounts, protected registrations and prorata of the year (US-17, US-18). */
export function WaiversPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const grid = useFeeGrid(yearId);
  const waivers = useWaivers(yearId);
  const types = useProrataTypes();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const isOpen = year !== null && year.status !== 'CLOSED';
  const canGrant = isOpen && hasPermission(me, 'WAIVER_GRANT');
  const canManage = isOpen && hasPermission(me, 'FEE_MANAGE');
  const close = (): void => setDialog(null);
  const granted = (waivers.data ?? []).filter((waiver) => waiver.kind !== 'PRORATA');
  const prorata = (waivers.data ?? []).filter((waiver) => waiver.kind === 'PRORATA');
  const currencyCode = grid.data?.currencyCode ?? '';
  const title =
    dialog?.kind === 'grant'
      ? t('waivers.grantOpen')
      : dialog?.kind === 'type'
        ? t('prorata.addType')
        : dialog?.kind === 'assign'
          ? t('prorata.assign')
          : t('waivers.revoke');

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('waivers.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('waivers.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <FeesTabs />
      </header>
      <ErrorNote error={grid.error ?? waivers.error ?? types.error} />

      <section aria-labelledby="waivers-title" className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="waivers-title" className="text-lg font-semibold">
              {t('waivers.listTitle')}
            </h2>
            <p className="text-sm text-fg-muted">{t('waivers.listHelp')}</p>
          </div>
          {canGrant ? (
            <button type="button" className="btn" onClick={() => setDialog({ kind: 'grant' })}>
              <AddIcon className="size-4" aria-hidden />
              {t('waivers.grantOpen')}
            </button>
          ) : null}
        </div>
        {granted.length === 0 && waivers.data ? (
          <EmptyState title={t('waivers.none')}>
            {canGrant ? t('waivers.noneHelp') : t('waivers.noneAsk')}
          </EmptyState>
        ) : (
          <WaiverTable
            caption={t('waivers.listTitle')}
            waivers={granted}
            currencyCode={currencyCode}
            canRevoke={canGrant}
            onRevoke={(waiver) => setDialog({ kind: 'revoke', waiver })}
          />
        )}
      </section>

      <section aria-labelledby="prorata-title" className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="prorata-title" className="text-lg font-semibold">
              {t('prorata.title')}
            </h2>
            <p className="text-sm text-fg-muted">{t('prorata.help')}</p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-full border-[1.5px] border-input-border px-4 py-2 text-sm font-medium hover:bg-surface-2"
                onClick={() => setDialog({ kind: 'type' })}
              >
                {t('prorata.addType')}
              </button>
              {types.data?.some((type) => type.isActive) ? (
                <button type="button" className="btn" onClick={() => setDialog({ kind: 'assign' })}>
                  {t('prorata.assign')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {types.data?.length ? (
          <ul aria-label={t('prorata.types')} className="flex flex-wrap gap-2">
            {types.data.map((type) => (
              <li
                key={type.prorataTypeId}
                className="rounded-full border-[1.5px] border-input-border px-3 py-1 text-sm"
              >
                {t('prorata.typeLabel', { name: type.name, rate: Number(type.rate) })}
              </li>
            ))}
          </ul>
        ) : types.data ? (
          <p className="text-sm text-fg-muted">{t('prorata.noType')}</p>
        ) : null}
        {prorata.length > 0 ? (
          <WaiverTable
            caption={t('prorata.history')}
            waivers={prorata}
            currencyCode={currencyCode}
            canRevoke={canManage}
            onRevoke={(waiver) => setDialog({ kind: 'revoke', waiver })}
          />
        ) : null}
      </section>

      {dialog && year && grid.data ? (
        <Modal title={title} onClose={close}>
          {dialog.kind === 'grant' ? (
            <GrantWaiverForm yearId={year.schoolYearId} grid={grid.data} onDone={close} />
          ) : dialog.kind === 'revoke' ? (
            <RevokeWaiverForm waiver={dialog.waiver} onDone={close} />
          ) : dialog.kind === 'type' ? (
            <ProrataTypeForm onDone={close} />
          ) : (
            <AssignProrataForm
              yearId={year.schoolYearId}
              types={types.data ?? []}
              waivers={waivers.data ?? []}
              onDone={close}
            />
          )}
        </Modal>
      ) : null}
    </div>
  );
}
