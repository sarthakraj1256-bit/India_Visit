import { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Lock,
  Monitor,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { SafeRichTextRenderer } from '@/src/components/admin/SafeRichTextRenderer';
import {
  CMS_CATEGORIES_TAXONOMY,
  type CmsArticleStatus,
  type CmsCategorySlug,
  type CmsSourceVerificationStatus,
} from '@/shared/types/infoCms';
import { inspectSourceUrl } from '@/shared/utils/richText';

export interface ArticlePreviewData {
  title: string;
  summary: string;
  content: string;
  category: CmsCategorySlug;
  language?: string;
  featuredImageUrl?: string | null;
  travellerGroup?: string;
  nationalityApplicability?: string[];
  residenceApplicability?: string[];
  travelPurposeApplicability?: string[];
  officialSourceAuthority: string;
  officialSourceTitle?: string;
  officialSourceUrl: string;
  additionalReferenceUrls?: string[];
  sourceVerificationStatus?: CmsSourceVerificationStatus;
  sourcePublicationDate?: string;
  lastVerifiedDate?: string;
  disclaimer?: string;
  status: CmsArticleStatus;
}

interface ArticlePreviewModalProps {
  open: boolean;
  onClose: () => void;
  article: ArticlePreviewData;
}

const DEFAULT_DISCLAIMER =
  'India Visit is an independent private platform. This guide is informational only — India Visit does not issue visas, guarantee approval, or make legal eligibility decisions. Always verify current requirements directly with official Government of India portals.';

export function ArticlePreviewModal({ open, onClose, article }: ArticlePreviewModalProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  if (!open) return null;

  const categoryName =
    CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === article.category)?.name ?? article.category;
  const sourceInfo = inspectSourceUrl(article.officialSourceUrl);
  const safeFeaturedImg = article.featuredImageUrl
    ? inspectSourceUrl(article.featuredImageUrl).normalizedUrl
    : null;
  const isPublic = article.status === 'published';

  return (
    <div
      className="fixed inset-0 z-[70] bg-ink/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Article public preview"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] rounded-2xl bg-cream border border-line shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Preview Bar */}
        <div className="px-4 sm:px-6 py-3 bg-burgundy-deep text-cream flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-4 h-4 text-gold-soft shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium truncate">
              {isPublic
                ? 'Public Layout Preview (Published)'
                : 'Private Editorial Preview — Unpublished content is not accessible to the public'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border border-cream/25 p-0.5 bg-burgundy/60">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                aria-pressed={viewport === 'desktop'}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  viewport === 'desktop'
                    ? 'bg-cream text-burgundy'
                    : 'text-cream/80 hover:text-cream'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                aria-pressed={viewport === 'mobile'}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  viewport === 'mobile'
                    ? 'bg-cream text-burgundy'
                    : 'text-cream/80 hover:text-cream'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mobile</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="min-h-[34px] min-w-[34px] rounded-lg border border-cream/25 inline-flex items-center justify-center hover:bg-cream/10 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Simulated Public Page Frame */}
        <div className="flex-1 overflow-y-auto bg-cream-warm/60 p-4 sm:p-6 flex justify-center">
          <article
            className={`w-full rounded-2xl bg-cream-light border border-line shadow-sm overflow-hidden transition-all ${
              viewport === 'mobile' ? 'max-w-[390px]' : 'max-w-3xl'
            }`}
          >
            {safeFeaturedImg && (
              <div className="aspect-[16/7] w-full bg-cream-warm overflow-hidden border-b border-line">
                <img
                  src={safeFeaturedImg}
                  alt={article.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-5 sm:p-8 space-y-5">
              {/* Meta Header */}
              <div className="space-y-2 border-b border-line pb-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold uppercase tracking-wider text-terracotta">
                  <span>{categoryName}</span>
                  {article.language && (
                    <>
                      <span className="text-ink-muted" aria-hidden="true">·</span>
                      <span className="text-ink-muted uppercase">{article.language}</span>
                    </>
                  )}
                  <span className="text-ink-muted" aria-hidden="true">·</span>
                  <span className="text-ink-muted font-medium normal-case tracking-normal">
                    {article.lastVerifiedDate
                      ? `Last verified ${article.lastVerifiedDate}`
                      : 'Pending source verification'}
                  </span>
                </div>
                <h1 className="font-editorial text-2xl sm:text-4xl font-medium text-burgundy leading-tight">
                  {article.title || 'Untitled Article'}
                </h1>
                <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                  {article.summary || 'Short article description will appear here.'}
                </p>
              </div>

              {/* Applicability note if provided */}
              {(article.travellerGroup ||
                (article.nationalityApplicability?.length ?? 0) > 0 ||
                (article.residenceApplicability?.length ?? 0) > 0 ||
                (article.travelPurposeApplicability?.length ?? 0) > 0) && (
                <div className="rounded-xl bg-cream border border-line p-3.5 text-xs text-ink-muted space-y-1">
                  <p className="font-semibold text-burgundy">Applicability Scope</p>
                  {article.travellerGroup && <p>Group: {article.travellerGroup}</p>}
                  {article.nationalityApplicability && article.nationalityApplicability.length > 0 && (
                    <p>Nationalities: {article.nationalityApplicability.join(', ')}</p>
                  )}
                  {article.residenceApplicability && article.residenceApplicability.length > 0 && (
                    <p>Country of residence: {article.residenceApplicability.join(', ')}</p>
                  )}
                  {article.travelPurposeApplicability && article.travelPurposeApplicability.length > 0 && (
                    <p>Travel purpose: {article.travelPurposeApplicability.join(', ')}</p>
                  )}
                </div>
              )}

              {/* Rich-Text Body */}
              <SafeRichTextRenderer html={article.content} />

              {/* Official Sources */}
              <section className="rounded-xl bg-cream border border-line p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-burgundy">
                    Official Source Attribution
                  </p>
                  {article.sourceVerificationStatus === 'verified' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Verified by Reviewer
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-terracotta">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      Verification status: {article.sourceVerificationStatus ?? 'unverified'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-ink space-y-1">
                  <p className="font-medium">
                    {article.officialSourceTitle || article.officialSourceAuthority || 'Official Source'}
                  </p>
                  <p className="text-ink-muted">
                    Authority: {article.officialSourceAuthority || 'Not specified'}
                    {article.sourcePublicationDate
                      ? ` · Published ${article.sourcePublicationDate}`
                      : ''}
                  </p>
                  {sourceInfo.valid && sourceInfo.normalizedUrl ? (
                    <a
                      href={sourceInfo.normalizedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-burgundy font-medium underline decoration-gold/60 underline-offset-4 hover:text-terracotta break-all"
                    >
                      <span>{sourceInfo.normalizedUrl}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  ) : (
                    <p className="text-red-700 font-medium">
                      Valid HTTPS source URL required before publication.
                    </p>
                  )}
                </div>

                {article.additionalReferenceUrls && article.additionalReferenceUrls.length > 0 && (
                  <ul className="pt-2 border-t border-line/70 space-y-1 text-xs">
                    {article.additionalReferenceUrls.map((refUrl) => {
                      const check = inspectSourceUrl(refUrl);
                      if (!check.valid || !check.normalizedUrl) return null;
                      return (
                        <li key={refUrl}>
                          <a
                            href={check.normalizedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-burgundy hover:text-terracotta underline underline-offset-4 break-all"
                          >
                            <span>{check.normalizedUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Mandatory Disclaimer */}
              <div className="rounded-xl bg-cream-warm border border-line px-4 py-3 text-xs text-ink-muted leading-relaxed">
                {article.disclaimer?.trim() || DEFAULT_DISCLAIMER}
              </div>

              <p className="text-[11px] text-ink-muted italic">
                Internal reviewer comments and editorial notes are strictly omitted from public
                views and previews.
              </p>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
