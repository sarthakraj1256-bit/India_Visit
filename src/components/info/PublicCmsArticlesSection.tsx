import { Fragment } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  cmsBookmarkId,
  cmsCategoryLabel,
} from '@/src/lib/infoCmsPublicApi';
import { infoArticleHash } from '@/src/lib/navigation';
import { normalizeHttpsUrl } from '@/shared/utils/richText';
import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';

interface PublicCmsArticlesSectionProps {
  articles: PublicInformationArticleProjection[];
  heading: string;
  description?: string;
  searchQuery?: string;
  loading?: boolean;
  error?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  sortBy?: 'updatedAt' | 'lastVerifiedDate';
  onSortChange?: (next: 'updatedAt' | 'lastVerifiedDate') => void;
  onLoadMore?: () => void;
  onRetry?: () => void;
  savedInfoIds: string[];
  onToggleSavedInfo: (entryId: string) => void;
  onOpenArticle: (slug: string) => void;
}

/** Safely highlights matching search terms as React <mark> nodes (no innerHTML). */
function HighlightText({ text, query }: { text: string; query?: string }) {
  const clean = (query ?? '').trim();
  if (!clean || clean.length < 2) return <>{text}</>;
  const tokens = clean
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (tokens.length === 0) return <>{text}</>;
  const re = new RegExp(`(${tokens.join('|')})`, 'gi');
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="bg-gold-soft/45 text-burgundy rounded px-0.5 font-medium"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        )
      )}
    </>
  );
}

export function PublicCmsArticlesSection({
  articles,
  heading,
  description,
  searchQuery,
  loading = false,
  error,
  hasMore = false,
  loadingMore = false,
  sortBy = 'updatedAt',
  onSortChange,
  onLoadMore,
  onRetry,
  savedInfoIds,
  onToggleSavedInfo,
  onOpenArticle,
}: PublicCmsArticlesSectionProps) {
  if (loading && articles.length === 0) {
    return (
      <section aria-label={heading} aria-busy="true" className="space-y-3">
        <div className="h-6 w-52 rounded bg-cream-warm animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-44 rounded-2xl bg-cream-warm/70 animate-pulse" />
          <div className="h-44 rounded-2xl bg-cream-warm/70 animate-pulse" />
        </div>
      </section>
    );
  }

  if (error && articles.length === 0) {
    return (
      <section className="rounded-xl border border-line bg-cream-warm/70 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
        <span>{error}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 font-medium text-burgundy underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        )}
      </section>
    );
  }

  if (articles.length === 0) {
    return null;
  }

  return (
    <section aria-label={heading} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-editorial text-2xl font-medium text-burgundy">{heading}</h3>
          {description && <p className="text-xs text-ink-muted mt-0.5">{description}</p>}
        </div>

        {onSortChange && articles.length > 1 && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="cms-public-sort" className="text-ink-muted">
              Sort by
            </label>
            <select
              id="cms-public-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as 'updatedAt' | 'lastVerifiedDate')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-line bg-cream-light text-ink text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
            >
              <option value="updatedAt">Recently updated</option>
              <option value="lastVerifiedDate">Recently verified</option>
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {articles.map((article) => {
          const bookmarkKey = cmsBookmarkId(article.id);
          const isSaved = savedInfoIds.includes(bookmarkKey);
          const safeUrl = normalizeHttpsUrl(article.officialSourceUrl);
          const href = infoArticleHash(article.slug);

          return (
            <article
              key={article.id}
              className="rounded-2xl bg-cream-light border border-burgundy/20 p-5 flex flex-col justify-between gap-4 hover:border-burgundy/40 transition-colors"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
                    <span className="font-semibold uppercase tracking-wide text-terracotta">
                      {cmsCategoryLabel(article.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {article.lastVerifiedDate
                        ? `Verified ${article.lastVerifiedDate}`
                        : `Updated ${article.updatedAt.slice(0, 10)}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-pressed={isSaved}
                    aria-label={isSaved ? `Remove ${article.title} from saved guides` : `Save ${article.title}`}
                    onClick={() => onToggleSavedInfo(bookmarkKey)}
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                      isSaved
                        ? 'bg-burgundy/10 border-burgundy/35 text-burgundy'
                        : 'border-line text-ink-muted hover:text-burgundy hover:border-burgundy/30'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-burgundy' : ''}`} aria-hidden="true" />
                  </button>
                </div>

                <h4 className="font-editorial text-xl font-medium text-burgundy leading-snug">
                  <a
                    href={href}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onOpenArticle(article.slug);
                    }}
                    className="hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                  >
                    <HighlightText text={article.title} query={searchQuery} />
                  </a>
                </h4>

                <p className="text-sm text-ink-muted leading-relaxed line-clamp-3">
                  <HighlightText text={article.summary} query={searchQuery} />
                </p>

                {article.sourceWarning ? (
                  <p className="inline-flex items-start gap-1.5 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{article.sourceWarning.message}</span>
                  </p>
                ) : article.sourceVerificationStatus === 'verified' ? (
                  <p className="inline-flex items-center gap-1 text-[11px] text-emerald-800 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Official source verified
                  </p>
                ) : null}
              </div>

              <div className="pt-3 border-t border-line/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                <a
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    onOpenArticle(article.slug);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-burgundy hover:text-terracotta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                >
                  Read full guide
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>

                {safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-ink-muted hover:text-burgundy underline underline-offset-4"
                  >
                    {article.officialSourceAuthority}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {hasMore && onLoadMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="min-h-[40px] px-5 py-2 rounded-lg border border-burgundy/35 bg-cream-light text-xs font-medium text-burgundy hover:bg-cream-warm disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            {loadingMore ? 'Loading more guides…' : 'Load more published guides'}
          </button>
        </div>
      )}
    </section>
  );
}
