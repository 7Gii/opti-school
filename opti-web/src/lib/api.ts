/** Base URL of the API, baked at build time (VITE_API_URL), local API by default. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3320';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    /** Seconds to wait, from the Retry-After header of a limited request. */
    readonly retryAfterSeconds?: number,
    /** What the API adds to the code, such as the reason of a refused brand colour. */
    readonly details?: unknown,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Sent as JSON; a FormData goes as it is (file upload). */
  body?: unknown;
  /** Access token, kept in memory only (rules.md section 6). */
  token?: string | null;
  /** Sends and receives the refresh cookie: the auth routes only. */
  withCredentials?: boolean;
  /** Extra request headers, such as the Idempotency-Key of a public form. */
  headers?: Record<string, string>;
}

/** Calls the API; errors carry its stable code, translated by the screen. */
export async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  const isForm = options.body instanceof FormData;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body === undefined || isForm ? {} : { 'Content-Type': 'application/json' }),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...options.headers,
      },
      body:
        options.body === undefined
          ? undefined
          : isForm
            ? (options.body as FormData)
            : JSON.stringify(options.body),
      credentials: options.withCredentials ? 'include' : 'omit',
    });
  } catch {
    throw new ApiError('NETWORK', 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string; details?: unknown };
    const retryAfter = Number(response.headers.get('Retry-After'));
    throw new ApiError(
      body.code ?? 'INTERNAL_ERROR',
      response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      body.details,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const getJson = <T>(path: string): Promise<T> => requestJson<T>(path);
