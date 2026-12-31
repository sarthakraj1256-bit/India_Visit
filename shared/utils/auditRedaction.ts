const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|apikey|api_key|authorization|cookie|credential|passport|ssn|cvv|cardnumber|card_number|privatekey|private_key/i;

const MAX_STRING_LEN = 300;
const MAX_KEYS = 25;

export type AuditScalarMap = Record<string, string | number | boolean | null>;

/**
 * Strips sensitive credential/PII keys and truncates oversized values before
 * writing audit metadata, previousValues, or newValues.
 */
export function redactAuditMap(
  input?: Record<string, unknown> | null
): AuditScalarMap | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: AuditScalarMap = {};
  let count = 0;

  for (const [key, rawVal] of Object.entries(input)) {
    if (count >= MAX_KEYS) break;
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
      count += 1;
      continue;
    }
    if (rawVal === null || rawVal === undefined) {
      out[key] = null;
    } else if (typeof rawVal === 'boolean' || typeof rawVal === 'number') {
      out[key] = Number.isFinite(rawVal) || typeof rawVal === 'boolean' ? rawVal : null;
    } else if (typeof rawVal === 'string') {
      // Mask obvious inline Bearer tokens or key prefixes inside free text
      const masked = rawVal
        .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
        .replace(/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED]')
        .replace(/sk-[A-Za-z0-9_-]{16,}/g, '[REDACTED]');
      out[key] =
        masked.length > MAX_STRING_LEN
          ? `${masked.slice(0, MAX_STRING_LEN)}…`
          : masked;
    } else if (Array.isArray(rawVal)) {
      out[key] = `[${rawVal.length} items]`;
    } else {
      out[key] = '[object]';
    }
    count += 1;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel) and properly RFC-4180 quotes values.
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
