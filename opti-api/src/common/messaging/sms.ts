import { env } from '../../config/env.js';
import { isMessagingSimulated, sendMessage } from './brevo.js';
import { logger } from '../logger.js';

export interface Sms {
  to: string;
  template: string;
  text: string;
}

/** True when a text message of the platform can leave: simulated, or a Brevo SMS sender set. */
export function canSendSms(): boolean {
  return isMessagingSimulated() || Boolean(env().BREVO_SMS_SENDER);
}

/**
 * Text message of the platform itself (invitation of an account without e-mail): paid by the
 * platform, never debited from a school. Under messagingLog the body goes to the logs, so a
 * developer reads the link there; the messages of a school go through modules/messaging.
 */
export async function sendSms(sms: Sms): Promise<void> {
  if (isMessagingSimulated()) {
    logger.info({ sms: { template: sms.template, body: sms.text } }, 'SMS not sent (messagingLog)');
    return;
  }
  await sendMessage({ channel: 'SMS', to: sms.to, template: sms.template, text: sms.text });
}
