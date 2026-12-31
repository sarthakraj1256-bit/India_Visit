import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bookmark,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { SafeRichTextRenderer } from '@/src/components/admin/SafeRichTextRenderer';
import {
  cmsBookmarkId,
  cmsCategoryLabel,
  cmsCategoryToInfoSection,
  fetchPublicCmsArticleBySlug,
  type PublicArticleLookupResult,
} from '@/src/lib/infoCmsPublicApi';
import { updateDocumentSeo } from '@/src/lib/seo';
import { downloadTravelPackPdf } from '@/src/lib/travelPackPdf';
import { normalizeHttpsUrl } from '@/shared/utils/richText';
import type { InfoSectionId } from '@/src/types/infoCenter';

interface PublicArticleDetailProps {
  slug: string;
  savedInfoIds: string[];
  onToggleSavedInfo: (entryId: string) => void;
  onBackToGuide: (sectionId?: InfoSectionId) => void;
}

export function PublicArticleDetail({
  slug,
  savedInfoIds,
  onToggleSavedInfo,
  onBackToGuide,
}: PublicArticleDetailProps) {
  const [state, setState] = useState<PublicArticleLookupResult | { status: 'loading' }>({
    status: 'loading',
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setImgFailed(false);
    setState({ status: 'loading' });
    void fetchPublicCmsArticleBySlug(slug).then((res) => {
      if (!active) return;
      setState(res);
      if (res.status === 'ok') {
        updateDocumentSeo({
          title: `${res.article.title} — India Visit Information Centre`,
          description: res.article.summary,
          canonicalHash: `#info-center/article/${res.article.slug}`,
          article: res.article,
        });
      } else if (res.status === 'archived') {
        updateDocumentSeo({
          title: 'Archived Guide — India Visit Information Centre',
          description:
            'This official reference article has been archived and is no longer part of the active Information Centre.',
          canonicalHash: '#info-center',
        });
      }
    });
    return () => {
      active = false;
    };
  }, [slug]);

  if (state.status === 'loading') {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading published guide">
        <div className="h-8 w-44 rounded-lg bg-cream-warm animate-pulse" />
        <div className="h-56 rounded-2xl bg-cream-warm/80 animate-pulse" />
        <div className="h-80 rounded-2xl bg-cream-warm/60 animate-pulse" />
      </div>
    );
  }

  if (state.status === 'archived') {
    return (
      <section className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 text-center space-y-4 max-w-2xl mx-auto">
        <Archive className="w-8 h-8 text-terracotta mx-auto" aria-hidden="true" />
        <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
          This guide has been archived
        </h2>
        <p className="text-sm text-ink-muted leading-relaxed">{state.message}</p>
        <p className="text-xs text-ink-muted">
          Archived content is kept for historical reference only and may no longer reflect current
          Government of India requirements.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => onBackToGuide('visa_overview')}
            className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Return to Active Information Centre
          </button>
        </div>
      </section>
    );
  }

  if (state.status === 'not_found' || state.status === 'error') {
    return (
      <section className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 text-center space-y-4 max-w-2xl mx-auto">
        <Info className="w-8 h-8 text-terracotta mx-auto" aria-hidden="true" />
        <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
          {state.status === 'error' ? 'Unable to load this guide' : 'Published guide not found'}
        </h2>
        <p className="text-sm text-ink-muted leading-relaxed">
          {state.status === 'error'
            ? state.message
            : 'This article may still be under editorial review, may have moved, or does not exist.'}
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => onBackToGuide('visa_overview')}
            className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Browse Published Guides
          </button>
        </div>
      </section>
    );
  }

  const { article } = state;
  const targetSection = cmsCategoryToInfoSection(article.category);
  const bookmarkKey = cmsBookmarkId(article.id);
  const isSaved = savedInfoIds.includes(bookmarkKey);
  const safeImageUrl = article.featuredImageUrl ? normalizeHttpsUrl(article.featuredImageUrl) : null;
  const safePrimarySourceUrl = normalizeHttpsUrl(article.officialSourceUrl);
  const extraUrls = (article.additionalReferenceUrls ?? [])
    .map((u) => normalizeHttpsUrl(u))
    .filter((u): u is string => Boolean(u));
  const publishedDate = article.publishedAt?.slice(0, 10) ?? article.updatedAt.slice(0, 10);
  const updatedDate = article.updatedAt.slice(0, 10);

  return (
    <article className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onBackToGuide(targetSection)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy hover:text-terracotta cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to {cmsCategoryLabel(article.category)}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={isSaved}
            onClick={() => onToggleSavedInfo(bookmarkKey)}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
              isSaved
                ? 'bg-burgundy/10 border-burgundy/35 text-burgundy'
                : 'bg-cream-light border-line text-ink-muted hover:text-burgundy hover:border-burgundy/30'
            }`}
          >
            <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-burgundy' : ''}`} aria-hidden="true" />
            <span>{isSaved ? 'Saved' : 'Save Guide'}</span>
          </button>

          <button
            type="button"
            onClick={() => downloadTravelPackPdf({ publishedArticles: [article] })}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-burgundy/35 bg-cream-light text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Include in Travel Pack PDF
          </button>
        </div>
      </div>

      {/* Article Header */}
      <header className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold uppercase tracking-wider text-terracotta">
            {cmsCategoryLabel(article.category)}
          </span>
          {article.publishedVersion ? (
            <>
              <span aria-hidden="true" className="text-ink-muted">·</span>
              <span className="text-ink-muted tabular-nums">Version {article.publishedVersion}</span>
            </>
          ) : null}
          {!article.sourceWarning && article.sourceVerificationStatus === 'verified' ? (
            <>
              <span aria-hidden="true" className="text-ink-muted">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Source Verified
              </span>
            </>
          ) : null}
        </div>

        <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy leading-[1.15]">
          {article.title}
        </h1>
        <p className="text-base text-ink-muted leading-relaxed max-w-[68ch]">{article.summary}</p>

        <dl className="pt-4 border-t border-line/70 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-ink-muted tabular-nums">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-terracotta shrink-0" aria-hidden="true" />
            <div>
              <dt className="sr-only">Published date</dt>
              <dd>Published: <strong className="text-ink">{publishedDate}</strong></dd>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-terracotta shrink-0" aria-hidden="true" />
            <div>
              <dt className="sr-only">Last updated date</dt>
              <dd>Updated: <strong className="text-ink">{updatedDate}</strong></dd>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-terracotta shrink-0" aria-hidden="true" />
            <div>
              <dt className="sr-only">Last verified date</dt>
              <dd>
                Last verified:{' '}
                <strong className="text-ink">{article.lastVerifiedDate ?? 'Pending verification'}</strong>
              </dd>
            </div>
          </div>
        </dl>
      </header>

      {/* Honest Source Warning Banner (when flagged, inaccessible, or pending verification) */}
      {article.sourceWarning && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-950 leading-relaxed"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Source verification notice</p>
            <p className="mt-0.5">{article.sourceWarning.message}</p>
          </div>
        </div>
      )}

      {/* Optional Featured Image (HTTPS-only, lazy-loaded) */}
      {safeImageUrl && !imgFailed && (
        <figure className="rounded-2xl overflow-hidden border border-line bg-cream-warm">
          <img
            src={safeImageUrl}
            alt={article.title}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full max-h-[420px] object-cover"
          />
        </figure>
      )}

      {/* Safe Formatted Article Content (zero dangerouslySetInnerHTML) */}
      <section
        aria-label="Article content"
        className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8"
      >
        <SafeRichTextRenderer html={article.content} />
      </section>

      {/* Official Source References */}
      <section
        aria-label="Official source references"
        className="rounded-2xl bg-cream-light border border-line p-6 space-y-4"
      >
        <div className="space-y-1">
          <h2 className="font-editorial text-2xl font-medium text-burgundy">
            Official Source References
          </h2>
          <p className="text-xs text-ink-muted">
            Always verify final rules, fees, and timelines directly with official Government of India
            authorities. External links open in a new tab.
          </p>
        </div>

        {/* Primary Citation */}
        <div className="rounded-xl border border-line/80 bg-white/75 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-terracotta uppercase tracking-wide">
              Primary Authority
            </p>
            <p className="text-sm font-medium text-burgundy">
              {article.officialSourceTitle || article.officialSourceAuthority}
            </p>
            <p className="text-xs text-ink-muted">
              {article.officialSourceAuthority}
              {article.lastVerifiedDate ? ` · Verified ${article.lastVerifiedDate}` : ''}
            </p>
          </div>
          {safePrimarySourceUrl && (
            <a
              href={safePrimarySourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep whitespace-nowrap self-start sm:self-center"
            >
              Open official portal
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Linked Source Registry Entries (if any) */}
        {article.linkedSources && article.linkedSources.length > 0 && (
          <ul className="space-y-2.5">
            {article.linkedSources.map((src) => {
              const safeHref = normalizeHttpsUrl(src.officialUrl);
              return (
                <li
                  key={src.id}
                  className="rounded-xl border border-line/80 bg-white/60 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{src.resourceTitle}</p>
                      <p className="text-xs text-ink-muted">
                        {src.authorityName} · {src.sourceDomain}
                        {src.lastVerifiedDate ? ` · Verified ${src.lastVerifiedDate}` : ''}
                      </p>
                    </div>
                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-burgundy underline underline-offset-4 hover:text-terracotta whitespace-nowrap"
                      >
                        Visit source
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  {src.warningMessage && (
                    <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-2">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{src.warningMessage}</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Additional Reference Links */}
        {extraUrls.length > 0 && (
          <div className="pt-2 border-t border-line/60 space-y-1.5">
            <p className="text-xs font-medium text-ink-muted">Additional official references</p>
            <ul className="space-y-1">
              {extraUrls.map((url) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-burgundy underline underline-offset-4 hover:text-terracotta break-all"
                  >
                    {url}
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Public Informational Disclaimer */}
      <aside className="rounded-xl bg-cream-warm border border-line p-5 text-xs text-ink-muted leading-relaxed flex items-start gap-3">
        <Info className="w-4 h-4 text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
        <p>{article.disclaimer}</p>
      </aside>
    </article>
  );
}
