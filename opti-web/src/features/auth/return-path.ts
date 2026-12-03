/**
 * Screen asked before the sign-in, such as the link of a QR code of the day, to open after it.
 * Only a path of this application: never another site.
 */
export function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
}
