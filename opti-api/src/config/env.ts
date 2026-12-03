import { z } from 'zod';

export const APP_STAGES = ['development', 'staging', 'production'] as const;
export type AppStage = (typeof APP_STAGES)[number];

const emptyToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_STAGE: z.enum(APP_STAGES).default('development'),
    PORT: z.coerce.number().int().positive().default(3320),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    APP_VERSION: optionalString,

    DATABASE_URL: z.string().min(1).default('postgres://postgres:supersecret@localhost:5570/opti'),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
    REDIS_URL: z.string().min(1).default('redis://localhost:6510'),

    CORS_ORIGIN: z.string().min(1).default('http://localhost:5320'),
    WEB_APP_URL: z.string().min(1).default('http://localhost:5320'),
    JWT_SECRET: optionalString,
    // Public address of this API: the local storage driver signs its download links on it.
    API_PUBLIC_URL: z.string().min(1).default('http://localhost:3320'),

    STORAGE_DRIVER: z.enum(['local', 'gcs']).default('local'),
    STORAGE_LOCAL_DIR: z.string().min(1).default('./storage'),
    STORAGE_KEY_PREFIX: z
      .string()
      .regex(/^[a-z0-9-]+\/$/, 'STORAGE_KEY_PREFIX must end with a slash')
      .default('opti-school/'),
    MANAGED_GCS_BUCKET: optionalString,
    MANAGED_GCS_KEY_JSON: optionalString,
    STORAGE_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    FILE_MAX_SIZE_MB: z.coerce.number().int().min(1).max(50).default(10),

    BREVO_API_KEY: optionalString,
    BREVO_FROM: optionalString,
    BREVO_SMS_SENDER: optionalString,
    BREVO_WHATSAPP_SENDER: optionalString,
    // Approved WhatsApp templates of the Brevo account: KIND=id, comma separated.
    BREVO_WHATSAPP_TEMPLATE_IDS: optionalString,

    CLAMAV_HOST: optionalString,
    CLAMAV_PORT: z.coerce.number().int().positive().default(3310),

    // Calling code given to a phone number typed without its international prefix (Guinea).
    DEFAULT_CALLING_CODE: z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .default('224'),

    // Public page /register (US-55): closed unless switched on.
    SELF_REGISTRATION_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    // Countries a school may register from, ISO 3166-1 alpha-2, comma separated.
    OPEN_COUNTRIES: z
      .string()
      .regex(/^[A-Z]{2}(,[A-Z]{2})*$/)
      .default('GN'),

    DEFAULT_THEME: z.string().min(1).default('encre'),
  })
  // Production removes every emulation (rules.md section 11): what an emulation stands in for
  // must then be configured, or the API refuses to start.
  .superRefine((env, ctx) => {
    if (env.APP_STAGE !== 'production') return;
    const missing = (key: string, reason: string): void => {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} is required in production: ${reason}`,
      });
    };
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32)
      missing('JWT_SECRET', 'at least 32 characters');
    if (env.STORAGE_DRIVER !== 'gcs')
      missing('STORAGE_DRIVER', 'gcs only, the local driver is an emulation');
    if (!env.MANAGED_GCS_BUCKET) missing('MANAGED_GCS_BUCKET', 'private bucket of the files');
    if (!env.BREVO_API_KEY) missing('BREVO_API_KEY', 'e-mails, SMS and WhatsApp');
    if (!env.CLAMAV_HOST) missing('CLAMAV_HOST', 'antivirus of the uploaded files');
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid configuration: ${details}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Configuration of the running process, parsed once. */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
