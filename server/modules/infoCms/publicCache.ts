import crypto from 'node:crypto';
import type { Request, Response } from 'express';

/**
 * Bounded, in-memory cache strictly reserved for PUBLIC, approved & published
 * Information Centre responses. Administrative endpoints MUST NEVER store
 * entries in this cache.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  etag: string;
}

const DEFAULT_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;

let cacheEpoch = 1;
const publicCache = new Map<string, CacheEntry<unknown>>();

export function getPublicCmsCacheEpoch(): number {
  return cacheEpoch;
}

export function getPublicCmsCacheStats(): { epoch: number; size: number } {
  return { epoch: cacheEpoch, size: publicCache.size };
}

/**
 * Clears all cached public CMS responses and increments the epoch so browser/CDN
 * ETags rotate immediately after publish, archive, source verification, or link-flag updates.
 */
export function invalidatePublicCmsCache(): void {
  cacheEpoch += 1;
  publicCache.clear();
}

export function computePublicEtag(payload: unknown): string {
  const hash = crypto
    .createHash('sha1')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 16);
  return `W/"cms-v${cacheEpoch}-${hash}"`;
}

export function getCachedPublicValue<T>(
  key: string
): { value: T; etag: string } | null {
  const hit = publicCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    publicCache.delete(key);
    return null;
  }
  return { value: hit.value as T, etag: hit.etag };
}

export function setCachedPublicValue<T>(
  key: string,
  value: T,
  ttlMs: number = DEFAULT_TTL_MS
): string {
  if (publicCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = publicCache.keys().next().value;
    if (oldestKey) publicCache.delete(oldestKey);
  }
  const etag = computePublicEtag(value);
  publicCache.set(key, {
    value,
    etag,
    expiresAt: Date.now() + Math.max(1_000, ttlMs),
  });
  return etag;
}

/**
 * Applies safe public caching headers and returns `true` when a 304 Not Modified
 * response was sent (caller must return early without sending another body).
 */
export function applyPublicCacheHeaders(
  req: Request,
  res: Response,
  etag: string,
  maxAgeSeconds = 30
): boolean {
  res.setHeader(
    'Cache-Control',
    `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds * 2}`
  );
  res.setHeader('ETag', etag);
  res.setHeader('Vary', 'Accept-Encoding');
  const ifNoneMatch = req.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === etag) {
    res.status(304).end();
    return true;
  }
  return false;
}
