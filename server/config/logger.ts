const REDACTED_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-firebase-appcheck',
  'token',
  'idtoken',
  'accesstoken',
  'refreshtoken',
  'password',
  'passcode',
  'secret',
  'apikey',
  'api_key',
  'gemini_api_key',
  'google_maps_server_api_key',
  'email',
  'contactemail',
  'phone',
  'passportnumber',
  'passportcountrycode',
  'nationalitycode',
  'emergencycontact',
  'dietarynotes',
  'accessibilitynotes',
  'deactivationreason',
]);

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/^Bearer\s+/i.test(value)) return 'Bearer [REDACTED]';
    if (value.length > 500) return `${value.slice(0, 500)}...[TRUNCATED]`;
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const CLOUD_SEVERITY: Record<LogLevel, string> = {
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
};

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(minLevel: LogLevel = 'info', silent = false): Logger {
  const write = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    if (silent || LEVEL_RANK[level] < LEVEL_RANK[minLevel]) return;
    const entry = {
      timestamp: new Date().toISOString(),
      severity: CLOUD_SEVERITY[level],
      message,
      ...(meta ? (redactValue(meta) as Record<string, unknown>) : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  };

  return {
    debug: (m, meta) => write('debug', m, meta),
    info: (m, meta) => write('info', m, meta),
    warn: (m, meta) => write('warn', m, meta),
    error: (m, meta) => write('error', m, meta),
  };
}
