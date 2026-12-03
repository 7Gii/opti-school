export type Channel = 'SMS' | 'WHATSAPP';
export const CHANNELS = ['SMS', 'WHATSAPP'] as const;

// GSM 03.38 basic set; the extension characters count double.
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€';

/**
 * Billed units of a message: SMS segments (160 characters, 153 each once split; 70 and 67 as
 * soon as one character is outside the GSM alphabet, such as ê or ç), one unit per WhatsApp
 * message.
 */
export function countUnits(channel: Channel, text: string): number {
  if (channel === 'WHATSAPP') return 1;
  let septets = 0;
  let unicode = false;
  for (const character of text) {
    if (GSM_BASIC.includes(character)) septets += 1;
    else if (GSM_EXTENDED.includes(character)) septets += 2;
    else unicode = true;
  }
  if (unicode) {
    const length = text.length;
    return length <= 70 ? 1 : Math.ceil(length / 67);
  }
  return septets <= 160 ? 1 : Math.ceil(septets / 153);
}

/** Amount in hundredths, so that prices multiply without floating point drift. */
export const toCents = (amount: string | number): number => Math.round(Number(amount) * 100);
export const fromCents = (cents: number): number => cents / 100;
