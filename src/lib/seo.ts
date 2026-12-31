import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';

const JSONLD_ELEMENT_ID = 'india-visit-jsonld';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data: Record<string, unknown>): void {
  let script = document.getElementById(JSONLD_ELEMENT_ID) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = JSONLD_ELEMENT_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

export interface SeoUpdateInput {
  title: string;
  description: string;
  canonicalHash?: string;
  article?: PublicInformationArticleProjection;
}

/**
 * Updates page SEO metadata, canonical URL, OpenGraph/Twitter tags, and factual
 * Schema.org JSON-LD. Strictly identifies India Visit as an independent private
 * organization — never emits GovernmentOrganization markup.
 */
export function updateDocumentSeo(input: SeoUpdateInput): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const title = input.title.trim().slice(0, 120);
  const description = input.description.trim().slice(0, 200);
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const canonicalUrl = input.canonicalHash ? `${baseUrl}${input.canonicalHash}` : baseUrl;

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:type', input.article ? 'article' : 'website');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertCanonical(canonicalUrl);

  if (input.article) {
    upsertJsonLd({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: input.article.title,
      description: input.article.summary,
      inLanguage: input.article.language || 'en',
      datePublished: input.article.publishedAt ?? input.article.updatedAt,
      dateModified: input.article.updatedAt,
      publisher: {
        '@type': 'Organization',
        name: 'India Visit',
        description:
          'Independent private international travel concierge and informational reference platform.',
      },
      mainEntityOfPage: canonicalUrl,
      isBasedOn: input.article.officialSourceUrl,
    });
  } else {
    upsertJsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'India Visit',
      url: baseUrl,
      description,
      publisher: {
        '@type': 'Organization',
        name: 'India Visit',
        description:
          'Independent private international travel concierge — not affiliated with any government agency.',
      },
    });
  }
}
