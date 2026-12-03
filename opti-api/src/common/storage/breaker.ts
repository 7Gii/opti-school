import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';

const FAILURE_THRESHOLD = 5;
const OPEN_MS = 30_000;

interface State {
  failures: number;
  openUntil: number;
}
const states = new Map<string, State>();

/**
 * Circuit breaker of an external service (rules.md section 6): each call has a time limit;
 * after 5 failures in a row the service is left alone for 30 s and the caller gets
 * SERVICE_UNAVAILABLE at once.
 */
export async function guarded<T>(
  service: string,
  timeoutMs: number,
  call: () => Promise<T>,
): Promise<T> {
  const state = states.get(service) ?? { failures: 0, openUntil: 0 };
  states.set(service, state);
  if (state.openUntil > Date.now()) throw new AppError('SERVICE_UNAVAILABLE', 503);
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      call(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${service} timed out`)), timeoutMs);
      }),
    ]);
    state.failures = 0;
    return result;
  } catch (error) {
    // An answer of the application (file exists, not found) is not a failure of the service.
    if (error instanceof AppError) throw error;
    state.failures += 1;
    if (state.failures >= FAILURE_THRESHOLD) state.openUntil = Date.now() + OPEN_MS;
    logger.error({ err: error, service, failures: state.failures }, 'External service failed');
    throw new AppError('SERVICE_UNAVAILABLE', 503);
  } finally {
    clearTimeout(timer);
  }
}

export function resetBreakers(): void {
  states.clear();
}
