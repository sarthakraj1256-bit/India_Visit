import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: z.string().url().optional(),
  ALLOWED_ORIGINS: z.string().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL_CHAT: z.string().default('gemini-helium'),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_DATABASE_ID: z.string().optional(),
  APP_CHECK_ENFORCED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  REQUIRE_PRIVILEGED_MFA: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  ENABLE_ADMIN_FIRESTORE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  CMS_SCHEDULER_SECRET: z.string().min(16).optional(),
});

export type AppEnv = Omit<z.infer<typeof envSchema>, 'ALLOWED_ORIGINS'> & {
  allowedOrigins: string[];
};

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse({
    NODE_ENV: raw.NODE_ENV,
    PORT: raw.PORT,
    APP_URL: raw.APP_URL || undefined,
    ALLOWED_ORIGINS: raw.ALLOWED_ORIGINS ?? '',
    LOG_LEVEL: raw.LOG_LEVEL,
    GEMINI_API_KEY: raw.GEMINI_API_KEY || undefined,
    GEMINI_MODEL_CHAT: raw.GEMINI_MODEL_CHAT || undefined,
    FIREBASE_PROJECT_ID: raw.FIREBASE_PROJECT_ID || undefined,
    FIREBASE_DATABASE_ID: raw.FIREBASE_DATABASE_ID || undefined,
    APP_CHECK_ENFORCED: raw.APP_CHECK_ENFORCED,
    REQUIRE_PRIVILEGED_MFA: raw.REQUIRE_PRIVILEGED_MFA,
    ENABLE_ADMIN_FIRESTORE: raw.ENABLE_ADMIN_FIRESTORE,
    CMS_SCHEDULER_SECRET: raw.CMS_SCHEDULER_SECRET || undefined,
  });

  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid server environment configuration for keys: ${fields}`);
  }

  const normalizeOrigin = (value: string): string => {
    const trimmed = value.trim().replace(/\/$/, '');
    if (trimmed === '*') {
      return '*';
    }
    try {
      const parsedUrl = new URL(trimmed);
      if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
        return parsedUrl.origin;
      }
    } catch {
      // Keep original trimmed value if not a full URL
    }
    return trimmed;
  };

  const originSet = new Set<string>();
  if (parsed.data.APP_URL) {
    originSet.add(normalizeOrigin(parsed.data.APP_URL));
  }
  for (const part of parsed.data.ALLOWED_ORIGINS.split(',')) {
    const normalized = normalizeOrigin(part);
    if (normalized) {
      if (
        normalized === '*' &&
        (parsed.data.NODE_ENV === 'production' || parsed.data.NODE_ENV === 'staging')
      ) {
        throw new Error('Wildcard ALLOWED_ORIGINS=* is prohibited in staging and production.');
      }
      originSet.add(normalized);
    }
  }

  if (parsed.data.NODE_ENV === 'development' || parsed.data.NODE_ENV === 'test') {
    originSet.add('http://localhost:3000');
    originSet.add('http://127.0.0.1:3000');
  }

  return {
    ...parsed.data,
    allowedOrigins: Array.from(originSet),
  };
}
