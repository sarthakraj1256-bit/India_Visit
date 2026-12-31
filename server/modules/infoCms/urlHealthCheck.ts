import dns from 'node:dns/promises';
import net from 'node:net';
import type { CmsLinkCheckOutcome, UrlHealthCheckResult } from '../../../shared/types/infoCms';

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<ResolvedAddress[]>;
export type FetchFn = typeof fetch;

export interface UrlHealthCheckOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: FetchFn;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_REDIRECTS = 3;
const MAX_URL_LENGTH = 512;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.corp',
];

function parseIpv4Octets(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIpv4(ip: string): boolean {
  const o = parseIpv4Octets(ip);
  if (!o) return true;
  const [a, b, c] = o;
  // 0.0.0.0/8 ("this" network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-grade NAT RFC 6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true;
  // 192.168.0.0/16 (RFC 1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  if (a >= 224) return true;
  return false;
}

function expandIpv6ToWords(rawIp: string): number[] | null {
  let ip = rawIp.toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) into two hex words
  if (ip.includes('.')) {
    const lastColon = ip.lastIndexOf(':');
    if (lastColon === -1) return null;
    const v4Part = ip.slice(lastColon + 1);
    const octets = parseIpv4Octets(v4Part);
    if (!octets) return null;
    const w1 = ((octets[0] << 8) | octets[1]).toString(16);
    const w2 = ((octets[2] << 8) | octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${w1}:${w2}`;
  }

  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0) return null;
  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const words: number[] = [];
  for (const h of full) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    words.push(Number.parseInt(h, 16));
  }
  return words;
}

function isBlockedIpv6(ip: string): boolean {
  const words = expandIpv6ToWords(ip);
  if (!words) return true;
  const [w0, w1, w2, w3, w4, w5, w6, w7] = words;

  // ::/128 (unspecified) or ::1/128 (loopback)
  const firstSevenZero = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0 && w6 === 0;
  if (firstSevenZero && (w7 === 0 || w7 === 1)) return true;

  // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
  const firstFiveZero = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0;
  if (firstFiveZero && (w5 === 0xffff || w5 === 0)) {
    const embeddedV4 = `${(w6 >> 8) & 0xff}.${w6 & 0xff}.${(w7 >> 8) & 0xff}.${w7 & 0xff}`;
    return isBlockedIpv4(embeddedV4);
  }

  // fc00::/7 (Unique Local Address)
  if ((w0 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local)
  if ((w0 & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((w0 & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (w0 === 0x2001 && w1 === 0x0db8) return true;
  // 64:ff9b::/96 (NAT64 well-known prefix embedding IPv4)
  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    const embeddedV4 = `${(w6 >> 8) & 0xff}.${w6 & 0xff}.${(w7 >> 8) & 0xff}.${w7 & 0xff}`;
    return isBlockedIpv4(embeddedV4);
  }

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  // Treat malformed IP literals as blocked
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  if (BLOCKED_HOST_SUFFIXES.some((s) => lower.endsWith(s))) return true;
  return false;
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

async function defaultDnsLookup(hostname: string): Promise<ResolvedAddress[]> {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
}

export interface TargetValidationOutcome {
  allowed: boolean;
  parsed?: URL;
  error?: string;
}

export async function validateSafeHttpsTarget(
  rawUrl: string,
  dnsLookup: DnsLookupFn = defaultDnsLookup
): Promise<TargetValidationOutcome> {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    return { allowed: false, error: 'URL is empty or exceeds maximum allowed length (512).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, error: 'URL syntax is invalid.' };
  }

  if (parsed.protocol !== 'https:') {
    return { allowed: false, error: 'Only HTTPS URLs are permitted for health checks.' };
  }
  if (parsed.username || parsed.password) {
    return { allowed: false, error: 'URLs with embedded credentials are not permitted.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { allowed: false, error: 'Only standard HTTPS port 443 is permitted.' };
  }

  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (isBlockedHostname(host)) {
    return { allowed: false, error: 'Host is restricted and cannot be checked.' };
  }

  // Literal IP check
  if (net.isIP(host) !== 0) {
    if (isBlockedIpAddress(host)) {
      return { allowed: false, error: 'Private, loopback, or link-local IP addresses are blocked.' };
    }
    return { allowed: true, parsed };
  }

  // DNS resolution validation prior to connecting
  let records: ResolvedAddress[];
  try {
    records = await dnsLookup(host);
  } catch {
    return {
      allowed: false,
      error: 'DNS lookup failed for the target hostname.',
    };
  }

  if (!records || records.length === 0) {
    return { allowed: false, error: 'Target hostname did not resolve to any IP address.' };
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      return {
        allowed: false,
        error: 'Target hostname resolves to a restricted private or metadata IP address.',
      };
    }
  }

  return { allowed: true, parsed };
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name ?? '';
  const code = (err as { code?: string }).code ?? '';
  return name === 'AbortError' || name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT';
}

function cancelBodySafely(response: Response): void {
  try {
    if (response.body && !response.bodyUsed) {
      void response.body.cancel().catch(() => undefined);
    }
  } catch {
    // Ignore body cancellation errors
  }
}

/**
 * Performs an SSRF-hardened reachability check on an official HTTPS source URL.
 *
 * IMPORTANT:
 * - HTTP 200 NEVER verifies accuracy or currency of government guidance.
 * - Automated blocks (403/405/429/timeout/WAF) are flagged as requiring manual
 *   verification rather than falsely declaring an official source broken.
 * - Every redirect hop is manually inspected and re-validated against SSRF rules.
 */
export async function checkOfficialSourceUrl(
  rawUrl: string,
  options: UrlHealthCheckOptions = {}
): Promise<UrlHealthCheckResult> {
  const checkedAt = new Date().toISOString();
  const startedMs = Date.now();
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500), 10000);
  const maxRedirects = Math.min(Math.max(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, 0), 5);
  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;
  const fetchImpl = options.fetchImpl ?? fetch;

  const finalize = (
    partial: Omit<UrlHealthCheckResult, 'responseTimeMs' | 'outcome'>,
    outcome: CmsLinkCheckOutcome
  ): UrlHealthCheckResult => ({
    ...partial,
    responseTimeMs: Math.max(0, Date.now() - startedMs),
    outcome,
  });

  const redirectChain: string[] = [];
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validation = await validateSafeHttpsTarget(currentUrl, dnsLookup);
    if (!validation.allowed || !validation.parsed) {
      const isDnsFailure = validation.error?.startsWith('DNS lookup failed') ?? false;
      return finalize(
        {
          checkedUrl: rawUrl,
          finalUrl: redirectChain.length > 0 ? redirectChain[redirectChain.length - 1] : null,
          reachable: false,
          httpStatus: null,
          redirectChain,
          requiresManualVerification: true,
          suggestedStatus: isDnsFailure ? 'inaccessible' : 'needs_review',
          reason: isDnsFailure
            ? 'Could not resolve hostname — confirm the official portal address manually.'
            : validation.error ?? 'URL blocked by safety validation.',
          checkedAt,
          contentType: null,
          blockedBySsrfGuard: !isDnsFailure,
          timedOut: false,
        },
        isDnsFailure ? 'connection_failed' : 'invalid_url'
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;

    try {
      response = await fetchImpl(validation.parsed.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'IndiaVisit-SourceHealthCheck/1.0 (+manual-verification-assist)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
      });
    } catch (err) {
      clearTimeout(timer);
      const timedOut = isAbortOrTimeoutError(err);
      return finalize(
        {
          checkedUrl: rawUrl,
          finalUrl: validation.parsed.toString(),
          reachable: false,
          httpStatus: null,
          redirectChain,
          requiresManualVerification: true,
          suggestedStatus: timedOut ? 'needs_review' : 'inaccessible',
          reason: timedOut
            ? 'Request timed out — many government portals throttle automated checks; verify manually in a browser.'
            : 'Connection failed — confirm availability manually before marking inaccessible.',
          checkedAt,
          contentType: null,
          blockedBySsrfGuard: false,
          timedOut,
        },
        timedOut ? 'timeout' : 'connection_failed'
      );
    }

    clearTimeout(timer);
    cancelBodySafely(response);

    const status = response.status;
    const contentType = response.headers.get('content-type');

    // Manual redirect handling with strict SSRF re-validation on every hop
    if (status >= 300 && status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return finalize(
          {
            checkedUrl: rawUrl,
            finalUrl: validation.parsed.toString(),
            reachable: false,
            httpStatus: status,
            redirectChain,
            requiresManualVerification: true,
            suggestedStatus: 'needs_review',
            reason: `Server returned redirect (${status}) without a target Location header.`,
            checkedAt,
            contentType,
            blockedBySsrfGuard: false,
            timedOut: false,
          },
          'redirected'
        );
      }
      if (hop >= maxRedirects) {
        return finalize(
          {
            checkedUrl: rawUrl,
            finalUrl: validation.parsed.toString(),
            reachable: false,
            httpStatus: status,
            redirectChain,
            requiresManualVerification: true,
            suggestedStatus: 'needs_review',
            reason: `Redirect limit (${maxRedirects}) exceeded — verify destination manually.`,
            checkedAt,
            contentType,
            blockedBySsrfGuard: false,
            timedOut: false,
          },
          'redirected'
        );
      }

      let resolvedNext: string;
      try {
        resolvedNext = new URL(location, validation.parsed).toString();
      } catch {
        return finalize(
          {
            checkedUrl: rawUrl,
            finalUrl: validation.parsed.toString(),
            reachable: false,
            httpStatus: status,
            redirectChain,
            requiresManualVerification: true,
            suggestedStatus: 'needs_review',
            reason: 'Redirect target URL could not be parsed safely.',
            checkedAt,
            contentType,
            blockedBySsrfGuard: true,
            timedOut: false,
          },
          'invalid_url'
        );
      }

      if (!resolvedNext.toLowerCase().startsWith('https://')) {
        return finalize(
          {
            checkedUrl: rawUrl,
            finalUrl: validation.parsed.toString(),
            reachable: false,
            httpStatus: status,
            redirectChain: [...redirectChain, resolvedNext],
            requiresManualVerification: true,
            suggestedStatus: 'needs_review',
            reason: 'Blocked insecure redirect away from HTTPS. Confirm official portal manually.',
            checkedAt,
            contentType,
            blockedBySsrfGuard: true,
            timedOut: false,
          },
          'invalid_url'
        );
      }

      redirectChain.push(resolvedNext);
      currentUrl = resolvedNext;
      continue;
    }

    // 2xx responses confirm reachability ONLY — never accuracy or currency
    if (status >= 200 && status < 300) {
      const wasRedirected = redirectChain.length > 0;
      return finalize(
        {
          checkedUrl: rawUrl,
          finalUrl: validation.parsed.toString(),
          reachable: true,
          httpStatus: status,
          redirectChain,
          requiresManualVerification: true,
          suggestedStatus: null,
          reason:
            (wasRedirected
              ? `Portal redirected (${redirectChain.length} hop${redirectChain.length > 1 ? 's' : ''}) and responded successfully (HTTP ${status}). `
              : `Portal responded successfully (HTTP ${status}). `) +
            'Automated reachability does NOT verify accuracy — human review is required.',
          checkedAt,
          contentType,
          blockedBySsrfGuard: false,
          timedOut: false,
        },
        wasRedirected ? 'redirected' : 'reachable'
      );
    }

    // Automated blocks / WAF / method-not-allowed / rate-limits -> manual review (NOT broken!)
    if (status === 401 || status === 403 || status === 405 || status === 406 || status === 429 || status === 503) {
      return finalize(
        {
          checkedUrl: rawUrl,
          finalUrl: validation.parsed.toString(),
          reachable: false,
          httpStatus: status,
          redirectChain,
          requiresManualVerification: true,
          suggestedStatus: 'needs_review',
          reason: `HTTP ${status}: Government portal may block automated HEAD requests. Verify manually in a browser before marking broken.`,
          checkedAt,
          contentType,
          blockedBySsrfGuard: false,
          timedOut: false,
        },
        'access_restricted'
      );
    }

    // Explicit missing/gone resources
    if (status === 404 || status === 410) {
      return finalize(
        {
          checkedUrl: rawUrl,
          finalUrl: validation.parsed.toString(),
          reachable: false,
          httpStatus: status,
          redirectChain,
          requiresManualVerification: true,
          suggestedStatus: 'inaccessible',
          reason: `HTTP ${status}: Page returned not found/gone. Investigate whether the authority moved this page.`,
          checkedAt,
          contentType,
          blockedBySsrfGuard: false,
          timedOut: false,
        },
        'needs_manual_verification'
      );
    }

    return finalize(
      {
        checkedUrl: rawUrl,
        finalUrl: validation.parsed.toString(),
        reachable: false,
        httpStatus: status,
        redirectChain,
        requiresManualVerification: true,
        suggestedStatus: 'needs_review',
        reason: `HTTP ${status}: Unexpected response — manual verification recommended.`,
        checkedAt,
        contentType,
        blockedBySsrfGuard: false,
        timedOut: false,
      },
      'needs_manual_verification'
    );
  }

  return finalize(
    {
      checkedUrl: rawUrl,
      finalUrl: null,
      reachable: false,
      httpStatus: null,
      redirectChain,
      requiresManualVerification: true,
      suggestedStatus: 'needs_review',
      reason: 'Maximum redirects exceeded — manual review required.',
      checkedAt,
      contentType: null,
      blockedBySsrfGuard: false,
      timedOut: false,
    },
    'redirected'
  );
}

/**
 * Simple in-memory sliding-window rate limiter for backend URL health checks.
 * Prevents excessive request frequency against official government portals.
 */
export function createCheckRateLimiter(maxPerMinute: number) {
  const hits: number[] = [];
  return {
    tryConsume(nowMs: number = Date.now(), limitOverride?: number): {
      allowed: boolean;
      retryAfterMs: number;
    } {
      const cap = Math.max(1, Math.min(limitOverride ?? maxPerMinute, 60));
      const windowStart = nowMs - 60_000;
      while (hits.length > 0 && hits[0] <= windowStart) {
        hits.shift();
      }
      if (hits.length >= cap) {
        const retryAfterMs = Math.max(1000, hits[0] + 60_000 - nowMs);
        return { allowed: false, retryAfterMs };
      }
      hits.push(nowMs);
      return { allowed: true, retryAfterMs: 0 };
    },
  };
}

