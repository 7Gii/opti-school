import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { StatusBadge } from '../../components/StatusBadge';
import { type Channel, CHANNELS } from '../recovery/recovery-api';
import {
  generateReportCards,
  openFile,
  REPORT_CARDS_KEY,
  sendReportCards,
  useReportCards,
} from './academics-api';
import { ghostButton } from './shared';

/** Tells the guardians that the report cards are ready: the cost first, then the sending. */
function SendForm({
  classId,
  periodId,
  onDone,
}: {
  classId: string;
  periodId: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<Channel>('SMS');
  const estimate = useQuery({
    // Outside the key of the list: sending must not ask for a new estimate.
    queryKey: ['report-card-estimate', classId, periodId, channel],
    queryFn: () => sendReportCards(classId, periodId, channel, true),
    retry: false,
    gcTime: 0,
  });
  const send = useMutation({
    mutationFn: () => sendReportCards(classId, periodId, channel, false),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: REPORT_CARDS_KEY }),
  });
  if (send.data)
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="font-medium">
          {t('academics.cards.sent', { count: send.data.queued })}
        </p>
        <div>
          <button type="button" className="btn" onClick={onDone}>
            {t('reminders.close')}
          </button>
        </div>
      </div>
    );
  const plan = estimate.data;
  const isShort = plan !== undefined && plan.cost > plan.balance;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">{t('academics.cards.sendHelp')}</p>
      <ChoicePills
        label={t('reminders.channel')}
        required
        options={CHANNELS.map((value) => ({ value, label: t(`reminders.channels.${value}`) }))}
        value={channel}
        onChange={setChannel}
      />
      <ErrorNote error={estimate.error ?? send.error} />
      {plan ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-fg-muted">{t('academics.cards.toTell')}</dt>
          <dd className="text-right font-medium tabular-nums">{plan.cardCount}</dd>
          <dt className="text-fg-muted">{t('reminders.messages')}</dt>
          <dd className="text-right font-medium tabular-nums">{plan.queued}</dd>
          <dt className="text-fg-muted">{t('reminders.withoutNumber')}</dt>
          <dd className="text-right font-medium tabular-nums">{plan.excludedCount}</dd>
          <dt className="text-fg-muted">{t('reminders.cost')}</dt>
          <dd className="text-right font-medium">
            <MoneyAmount amount={plan.cost} currencyCode={plan.currencyCode} />
          </dd>
          <dt className="text-fg-muted">{t('reminders.balance')}</dt>
          <dd className="text-right font-medium">
            <MoneyAmount amount={plan.balance} currencyCode={plan.currencyCode} />
          </dd>
        </dl>
      ) : null}
      {isShort ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('academics.cards.creditShort')}
        </p>
      ) : null}
      {plan?.queued === 0 ? (
        <p className="text-sm text-fg-muted">{t('academics.cards.nobody')}</p>
      ) : null}
      <div>
        <button
          type="button"
          className="btn"
          disabled={!plan || plan.queued === 0 || isShort || send.isPending}
          onClick={() => send.mutate()}
        >
          {t('academics.cards.sendSubmit')}
        </button>
      </div>
    </div>
  );
}

/** Report cards of a class for a period (US-52): made, opened one by one or together, sent. */
export function ReportCardsPanel({
  classId,
  periodId,
  canManage,
}: {
  classId: string;
  periodId: string;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const cards = useReportCards(classId, periodId);
  const [isSending, setIsSending] = useState(false);
  const generate = useMutation({
    mutationFn: () => generateReportCards(classId, periodId),
    onSuccess: (list) => queryClient.setQueryData([...REPORT_CARDS_KEY, classId, periodId], list),
  });
  const open = useMutation({ mutationFn: (attachmentId: string) => openFile(attachmentId) });
  const made = (cards.data?.items ?? []).filter((item) => item.attachmentId);
  const pending = made.filter((item) => item.status === 'GENERATED');
  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('academics.cards.title')}</h2>
        <div className="flex flex-wrap gap-2">
          {cards.data?.batchAttachmentId ? (
            <button
              type="button"
              className={ghostButton}
              disabled={open.isPending}
              onClick={() => open.mutate(cards.data.batchAttachmentId ?? '')}
            >
              {t('academics.cards.openAll')}
            </button>
          ) : null}
          {canManage && pending.length > 0 ? (
            <button type="button" className={ghostButton} onClick={() => setIsSending(true)}>
              {t('academics.cards.send')}
            </button>
          ) : null}
          {canManage ? (
            <button
              type="button"
              className="btn"
              disabled={generate.isPending}
              onClick={() => generate.mutate()}
            >
              {made.length > 0 ? t('academics.cards.generateAgain') : t('academics.cards.generate')}
            </button>
          ) : null}
        </div>
      </div>
      <p className="text-sm text-fg-muted">{t('academics.cards.help')}</p>
      {generate.isPending ? (
        <p role="status" className="text-sm">
          {t('academics.cards.generating')}
        </p>
      ) : null}
      <ErrorNote error={cards.error ?? generate.error ?? open.error} />
      {made.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">
          {made.map((item) => (
            <li
              key={item.enrollmentId}
              className="flex flex-wrap items-center justify-between gap-3 py-2"
            >
              <button
                type="button"
                className="text-left font-medium hover:underline"
                onClick={() => open.mutate(item.attachmentId ?? '')}
                aria-label={t('academics.cards.openNamed', { name: item.studentName })}
              >
                {item.studentName}
              </button>
              <span className="flex flex-wrap items-center gap-2">
                {!item.hasGuardianPhone ? (
                  <StatusBadge tone="neutral">{t('academics.cards.noPhone')}</StatusBadge>
                ) : null}
                <StatusBadge tone={item.status === 'SENT' ? 'success' : 'info'}>
                  {t(`academics.cards.status.${item.status ?? 'GENERATED'}`)}
                </StatusBadge>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {isSending ? (
        <Modal title={t('academics.cards.send')} onClose={() => setIsSending(false)}>
          <SendForm classId={classId} periodId={periodId} onDone={() => setIsSending(false)} />
        </Modal>
      ) : null}
    </section>
  );
}
