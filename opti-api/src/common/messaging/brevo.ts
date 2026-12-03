import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';
import { guarded } from '../storage/breaker.js';

const SMS_URL = 'https://api.brevo.com/v3/transactionalSMS/send';
const WHATSAPP_URL = 'https://api.brevo.com/v3/whatsapp/sendMessage';
const TIMEOUT_MS = 8000;

export interface OutgoingMessage {
  channel: 'SMS' | 'WHATSAPP';
  /** Phone in E.164. */
  to: string;
  /** Stable code of the message kind, for the logs: never its content. */
  template: string;
  text: string;
  /** Values of the WhatsApp template approved for this kind. */
  variables?: Record<string, string>;
  /** Address Brevo calls with the delivery status of this SMS. */
  statusUrl?: string;
}

export interface SendReceipt {
  /** Id of the message at Brevo; null for a simulated send. */
  providerMessageId: string | null;
  simulated: boolean;
}

/** True when SMS and WhatsApp are written to the logs instead of sent (emulation messagingLog). */
export const isMessagingSimulated = (): boolean =>
  emulationFor(env().APP_STAGE, env()).messagingLog;

/**
 * Ids of the WhatsApp templates approved on the Brevo account, by message kind
 * (BREVO_WHATSAPP_TEMPLATE_IDS=PAYMENT_REMINDER=12,ABSENCE_ALERT=13). WhatsApp refuses a
 * message a business starts with free text: without an approved template the kind cannot leave.
 */
export function whatsappTemplateId(template: string): number | null {
  for (const pair of (env().BREVO_WHATSAPP_TEMPLATE_IDS ?? '').split(',')) {
    const [code, id] = pair.split('=');
    if (code?.trim() === template && id && /^\d+$/.test(id.trim())) return Number(id.trim());
  }
  return null;
}

/** Whether a channel can carry this kind of message right now. */
export function channelBlocker(channel: 'SMS' | 'WHATSAPP', template: string): string | null {
  if (isMessagingSimulated()) return null;
  if (channel === 'SMS') return env().BREVO_SMS_SENDER ? null : 'SMS_SENDER_MISSING';
  if (!env().BREVO_WHATSAPP_SENDER) return 'WHATSAPP_SENDER_MISSING';
  return whatsappTemplateId(template) === null ? 'WHATSAPP_TEMPLATE_MISSING' : null;
}

async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'api-key': env().BREVO_API_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status >= 400 && response.status < 500 && response.status !== 429) {
    // Brevo refuses this message for good (number, sender, template): no retry will change it.
    logger.error({ status: response.status }, 'Brevo refused the message');
    throw new AppError('MESSAGE_REFUSED', 422, 'The provider refused the message');
  }
  if (!response.ok) throw new Error(`Brevo answered ${response.status}`);
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

/**
 * Sends one SMS or one WhatsApp message through the Brevo account of the platform. A refusal
 * of Brevo is MESSAGE_REFUSED (final); a network failure or a 5xx is SERVICE_UNAVAILABLE
 * (the caller retries). Under messagingLog nothing leaves: the log names the kind only.
 */
export async function sendMessage(message: OutgoingMessage): Promise<SendReceipt> {
  if (isMessagingSimulated()) {
    logger.info(
      { message: { channel: message.channel, template: message.template } },
      'Message not sent (messagingLog)',
    );
    return { providerMessageId: null, simulated: true };
  }
  const blocker = channelBlocker(message.channel, message.template);
  if (blocker) throw new AppError(blocker, 409, 'Channel not configured');
  const recipient = message.to.replace(/^\+/, '');
  const answer = await guarded('brevo-messaging', TIMEOUT_MS + 1000, () =>
    message.channel === 'SMS'
      ? post(SMS_URL, {
          sender: env().BREVO_SMS_SENDER,
          recipient,
          content: message.text,
          type: 'transactional',
          tag: message.template,
          ...(message.statusUrl ? { webUrl: message.statusUrl } : {}),
        })
      : post(WHATSAPP_URL, {
          senderNumber: env().BREVO_WHATSAPP_SENDER,
          contactNumbers: [recipient],
          templateId: whatsappTemplateId(message.template),
          params: message.variables ?? {},
        }),
  );
  const id = answer.messageId;
  return {
    providerMessageId: typeof id === 'string' || typeof id === 'number' ? String(id) : null,
    simulated: false,
  };
}
