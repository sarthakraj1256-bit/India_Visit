import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckSquare,
  ChevronRight,
  Compass,
  ExternalLink,
  Info,
  Phone,
  Settings,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigation } from '@/src/context/NavigationContext';
import { SiteHeader } from '@/src/components/layout/SiteHeader';
import { InfoSearchBar } from '@/src/components/info/InfoSearchBar';
import { InfoCenterAdminPanel } from '@/src/components/info/InfoCenterAdminPanel';
import { PreparationOnboarding } from '@/src/components/info/PreparationOnboarding';
import { PersonalPreparationDashboard } from '@/src/components/info/PersonalPreparationDashboard';
import { PublicArticleDetail } from '@/src/components/info/PublicArticleDetail';
import { PublicCmsArticlesSection } from '@/src/components/info/PublicCmsArticlesSection';
import { CORE_DISCLAIMER } from '@/src/data/infoCenterBaseline';
import { listPublishedInfoEntries } from '@/src/lib/infoCenterApi';
import {
  clearPublicCmsClientCache,
  cmsCategoryToInfoSection,
  fetchPublicCmsArticles,
} from '@/src/lib/infoCmsPublicApi';
import { updateDocumentSeo } from '@/src/lib/seo';
import {
  getAdjacentInfoSections,
  infoArticleHash,
  infoSectionHash,
  searchInfoEntries,
  type InfoSearchHit,
  type PrepDashboardTab,
} from '@/src/lib/navigation';
import {
  deletePreparationProfile,
  loadLocalDraft,
  loadPreparationProfile,
  profileToDraft,
  savePreparationProfile,
  type PersistenceSource,
} from '@/src/lib/preparationApi';
import { loadSavedInfoIds, toggleSavedInfoId } from '@/src/lib/preparationPhase2';
import {
  INFO_SECTIONS,
  type InfoSectionId,
  type TravellerInfoEntry,
} from '@/src/types/infoCenter';
import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';
import type { PreparationDraft, TravellerPreparationProfile } from '@/src/types/preparation';

interface TravellerInfoCenterProps {
  initialView?: 'guide' | 'prepare' | 'admin';
  initialSection?: InfoSectionId;
  initialPrepTab?: PrepDashboardTab;
  initialArticleSlug?: string;
  onExit: () => void;
  onOpenPlanner?: () => void;
  onOpenPortal?: () => void;
}

const CHECKLIST_STORAGE_KEY = 'india-visit:info-centre-checklist:v1';

function loadChecklistState(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function TravellerInfoCenter({
  initialView = 'guide',
  initialSection = 'visa_overview',
  initialPrepTab = 'overview',
  initialArticleSlug,
  onOpenPlanner,
}: TravellerInfoCenterProps) {
  const { user, authReady } = useAuth();
  const { navigateHash } = useNavigation();

  const [view, setView] = useState<'guide' | 'prepare' | 'admin'>(initialView);
  const [activeSection, setActiveSection] = useState<InfoSectionId>(initialSection);
  const [activePrepTab, setActivePrepTab] = useState<PrepDashboardTab>(initialPrepTab);
  const [activeArticleSlug, setActiveArticleSlug] = useState<string | undefined>(initialArticleSlug);
  const [savedInfoIds, setSavedInfoIds] = useState<string[]>(() => loadSavedInfoIds());
  const previousSectionRef = useRef<InfoSectionId>(initialSection);

  const [entries, setEntries] = useState<TravellerInfoEntry[]>([]);
  const [dataSource, setDataSource] = useState<'firestore' | 'baseline'>('baseline');
  const [loading, setLoading] = useState(true);
  const [cmsArticles, setCmsArticles] = useState<PublicInformationArticleProjection[]>([]);
  const [cmsLoading, setCmsLoading] = useState(true);
  const [cmsError, setCmsError] = useState<string | undefined>(undefined);
  const [cmsNextCursor, setCmsNextCursor] = useState<string | null>(null);
  const [cmsHasMore, setCmsHasMore] = useState(false);
  const [cmsLoadingMore, setCmsLoadingMore] = useState(false);
  const [cmsSortBy, setCmsSortBy] = useState<'updatedAt' | 'lastVerifiedDate'>('updatedAt');
  const [searchTerm, setSearchTerm] = useState('');
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>(() =>
    loadChecklistState()
  );

  // Phase 1 Preparation Centre state
  const [prepProfile, setPrepProfile] = useState<TravellerPreparationProfile | null>(null);
  const [prepSource, setPrepSource] = useState<PersistenceSource>('local');
  const [prepNotice, setPrepNotice] = useState<string | undefined>(undefined);
  const [prepLoading, setPrepLoading] = useState(true);
  const [editingPrep, setEditingPrep] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(() => Boolean(loadLocalDraft()));

  // Sync URL route changes (Browser Back/Forward, Direct Links, Mega-Menu, Drawer)
  useEffect(() => {
    setView(initialView);
    setActiveArticleSlug(initialArticleSlug);
    if (initialView === 'guide' && initialSection && !initialArticleSlug) {
      setActiveSection(initialSection);
      previousSectionRef.current = initialSection;
      setSearchTerm('');
    }
    if (initialView === 'prepare' && initialPrepTab) {
      setActivePrepTab(initialPrepTab);
    }
  }, [initialView, initialSection, initialPrepTab, initialArticleSlug]);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    const res = await listPublishedInfoEntries();
    setEntries(res.entries);
    setDataSource(res.source);
    setLoading(false);
  }, []);

  const loadCmsArticles = useCallback(
    async (sort: 'updatedAt' | 'lastVerifiedDate' = cmsSortBy) => {
      setCmsLoading(true);
      setCmsError(undefined);
      const res = await fetchPublicCmsArticles({ limit: 20, sortBy: sort, sortOrder: 'desc' });
      setCmsArticles(res.items);
      setCmsNextCursor(res.nextCursor);
      setCmsHasMore(res.hasMore);
      setCmsError(res.error);
      setCmsLoading(false);
    },
    [cmsSortBy]
  );

  const handleLoadMoreCms = useCallback(async () => {
    if (!cmsNextCursor || cmsLoadingMore) return;
    setCmsLoadingMore(true);
    const res = await fetchPublicCmsArticles({
      limit: 20,
      cursor: cmsNextCursor,
      sortBy: cmsSortBy,
      sortOrder: 'desc',
    });
    setCmsArticles((prev) => {
      const seen = new Set(prev.map((a) => a.id));
      return [...prev, ...res.items.filter((a) => !seen.has(a.id))];
    });
    setCmsNextCursor(res.nextCursor);
    setCmsHasMore(res.hasMore);
    setCmsLoadingMore(false);
  }, [cmsNextCursor, cmsLoadingMore, cmsSortBy]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  useEffect(() => {
    void loadCmsArticles(cmsSortBy);
  }, [loadCmsArticles, cmsSortBy]);

  // Dynamic SEO metadata for Information Centre sections & preparation dashboard
  useEffect(() => {
    if (activeArticleSlug) return;
    if (view === 'prepare') {
      updateDocumentSeo({
        title: 'My India Preparation Dashboard — India Visit',
        description:
          'Personalised pre-departure checklist, travel timeline, customs guide, airport walkthrough, and saved official references for India.',
        canonicalHash: '#info-center/prepare',
      });
      return;
    }
    if (view === 'guide') {
      const sec = INFO_SECTIONS.find((s) => s.id === activeSection) ?? INFO_SECTIONS[0];
      updateDocumentSeo({
        title: `${sec.label} — India Visit Information Centre`,
        description: sec.description,
        canonicalHash: infoSectionHash(sec.id),
      });
    }
  }, [view, activeSection, activeArticleSlug]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setPrepLoading(true);
    void loadPreparationProfile().then((res) => {
      if (!active) return;
      setPrepProfile(res.profile);
      setPrepSource(res.source);
      setPrepNotice(res.syncNotice);
      setPrepLoading(false);
      setHasSavedDraft(Boolean(loadLocalDraft()));
    });
    return () => {
      active = false;
    };
  }, [authReady, user?.uid]);

  const goToSection = useCallback(
    (sectionId: InfoSectionId) => {
      previousSectionRef.current = sectionId;
      setActiveArticleSlug(undefined);
      setSearchTerm('');
      setActiveSection(sectionId);
      setView('guide');
      navigateHash(infoSectionHash(sectionId));
    },
    [navigateHash]
  );

  const openCmsArticle = useCallback(
    (slug: string) => {
      setSearchTerm('');
      setView('guide');
      setActiveArticleSlug(slug);
      navigateHash(infoArticleHash(slug));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigateHash]
  );

  const goToMode = useCallback(
    (mode: 'guide' | 'prepare' | 'admin') => {
      setActiveArticleSlug(undefined);
      if (mode === 'prepare') {
        setEditingPrep(false);
        navigateHash('#info-center/prepare');
      } else if (mode === 'admin') {
        navigateHash('#info-center/admin');
      } else {
        navigateHash(infoSectionHash(previousSectionRef.current));
      }
    },
    [navigateHash]
  );

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, hash: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigateHash(hash);
  };

  const handleSearchSelectHit = (hit: InfoSearchHit) => {
    goToSection(hit.section);
  };

  const handlePrepTabChange = useCallback(
    (tab: PrepDashboardTab) => {
      setActivePrepTab(tab);
      navigateHash(tab === 'overview' ? '#info-center/prepare' : `#info-center/prepare/${tab}`);
    },
    [navigateHash]
  );

  const handleToggleSavedInfo = useCallback((entryId: string) => {
    setSavedInfoIds((prev) => toggleSavedInfoId(prev, entryId));
  }, []);

  const handleCompleteOnboarding = async (draft: PreparationDraft) => {
    const res = await savePreparationProfile(draft, prepProfile);
    setPrepProfile(res.profile);
    setPrepSource(res.source);
    setPrepNotice(res.syncNotice);
    setEditingPrep(false);
    setHasSavedDraft(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeletePreparation = async () => {
    await deletePreparationProfile();
    setPrepProfile(null);
    setPrepSource('local');
    setPrepNotice(undefined);
    setEditingPrep(false);
    setHasSavedDraft(false);
  };

  const toggleCheck = (key: string) => {
    setCheckedItems((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const resetChecklists = () => {
    setCheckedItems({});
    try {
      window.localStorage.removeItem(CHECKLIST_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const visibleEntries = useMemo(() => {
    if (normalizedQuery) {
      return searchInfoEntries(entries, searchTerm).matchingEntries;
    }
    return entries.filter((entry) => entry.section === activeSection);
  }, [entries, activeSection, normalizedQuery, searchTerm]);

  const visibleCmsArticles = useMemo(() => {
    const publishedOnly = cmsArticles.filter(
      (a) => a.status === 'published' && a.approvalStatus === 'approved'
    );
    if (normalizedQuery) {
      const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
      return publishedOnly.filter((a) => {
        const hay = [
          a.title,
          a.summary,
          a.officialSourceAuthority,
          a.category,
          a.content.replace(/<[^>]+>/g, ' '),
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    }
    const matchingSection = publishedOnly.filter(
      (a) => cmsCategoryToInfoSection(a.category) === activeSection
    );
    return matchingSection;
  }, [cmsArticles, activeSection, normalizedQuery]);

  const recentCmsArticles = useMemo(
    () =>
      cmsArticles
        .filter((a) => a.status === 'published' && a.approvalStatus === 'approved')
        .slice(0, 4),
    [cmsArticles]
  );

  const latestReviewedDate = useMemo(() => {
    const dates = entries
      .map((e) => e.lastReviewedDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    return dates.length > 0 ? dates[dates.length - 1] : '2026-12-31';
  }, [entries]);

  const currentSectionMeta =
    INFO_SECTIONS.find((s) => s.id === activeSection) ?? INFO_SECTIONS[0];
  const { prev: prevSection, next: nextSection } = getAdjacentInfoSections(activeSection);

  const currentCrumbLabel = activeArticleSlug
    ? 'Published Guide'
    : view === 'prepare'
      ? prepProfile
        ? 'My Preparation Dashboard'
        : 'Preparation Setup'
      : view === 'admin'
        ? 'Manage Content'
        : normalizedQuery
          ? 'Search Results'
          : currentSectionMeta.shortLabel;

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      {/* Unified Site Header (desktop nav + Info Centre mega-menu + mobile animated hamburger) */}
      <SiteHeader
        variant="solid"
        subtitle="Information Centre"
        rightSlot={
          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => goToMode('prepare')}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                view === 'prepare'
                  ? 'bg-burgundy text-cream'
                  : 'border border-burgundy/35 text-burgundy hover:bg-cream-warm'
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {prepProfile ? 'My Preparation' : hasSavedDraft ? 'Resume Setup' : 'Personalise'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => goToMode(view === 'admin' ? 'guide' : 'admin')}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                view === 'admin'
                  ? 'bg-burgundy text-cream'
                  : 'border border-line text-ink-muted hover:text-burgundy hover:bg-cream-warm'
              }`}
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">{view === 'admin' ? 'Public Guide' : 'Manage'}</span>
            </button>
          </div>
        }
      />

      <main className="flex-1 max-w-[1220px] w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        {/* Clickable Breadcrumbs + Back to Information Centre control */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="flex flex-wrap items-center gap-1.5 text-ink-muted">
              <li>
                <a
                  href="#top"
                  onClick={(e) => handleLinkClick(e, '#top')}
                  className="hover:text-burgundy underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                >
                  Home
                </a>
              </li>
              <li aria-hidden="true">
                <ChevronRight className="w-3.5 h-3.5 text-ink-muted/70" />
              </li>
              <li>
                <a
                  href="#info-center"
                  onClick={(e) => handleLinkClick(e, '#info-center')}
                  className="hover:text-burgundy underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                >
                  Traveller Information Centre
                </a>
              </li>
              <li aria-hidden="true">
                <ChevronRight className="w-3.5 h-3.5 text-ink-muted/70" />
              </li>
              <li aria-current="page" className="font-semibold text-burgundy">
                {currentCrumbLabel}
              </li>
            </ol>
          </nav>

          {(view !== 'guide' || activeSection !== 'visa_overview' || normalizedQuery) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                if (view !== 'guide') {
                  goToSection(previousSectionRef.current);
                } else {
                  goToSection('visa_overview');
                }
              }}
              className="inline-flex items-center gap-1.5 font-medium text-burgundy hover:text-terracotta cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {view !== 'guide'
                  ? 'Back to Information Centre'
                  : 'Back to Overview'}
              </span>
            </button>
          )}
        </div>

        {/* Hero Band */}
        <section className="rounded-2xl bg-burgundy-deep text-cream on-dark p-6 sm:p-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-gold-soft tracking-wide">
              Official Reference Guide · International Visitors to India
            </p>
            <p className="text-xs text-cream/75 tabular-nums">
              Last reviewed: <strong className="text-cream">{latestReviewedDate}</strong>
              {dataSource === 'firestore' ? ' · Live CMS' : ' · Verified Baseline'}
            </p>
          </div>
          <h1 className="font-editorial text-[clamp(1.9rem,3.6vw,3.1rem)] leading-[1.08] font-medium max-w-3xl">
            International Traveller Information Centre
          </h1>
          <p className="text-sm sm:text-base text-cream/85 max-w-[66ch] leading-relaxed">
            Calm, source-linked orientation covering Indian visa categories, official{' '}
            <code>.gov.in</code> portals, entry and exit rules, customs allowances, currency
            declaration, pre-departure preparation, airport arrival, and pan-India emergency
            numbers.
          </p>

          <div
            className="pt-1 flex flex-wrap gap-2"
            role="tablist"
            aria-label="Information Centre views"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === 'guide'}
              onClick={() => goToMode('guide')}
              className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft ${
                view === 'guide'
                  ? 'bg-cream text-burgundy'
                  : 'bg-cream/10 text-cream hover:bg-cream/20'
              }`}
            >
              Information Guide
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'prepare'}
              onClick={() => goToMode('prepare')}
              className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft ${
                view === 'prepare'
                  ? 'bg-cream text-burgundy'
                  : 'bg-cream/10 text-cream hover:bg-cream/20'
              }`}
            >
              {prepProfile
                ? 'My Preparation Dashboard'
                : hasSavedDraft
                  ? 'Resume Preparation Setup'
                  : 'Personalise My Preparation'}
            </button>
          </div>

          <div className="pt-4 border-t border-cream/15 flex items-start gap-3 text-xs text-cream/85 leading-relaxed max-w-4xl">
            <Info className="w-4 h-4 text-gold-soft shrink-0 mt-0.5" aria-hidden="true" />
            <p>{CORE_DISCLAIMER}</p>
          </div>
        </section>

        {view === 'admin' ? (
          <InfoCenterAdminPanel
            onDataChanged={() => {
              clearPublicCmsClientCache();
              void loadEntries();
              void loadCmsArticles(cmsSortBy);
            }}
          />
        ) : activeArticleSlug ? (
          <PublicArticleDetail
            slug={activeArticleSlug}
            savedInfoIds={savedInfoIds}
            onToggleSavedInfo={handleToggleSavedInfo}
            onBackToGuide={(sec) => goToSection(sec ?? 'visa_overview')}
          />
        ) : view === 'prepare' ? (
          prepLoading ? (
            <div className="space-y-4">
              <div className="h-24 rounded-2xl bg-cream-warm/80 animate-pulse" />
              <div className="h-64 rounded-2xl bg-cream-warm/80 animate-pulse" />
            </div>
          ) : prepProfile && !editingPrep ? (
            <PersonalPreparationDashboard
              profile={prepProfile}
              source={prepSource}
              syncNotice={prepNotice}
              entries={entries}
              cmsArticles={cmsArticles}
              activeTab={activePrepTab}
              onTabChange={handlePrepTabChange}
              savedInfoIds={savedInfoIds}
              onToggleSavedInfo={handleToggleSavedInfo}
              onEdit={() => setEditingPrep(true)}
              onDelete={handleDeletePreparation}
              onOpenGuideSection={goToSection}
              onOpenCmsArticle={openCmsArticle}
              onOpenPlanner={onOpenPlanner}
            />
          ) : (
            <PreparationOnboarding
              initialDraft={prepProfile ? profileToDraft(prepProfile) : undefined}
              isEditing={Boolean(prepProfile && editingPrep)}
              isSignedIn={Boolean(user)}
              emailVerified={Boolean(user?.emailVerified)}
              onComplete={handleCompleteOnboarding}
              onCancel={prepProfile && editingPrep ? () => setEditingPrep(false) : undefined}
              onBrowseAsGuest={() => {
                setHasSavedDraft(Boolean(loadLocalDraft()));
                goToMode('guide');
              }}
            />
          )
        ) : (
          <div className="space-y-8">
            {/* Subtle onboarding prompt banner on public guide */}
            {!prepProfile && (
              <div className="rounded-2xl bg-cream-light border border-burgundy/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-editorial text-xl font-medium text-burgundy">
                    {hasSavedDraft
                      ? 'Continue your personalised preparation setup'
                      : 'Want a personalised preparation checklist?'}
                  </p>
                  <p className="text-xs text-ink-muted max-w-[62ch]">
                    Answer 4 short steps (no account or passport number required) to view relevant
                    official guidance, trip countdown, and an interactive checklist.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => goToMode('prepare')}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep whitespace-nowrap self-start sm:self-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  {hasSavedDraft ? 'Resume setup' : 'Start setup'}
                </button>
              </div>
            )}

            {/* Global Search Bar with Live Suggestions & Keyboard Navigation */}
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <InfoSearchBar
                entries={entries}
                cmsArticles={cmsArticles}
                value={searchTerm}
                onChange={setSearchTerm}
                onSelectHit={handleSearchSelectHit}
                onSelectCmsArticle={openCmsArticle}
                onJumpSection={goToSection}
              />

              <div className="flex items-center gap-2 text-xs text-ink-muted md:pt-3 shrink-0">
                <ShieldCheck className="w-4 h-4 text-terracotta shrink-0" aria-hidden="true" />
                <span>Zero passport numbers collected</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Mobile/Tablet Section Dropdown + Scrollable Strip */}
              <div className="lg:hidden space-y-3">
                <div>
                  <label
                    htmlFor="mobile-info-section-select"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Jump to section
                  </label>
                  <select
                    id="mobile-info-section-select"
                    value={activeSection}
                    onChange={(e) => goToSection(e.target.value as InfoSectionId)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-line bg-cream-light text-burgundy font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                  >
                    {INFO_SECTIONS.map((sec, idx) => (
                      <option key={sec.id} value={sec.id}>
                        {idx + 1}. {sec.label}
                      </option>
                    ))}
                  </select>
                </div>

                <nav
                  aria-label="Information sections scroll bar"
                  className="flex gap-1.5 overflow-x-auto pb-1"
                >
                  {INFO_SECTIONS.map((sec) => {
                    const selected = !normalizedQuery && activeSection === sec.id;
                    return (
                      <a
                        key={sec.id}
                        href={infoSectionHash(sec.id)}
                        aria-current={selected ? 'page' : undefined}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          goToSection(sec.id);
                        }}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 flex items-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          selected
                            ? 'bg-burgundy text-cream'
                            : 'bg-cream-light border border-line text-ink-muted hover:text-burgundy'
                        }`}
                      >
                        {sec.shortLabel}
                      </a>
                    );
                  })}
                </nav>
              </div>

              {/* Desktop Persistent Left Sidebar */}
              <nav
                aria-label="Information sections"
                className="hidden lg:flex lg:col-span-3 flex-col gap-1 lg:sticky lg:top-24 rounded-2xl bg-cream-light border border-line p-3"
              >
                <p className="px-3 pt-1 pb-2 text-[11px] font-semibold uppercase tracking-wider text-terracotta">
                  Guide Sections
                </p>
                {INFO_SECTIONS.map((sec, idx) => {
                  const selected = !normalizedQuery && activeSection === sec.id;
                  return (
                    <a
                      key={sec.id}
                      href={infoSectionHash(sec.id)}
                      aria-current={selected ? 'page' : undefined}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        goToSection(sec.id);
                      }}
                      className={`min-h-[42px] px-3 py-2 rounded-lg text-left text-sm font-medium flex items-center gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                        selected
                          ? 'bg-burgundy text-cream'
                          : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                      }`}
                    >
                      <span
                        className={`text-[11px] tabular-nums w-4 shrink-0 ${
                          selected ? 'text-gold-soft' : 'text-ink-muted/70'
                        }`}
                      >
                        {idx + 1}.
                      </span>
                      <span className="truncate">{sec.shortLabel}</span>
                    </a>
                  );
                })}
                <div className="mt-2 pt-2 border-t border-line">
                  <a
                    href="#info-center/prepare"
                    onClick={(e) => handleLinkClick(e, '#info-center/prepare')}
                    className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium text-burgundy hover:bg-cream-warm flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                  >
                    <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>My Preparation Dashboard</span>
                  </a>
                </div>
              </nav>

              {/* Main Content Column */}
              <div className="lg:col-span-9 space-y-6">
                <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
                      {normalizedQuery
                        ? `Search results (${visibleEntries.length})`
                        : currentSectionMeta.label}
                    </h2>
                    <p className="mt-1 text-sm text-ink-muted">
                      {normalizedQuery
                        ? `Showing entries matching "${searchTerm.trim()}" across all official sections.`
                        : currentSectionMeta.description}
                    </p>
                  </div>
                  {(activeSection === 'documents' || activeSection === 'preparation') &&
                    !normalizedQuery && (
                      <button
                        type="button"
                        onClick={resetChecklists}
                        className="text-xs text-burgundy underline hover:text-terracotta cursor-pointer whitespace-nowrap self-start sm:self-auto"
                      >
                        Reset local ticks
                      </button>
                    )}
                </div>

                {/* Live Published CMS Guides for the active category or search */}
                <PublicCmsArticlesSection
                  articles={
                    normalizedQuery
                      ? visibleCmsArticles
                      : visibleCmsArticles.length > 0
                        ? visibleCmsArticles
                        : activeSection === 'visa_overview'
                          ? recentCmsArticles
                          : []
                  }
                  heading={
                    normalizedQuery
                      ? `Published Guides (${visibleCmsArticles.length})`
                      : visibleCmsArticles.length > 0
                        ? `Published ${currentSectionMeta.shortLabel} Guides`
                        : 'Recently Updated Published Guides'
                  }
                  description={
                    normalizedQuery
                      ? 'Approved guides matching your search query from the live Information Centre.'
                      : 'Verified, published guides from the official India Visit editorial registry.'
                  }
                  searchQuery={normalizedQuery ? searchTerm : undefined}
                  loading={cmsLoading}
                  error={cmsError}
                  hasMore={cmsHasMore}
                  loadingMore={cmsLoadingMore}
                  sortBy={cmsSortBy}
                  onSortChange={setCmsSortBy}
                  onLoadMore={() => void handleLoadMoreCms()}
                  onRetry={() => {
                    clearPublicCmsClientCache();
                    void loadCmsArticles(cmsSortBy);
                  }}
                  savedInfoIds={savedInfoIds}
                  onToggleSavedInfo={handleToggleSavedInfo}
                  onOpenArticle={openCmsArticle}
                />

                {loading ? (
                  <div className="space-y-4">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-32 rounded-2xl bg-cream-warm/80 animate-pulse" />
                    ))}
                  </div>
                ) : visibleEntries.length === 0 && visibleCmsArticles.length === 0 ? (
                  <div className="rounded-2xl bg-cream-light border border-line p-8 text-center space-y-3">
                    <p className="font-editorial text-xl text-burgundy">No matching guidance found</p>
                    <p className="text-sm text-ink-muted">
                      Try a broader keyword or select another category from the navigation menu.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="min-h-[40px] px-4 py-2 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
                    >
                      Clear search
                    </button>
                  </div>
                ) : visibleEntries.length === 0 ? null : (
                  <div className="space-y-5">
                    {visibleEntries.map((entry) => {
                      const isEmergency = entry.section === 'emergency';
                      return (
                        <article
                          key={`${entry.collection}-${entry.id}`}
                          className={`rounded-2xl border p-6 space-y-4 ${
                            isEmergency
                              ? 'bg-cream-light border-burgundy/25'
                              : 'bg-cream-light border-line'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted tabular-nums">
                                <button
                                  type="button"
                                  onClick={() => goToSection(entry.section)}
                                  className="font-semibold uppercase tracking-wide text-terracotta hover:underline cursor-pointer"
                                >
                                  {INFO_SECTIONS.find((s) => s.id === entry.section)?.shortLabel ??
                                    entry.section}
                                </button>
                                <span aria-hidden="true">·</span>
                                <span>Reviewed {entry.lastReviewedDate ?? latestReviewedDate}</span>
                              </div>
                              <h3 className="font-editorial text-2xl font-medium text-burgundy leading-snug">
                                {entry.title}
                              </h3>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                aria-pressed={savedInfoIds.includes(entry.id)}
                                onClick={() => handleToggleSavedInfo(entry.id)}
                                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                                  savedInfoIds.includes(entry.id)
                                    ? 'bg-burgundy/10 border-burgundy/35 text-burgundy'
                                    : 'bg-white/70 border-line text-ink-muted hover:text-burgundy hover:border-burgundy/30'
                                }`}
                              >
                                <Bookmark
                                  className={`w-3.5 h-3.5 ${savedInfoIds.includes(entry.id) ? 'fill-burgundy' : ''}`}
                                  aria-hidden="true"
                                />
                                <span>{savedInfoIds.includes(entry.id) ? 'Saved' : 'Save'}</span>
                              </button>

                              {entry.contactNumber && (
                                <a
                                  href={`tel:${entry.contactNumber.split('/')[0].replace(/[^0-9+]/g, '')}`}
                                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-burgundy text-cream text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 hover:bg-burgundy-deep transition-colors"
                                >
                                  <Phone className="w-4 h-4" aria-hidden="true" />
                                  {entry.contactNumber}
                                </a>
                              )}
                            </div>
                          </div>

                          <p className="text-sm text-ink leading-relaxed">{entry.summary}</p>

                          {entry.details && (
                            <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line">
                              {entry.details}
                            </p>
                          )}

                          {entry.checklistItems && entry.checklistItems.length > 0 && (
                            <ul className="pt-2 space-y-2 border-t border-line/70">
                              {entry.checklistItems.map((item, idx) => {
                                const checkKey = `${entry.id}:${idx}`;
                                const checked = Boolean(checkedItems[checkKey]);
                                return (
                                  <li key={checkKey}>
                                    <button
                                      type="button"
                                      onClick={() => toggleCheck(checkKey)}
                                      className="w-full text-left flex items-start gap-2.5 py-1 text-sm cursor-pointer group"
                                    >
                                      {checked ? (
                                        <CheckSquare
                                          className="w-4 h-4 text-burgundy shrink-0 mt-0.5"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Square
                                          className="w-4 h-4 text-ink-muted group-hover:text-burgundy shrink-0 mt-0.5"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span
                                        className={
                                          checked ? 'text-ink-muted line-through' : 'text-ink'
                                        }
                                      >
                                        {item}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                              <li className="pt-1 text-[11px] text-ink-muted">
                                Checkmarks stay strictly in your browser and are never transmitted or
                                stored on our servers.
                              </li>
                            </ul>
                          )}

                          {entry.disclaimer && (
                            <p className="px-3.5 py-2.5 rounded-lg bg-cream-warm text-xs text-ink-muted border border-line/70">
                              {entry.disclaimer}
                            </p>
                          )}

                          <div className="pt-3 border-t border-line/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-ink-muted">
                              Source:{' '}
                              <span className="text-ink font-medium">
                                {entry.sourceName || 'Official Government Source'}
                              </span>
                            </span>
                            <a
                              href={entry.officialSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-burgundy underline decoration-gold/60 underline-offset-4 hover:text-terracotta"
                            >
                              Open official source
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {/* Contextual Page-to-Page Navigation */}
                {!normalizedQuery && (
                  <nav
                    aria-label="Section pagination"
                    className="pt-6 border-t border-line space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {prevSection ? (
                        <a
                          href={infoSectionHash(prevSection.id)}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                            e.preventDefault();
                            goToSection(prevSection.id);
                          }}
                          className="rounded-xl border border-line bg-cream-light px-4 py-3.5 hover:border-burgundy/40 hover:bg-cream-warm/60 transition-colors flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                        >
                          <ArrowLeft className="w-4 h-4 text-burgundy shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <span className="block text-[11px] text-ink-muted">Previous</span>
                            <span className="block text-sm font-medium text-burgundy truncate">
                              {prevSection.shortLabel}
                            </span>
                          </div>
                        </a>
                      ) : (
                        <div className="hidden sm:block" aria-hidden="true" />
                      )}

                      {nextSection && (
                        <a
                          href={infoSectionHash(nextSection.id)}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                            e.preventDefault();
                            goToSection(nextSection.id);
                          }}
                          className="rounded-xl border border-line bg-cream-light px-4 py-3.5 hover:border-burgundy/40 hover:bg-cream-warm/60 transition-colors flex items-center justify-end gap-3 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                        >
                          <div className="min-w-0">
                            <span className="block text-[11px] text-ink-muted">Next</span>
                            <span className="block text-sm font-medium text-burgundy truncate">
                              {nextSection.shortLabel}
                            </span>
                          </div>
                          <ArrowRight className="w-4 h-4 text-burgundy shrink-0" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <a
                        href="#info-center"
                        onClick={(e) => handleLinkClick(e, '#info-center')}
                        className="inline-flex items-center gap-1.5 font-medium text-burgundy underline underline-offset-4 hover:text-terracotta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        Back to Information Centre
                      </a>
                      <a
                        href="#info-center/prepare"
                        onClick={(e) => handleLinkClick(e, '#info-center/prepare')}
                        className="inline-flex items-center gap-1.5 font-medium text-burgundy underline underline-offset-4 hover:text-terracotta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                      >
                        <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                        Return to My Journey
                      </a>
                    </div>
                  </nav>
                )}

                {/* Bottom official disclaimer */}
                <div className="rounded-xl bg-cream-warm border border-line p-5 text-xs text-ink-muted leading-relaxed space-y-1.5">
                  <p className="font-semibold text-burgundy">Important Notice</p>
                  <p>
                    India Visit does not determine visa eligibility, act as an immigration agent,
                    process or issue Indian visas, or guarantee visa approval. Regulations,
                    duty-free thresholds, and fees change by official government notification.
                    Always verify directly with{' '}
                    <a
                      href="https://indianvisaonline.gov.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-burgundy underline"
                    >
                      indianvisaonline.gov.in
                    </a>
                    ,{' '}
                    <a
                      href="https://boi.gov.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-burgundy underline"
                    >
                      boi.gov.in
                    </a>
                    , and{' '}
                    <a
                      href="https://www.cbic.gov.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-burgundy underline"
                    >
                      cbic.gov.in
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
