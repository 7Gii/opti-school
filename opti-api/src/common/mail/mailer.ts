import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';

export interface Mail {
  to: string;
  /** Stable code of the message, for the logs: never its content. */
  template: string;
  subject: string;
  text: string;
  /** HTML version, from renderMail (common/mail/layout.ts); the text version stays beside it. */
  html?: string;
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 8000;

/** "Name <address>" of BREVO_FROM. */
function sender(): { name?: string; email: string } {
  const from = env().BREVO_FROM ?? '';
  const match = /^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/.exec(from);
  if (match?.[2]) return { name: (match[1] ?? '').trim() || undefined, email: match[2].trim() };
  if (!from) throw new AppError('MAIL_NOT_CONFIGURED', 500, 'BREVO_FROM is missing');
  return { email: from.trim() };
}

/**
 * Transactional e-mail through Brevo. Without BREVO_API_KEY outside production (emulation
 * mailLog) the message is written to the logs instead, so a developer reads the code or the link
 * there. The outbox, the templates of the schools and the credit come with step 0.7.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const config = env();
  if (emulationFor(config.APP_STAGE, config).mailLog) {
    logger.info(
      { mail: { template: mail.template, body: mail.text } },
      'E-mail not sent (mailLog)',
    );
    return;
  }
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': config.BREVO_API_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({
      sender: sender(),
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      ...(mail.html ? { htmlContent: mail.html } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    logger.error({ template: mail.template, status: response.status }, 'Brevo refused the e-mail');
    throw new AppError('MAIL_FAILED', 502, 'The e-mail could not be sent');
  }
}
