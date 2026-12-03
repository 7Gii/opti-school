import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import {
  type Channel,
  CHANNELS,
  RECOVERY_KEY,
  type ReminderTarget,
  sendReminders,
} from './recovery-api';

/**
 * Reminder to the guardians of the students who still owe (US-26): the cost and the credit are
 * shown before anything leaves, and the message is the template of the school.
 */
export function ReminderForm({
  yearId,
  target,
  onDone,
}: {
  yearId: string;
  target: ReminderTarget;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [channel, setChannel] = useState<Channel>('SMS');
  const estimate = useQuery({
    queryKey: [...RECOVERY_KEY, 'estimate', yearId, channel, target],
    queryFn: () => sendReminders(yearId, channel, target, true),
    retry: false,
    gcTime: 0,
  });
  const send = useMutation({ mutationFn: () => sendReminders(yearId, channel, target, false) });

  if (send.data)
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="font-medium">
          {t('reminders.sent', { count: send.data.queued })}
        </p>
        {send.data.excludedCount > 0 ? (
          <p className="text-sm text-fg-muted">
            {t('reminders.excluded', { count: send.data.excludedCount })}
          </p>
        ) : null}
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
      <p className="text-sm text-fg-muted">{t('reminders.help')}</p>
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
          <dt className="text-fg-muted">{t('reminders.students')}</dt>
          <dd className="text-right font-medium tabular-nums">{plan.studentCount}</dd>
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
          {t('reminders.creditShort')}
        </p>
      ) : null}
      {plan?.queued === 0 ? <p className="text-sm text-fg-muted">{t('reminders.nobody')}</p> : null}
      <div>
        <button
          type="button"
          className="btn"
          disabled={!plan || plan.queued === 0 || isShort || send.isPending}
          onClick={() => send.mutate()}
        >
          {t('reminders.send')}
        </button>
      </div>
    </div>
  );
}
