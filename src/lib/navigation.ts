import { INFO_SECTIONS, type InfoSectionId, type TravellerInfoEntry } from '@/src/types/infoCenter';
import type { PortalSectionId } from '@/src/components/portal/types';

export const HOME_ANCHORS = [
  'top',
  'destinations',
  'experiences',
  'trust-pass',
  'how-it-works',
  'stories',
  'faq',
] as const;

export type HomeAnchor = (typeof HOME_ANCHORS)[number];

export const PORTAL_SECTION_IDS: readonly PortalSectionId[] = [
  'overview',
  'profile',
  'saved',
  'trips',
  'bookings',
  'support',
  'notifications',
  'settings',
];

export const INFO_SECTION_SLUGS: Record<InfoSectionId, string> = {
  visa_overview: 'visa-overview',
  visa_categories: 'visa-categories',
  official_links: 'official-links',
  documents: 'documents',
  entry_exit: 'entry-exit',
  customs: 'customs',
  currency: 'currency',
  preparation: 'preparation',
  airport_arrival: 'airport-arrival',
  emergency: 'emergency',
};

const SLUG_TO_INFO_SECTION: Record<string, InfoSectionId> = Object.entries(
  INFO_SECTION_SLUGS
).reduce(
  (acc, [id, slug]) => {
    acc[slug] = id as InfoSectionId;
    acc[id] = id as InfoSectionId; // backward compatibility for underscore aliases
    return acc;
  },
  {} as Record<string, InfoSectionId>
);

export type InfoRouteMode = 'guide' | 'prepare' | 'admin';

export const PREP_DASHBOARD_TABS = [
  'overview',
  'timeline',
  'customs',
  'arrival',
  'saved',
] as const;

export type PrepDashboardTab = (typeof PREP_DASHBOARD_TABS)[number];

export type CmsAdminSection =
  | 'overview'
  | 'articles'
  | 'reviews'
  | 'sources'
  | 'reminders'
  | 'link-monitor'
  | 'audit-logs'
  | 'activity'
  | 'categories'
  | 'roles'
  | 'legacy';

export type AppRoute =
  | { view: 'home'; anchor?: HomeAnchor }
  | { view: 'portal'; section?: PortalSectionId }
  | { view: 'planner' }
  | { view: 'shared'; shareId: string }
  | {
      view: 'cms_admin';
      cmsSection?: CmsAdminSection;
      cmsArticleId?: string;
      cmsHistoryArticleId?: string;
      cmsSourceId?: string;
      cmsReviewArticleId?: string;
    }
  | {
      view: 'info';
      mode: InfoRouteMode;
      section?: InfoSectionId;
      prepTab?: PrepDashboardTab;
      articleSlug?: string;
    };

export function parseAppHash(rawHash: string): AppRoute {
  const hash = (rawHash || '').trim();
  if (!hash || hash === '#' || hash === '#top') {
    return { view: 'home', anchor: 'top' };
  }

  // Homepage section anchors
  const bare = hash.startsWith('#') ? hash.slice(1) : hash;
  if ((HOME_ANCHORS as readonly string[]).includes(bare)) {
    return { view: 'home', anchor: bare as HomeAnchor };
  }

  // Phase 3 Admin CMS routes (hash & canonical path alias)
  if (hash === '#admin/information-centre' || hash === '/admin/information-centre') {
    return { view: 'cms_admin', cmsSection: 'overview' };
  }
  const cmsHistoryMatch = /^(?:#|\/)admin\/information-centre\/articles\/([a-zA-Z0-9_-]{3,128})\/history$/.exec(hash);
  if (cmsHistoryMatch) {
    return {
      view: 'cms_admin',
      cmsSection: 'articles',
      cmsHistoryArticleId: cmsHistoryMatch[1],
    };
  }
  const cmsArticleMatch = /^(?:#|\/)admin\/information-centre\/articles\/(new|[a-zA-Z0-9_-]{3,128})$/.exec(hash);
  if (cmsArticleMatch) {
    return {
      view: 'cms_admin',
      cmsSection: 'articles',
      cmsArticleId: cmsArticleMatch[1],
    };
  }
  const cmsSourceMatch = /^(?:#|\/)admin\/information-centre\/sources\/(new|[a-zA-Z0-9_-]{3,128})$/.exec(hash);
  if (cmsSourceMatch) {
    return {
      view: 'cms_admin',
      cmsSection: 'sources',
      cmsSourceId: cmsSourceMatch[1],
    };
  }
  const cmsReviewMatch = /^(?:#|\/)admin\/information-centre\/reviews\/([a-zA-Z0-9_-]{3,128})$/.exec(hash);
  if (cmsReviewMatch) {
    return {
      view: 'cms_admin',
      cmsSection: 'reviews',
      cmsReviewArticleId: cmsReviewMatch[1],
    };
  }
  const cmsMatch = /^(?:#|\/)admin\/information-centre\/(overview|articles|reviews|sources|reminders|link-monitor|audit-logs|activity|categories|roles|legacy)$/.exec(hash);
  if (cmsMatch) {
    return { view: 'cms_admin', cmsSection: cmsMatch[1] as CmsAdminSection };
  }

  // Trip planner & controlled share routes
  if (hash === '#planner') return { view: 'planner' };
  const shareMatch = /^#planner\/share\/([a-zA-Z0-9_-]{8,128})$/.exec(hash);
  if (shareMatch) return { view: 'shared', shareId: shareMatch[1] };

  // Traveller Portal routes (preserving #portal and adding section deep links)
  if (hash === '#portal') return { view: 'portal', section: 'overview' };
  const portalMatch = /^#portal\/([a-z-]+)$/.exec(hash);
  if (portalMatch && (PORTAL_SECTION_IDS as readonly string[]).includes(portalMatch[1])) {
    return { view: 'portal', section: portalMatch[1] as PortalSectionId };
  }

  // Information Centre routes (preserving existing routes + section deep links)
  if (hash === '#info-center') {
    return { view: 'info', mode: 'guide', section: 'visa_overview' };
  }
  if (hash === '#info-center/prepare' || hash === '#info-center/dashboard') {
    return { view: 'info', mode: 'prepare', prepTab: 'overview' };
  }
  const prepTabMatch = /^#info-center\/prepare\/([a-z-]+)$/.exec(hash);
  if (
    prepTabMatch &&
    (PREP_DASHBOARD_TABS as readonly string[]).includes(prepTabMatch[1])
  ) {
    return {
      view: 'info',
      mode: 'prepare',
      prepTab: prepTabMatch[1] as PrepDashboardTab,
    };
  }
  if (hash === '#info-center/admin') {
    return { view: 'info', mode: 'admin' };
  }
  const infoArticleMatch = /^(?:#info-center|#information-centre|\/information-centre)\/article\/([a-z0-9][a-z0-9-]{1,118}[a-z0-9])$/.exec(hash);
  if (infoArticleMatch) {
    return {
      view: 'info',
      mode: 'guide',
      articleSlug: infoArticleMatch[1],
    };
  }
  const infoSecMatch = /^#info-center\/([a-z0-9_-]+)$/.exec(hash);
  if (infoSecMatch) {
    const matched = SLUG_TO_INFO_SECTION[infoSecMatch[1]];
    if (matched) {
      return { view: 'info', mode: 'guide', section: matched };
    }
  }

  return { view: 'home', anchor: 'top' };
}

export function buildAppHash(route: AppRoute): string {
  switch (route.view) {
    case 'home':
      return route.anchor && route.anchor !== 'top' ? `#${route.anchor}` : '';
    case 'planner':
      return '#planner';
    case 'shared':
      return `#planner/share/${route.shareId}`;
    case 'cms_admin':
      if (route.cmsHistoryArticleId) {
        return `#admin/information-centre/articles/${route.cmsHistoryArticleId}/history`;
      }
      if (route.cmsSection === 'articles' && route.cmsArticleId) {
        return `#admin/information-centre/articles/${route.cmsArticleId}`;
      }
      if (route.cmsSection === 'sources' && route.cmsSourceId) {
        return `#admin/information-centre/sources/${route.cmsSourceId}`;
      }
      if (route.cmsSection === 'reviews' && route.cmsReviewArticleId) {
        return `#admin/information-centre/reviews/${route.cmsReviewArticleId}`;
      }
      return route.cmsSection && route.cmsSection !== 'overview'
        ? `#admin/information-centre/${route.cmsSection}`
        : '#admin/information-centre';
    case 'portal':
      return route.section && route.section !== 'overview'
        ? `#portal/${route.section}`
        : '#portal';
    case 'info':
      if (route.mode === 'prepare') {
        return route.prepTab && route.prepTab !== 'overview'
          ? `#info-center/prepare/${route.prepTab}`
          : '#info-center/prepare';
      }
      if (route.mode === 'admin') return '#info-center/admin';
      if (route.articleSlug) {
        return `#info-center/article/${route.articleSlug}`;
      }
      if (route.section && route.section !== 'visa_overview') {
        return `#info-center/${INFO_SECTION_SLUGS[route.section]}`;
      }
      return '#info-center';
  }
}

export function infoSectionHash(sectionId: InfoSectionId): string {
  return buildAppHash({ view: 'info', mode: 'guide', section: sectionId });
}

export function infoArticleHash(slug: string): string {
  return buildAppHash({ view: 'info', mode: 'guide', articleSlug: slug });
}

export function getAdjacentInfoSections(sectionId: InfoSectionId): {
  prev: (typeof INFO_SECTIONS)[number] | null;
  next: (typeof INFO_SECTIONS)[number] | null;
  index: number;
} {
  const index = INFO_SECTIONS.findIndex((s) => s.id === sectionId);
  if (index === -1) {
    return { prev: null, next: INFO_SECTIONS[1] ?? null, index: 0 };
  }
  return {
    prev: index > 0 ? INFO_SECTIONS[index - 1] : null,
    next: index < INFO_SECTIONS.length - 1 ? INFO_SECTIONS[index + 1] : null,
    index,
  };
}

export interface InfoSearchHit {
  id: string;
  section: InfoSectionId;
  sectionLabel: string;
  title: string;
  snippet: string;
  kind: 'entry' | 'section';
  contactNumber?: string;
}

/**
 * Pure client-side search across official Information Centre entries and section names.
 * Never invents or generates unsupported visa or legal guidance.
 */
export function searchInfoEntries(
  entries: TravellerInfoEntry[],
  rawQuery: string,
  maxSuggestions = 8
): {
  matchingEntries: TravellerInfoEntry[];
  suggestions: InfoSearchHit[];
} {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return { matchingEntries: [], suggestions: [] };
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const matchesAllTokens = (text: string) => {
    const lower = text.toLowerCase();
    return tokens.every((tok) => lower.includes(tok));
  };

  const sectionSuggestions: InfoSearchHit[] = INFO_SECTIONS.filter((sec) =>
    matchesAllTokens(`${sec.label} ${sec.shortLabel} ${sec.description}`)
  ).map((sec) => ({
    id: `sec:${sec.id}`,
    section: sec.id,
    sectionLabel: sec.shortLabel,
    title: sec.label,
    snippet: sec.description,
    kind: 'section',
  }));

  const matchingEntries = entries.filter((entry) => {
    const haystack = [
      entry.title,
      entry.summary,
      entry.details ?? '',
      entry.sourceName ?? '',
      entry.contactNumber ?? '',
      ...(entry.checklistItems ?? []),
    ].join(' ');
    return matchesAllTokens(haystack);
  });

  const entrySuggestions: InfoSearchHit[] = matchingEntries.map((entry) => ({
    id: `${entry.collection}:${entry.id}`,
    section: entry.section,
    sectionLabel:
      INFO_SECTIONS.find((s) => s.id === entry.section)?.shortLabel ?? entry.section,
    title: entry.title,
    snippet: entry.summary,
    kind: 'entry',
    contactNumber: entry.contactNumber,
  }));

  // Rank exact title matches first while preserving deterministic order
  const ranked = [...entrySuggestions, ...sectionSuggestions].sort((a, b) => {
    const aTitle = a.title.toLowerCase().includes(q) ? 0 : 1;
    const bTitle = b.title.toLowerCase().includes(q) ? 0 : 1;
    if (aTitle !== bTitle) return aTitle - bTitle;
    if (a.kind !== b.kind) return a.kind === 'section' ? -1 : 1;
    return 0;
  });

  return {
    matchingEntries,
    suggestions: ranked.slice(0, maxSuggestions),
  };
}
