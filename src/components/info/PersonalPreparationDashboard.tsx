import { useMemo, useState } from 'react';
import {
  Bookmark,
  Calendar,
  CalendarClock,
  CheckSquare,
  Cloud,
  Download,
  Edit3,
  ExternalLink,
  HardDrive,
  Info,
  Landmark,
  MapPin,
  Phone,
  PlaneLanding,
  RotateCcw,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { countryNameByCode, LANGUAGE_OPTIONS } from '@/src/data/countries';
import { AirportArrivalGuide } from '@/src/components/info/AirportArrivalGuide';
import { CustomsCurrencyGuide } from '@/src/components/info/CustomsCurrencyGuide';
import { PreparationTimeline } from '@/src/components/info/PreparationTimeline';
import type { PrepDashboardTab } from '@/src/lib/navigation';
import { buildPersonalisedGuidance, type PersistenceSource } from '@/src/lib/preparationApi';
import { downloadTravelPackPdf } from '@/src/lib/travelPackPdf';
import {
  cmsBookmarkId,
  cmsCategoryLabel,
  filterRelevantPublicCmsArticles,
} from '@/src/lib/infoCmsPublicApi';
import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';
import { INFO_SECTIONS, type TravellerInfoEntry } from '@/src/types/infoCenter';
import {
  ARRANGEMENTS_STATUS_OPTIONS,
  ARRIVAL_ENTRY_POINTS,
  type TravellerPreparationProfile,
} from '@/src/types/preparation';

interface PersonalPreparationDashboardProps {
  profile: TravellerPreparationProfile;
  source: PersistenceSource;
  syncNotice?: string;
  entries: TravellerInfoEntry[];
  cmsArticles?: PublicInformationArticleProjection[];
  activeTab: PrepDashboardTab;
  onTabChange: (tab: PrepDashboardTab) => void;
  savedInfoIds: string[];
  onToggleSavedInfo: (entryId: string) => void;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onOpenGuideSection: (sectionId: TravellerInfoEntry['section']) => void;
  onOpenCmsArticle?: (slug: string) => void;
  onOpenPlanner?: () => void;
}

const DASHBOARD_TABS: Array<{
  id: PrepDashboardTab;
  label: string;
  icon: typeof CheckSquare;
}> = [
  { id: 'overview', label: 'Overview & Checklist', icon: CheckSquare },
  { id: 'timeline', label: 'Travel Timeline', icon: CalendarClock },
  { id: 'customs', label: 'Customs & Currency', icon: Landmark },
  { id: 'arrival', label: 'Airport Arrival', icon: PlaneLanding },
  { id: 'saved', label: 'Saved Info', icon: Bookmark },
];

const PREP_CHECKLIST_KEY = 'india-visit:prep-checklist:v1';

function loadCheckedMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREP_CHECKLIST_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function PersonalPreparationDashboard({
  profile,
  source,
  syncNotice,
  entries,
  cmsArticles = [],
  activeTab,
  onTabChange,
  savedInfoIds,
  onToggleSavedInfo,
  onEdit,
  onDelete,
  onOpenGuideSection,
  onOpenCmsArticle,
  onOpenPlanner,
}: PersonalPreparationDashboardProps) {
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadCheckedMap());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const guidance = useMemo(
    () => buildPersonalisedGuidance(profile, entries),
    [profile, entries]
  );

  const relevantCmsArticles = useMemo(
    () => filterRelevantPublicCmsArticles(cmsArticles, profile, 4),
    [cmsArticles, profile]
  );

  const savedCmsArticles = useMemo(
    () =>
      cmsArticles.filter(
        (a) =>
          a.status === 'published' &&
          a.approvalStatus === 'approved' &&
          savedInfoIds.includes(cmsBookmarkId(a.id))
      ),
    [cmsArticles, savedInfoIds]
  );

  const pdfPublishedArticles = useMemo(() => {
    const byId = new Map<string, PublicInformationArticleProjection>();
    for (const a of [...savedCmsArticles, ...relevantCmsArticles]) {
      if (a.status === 'published' && a.approvalStatus === 'approved') {
        byId.set(a.id, a);
      }
    }
    return Array.from(byId.values());
  }, [savedCmsArticles, relevantCmsArticles]);

  const toggleItem = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(PREP_CHECKLIST_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const resetChecklist = () => {
    setCheckedMap({});
    try {
      window.localStorage.removeItem(PREP_CHECKLIST_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const totalTasks = guidance.checklist.length;
  const completedTasks = guidance.checklist.filter((item) => checkedMap[item.id]).length;
  const remainingTasks = Math.max(0, totalTasks - completedTasks);
  const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const entryPointMeta = ARRIVAL_ENTRY_POINTS.find((ep) => ep.id === profile.arrivalEntryPoint);
  const arrangementsMeta = ARRANGEMENTS_STATUS_OPTIONS.find(
    (a) => a.id === profile.arrangementsStatus
  );
  const languageLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === profile.preferredLanguage)?.label ??
    profile.preferredLanguage;

  const groupedChecklist = useMemo(() => {
    const map = new Map<string, typeof guidance.checklist>();
    for (const item of guidance.checklist) {
      const existing = map.get(item.group) ?? [];
      existing.push(item);
      map.set(item.group, existing);
    }
    return Array.from(map.entries());
  }, [guidance.checklist]);

  const updatedDateLabel = profile.updatedAt ? profile.updatedAt.slice(0, 10) : 'Today';

  return (
    <div className="space-y-8">
      {/* Top Action & Status Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-line">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-terracotta">
              {source === 'firestore' ? (
                <>
                  <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                  Synced to your account
                </>
              ) : (
                <>
                  <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                  Saved privately in this browser
                </>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Profile updated {updatedDateLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Sources reviewed {guidance.lastReviewedDate}</span>
          </div>
          <h2 className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Your India Preparation Dashboard
          </h2>
          <p className="text-sm text-ink-muted max-w-[65ch]">
            Personalised orientation for{' '}
            <strong className="text-ink">{guidance.purposeLabel}</strong> — strictly informational,
            citing official Indian government portals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => downloadTravelPackPdf({ publishedArticles: pdfPublishedArticles })}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-lg border border-burgundy/35 text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Travel Pack PDF
          </button>
          {onOpenPlanner && (
            <button
              type="button"
              onClick={onOpenPlanner}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-line text-xs font-medium text-ink hover:bg-cream-warm cursor-pointer"
            >
              Open Trip Planner
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            Edit profile
          </button>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-lg border border-line text-xs font-medium text-ink-muted hover:text-red-700 hover:border-red-200 hover:bg-red-50/60 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Delete
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-xs">
              <span className="text-red-900 font-medium">Delete profile?</span>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-2.5 py-1 rounded bg-red-700 text-white font-medium hover:bg-red-800 cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Removing…' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2 py-1 rounded text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {syncNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-cream-warm border border-line text-xs text-ink leading-relaxed flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
          <p>{syncNotice}</p>
        </div>
      )}

      {/* Travel Overview Metrics Band */}
      <section aria-label="Travel overview" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Calendar className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
            Trip dates
          </div>
          <p className="font-editorial text-xl font-medium text-burgundy tabular-nums">
            {profile.arrivalDate} → {profile.departureDate}
          </p>
          <p className="text-xs text-ink-muted tabular-nums">
            {guidance.tripLengthDays !== null ? `${guidance.tripLengthDays} days` : 'Dates saved'}
            {guidance.daysUntilArrival !== null && guidance.daysUntilArrival > 0
              ? ` · ${guidance.daysUntilArrival} days until arrival`
              : guidance.daysUntilArrival === 0
                ? ' · Arrival is today'
                : ''}
          </p>
        </div>

        <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Users className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
            Nationality &amp; group
          </div>
          <p className="font-editorial text-xl font-medium text-burgundy">
            {countryNameByCode(profile.nationalityCode)}
          </p>
          <p className="text-xs text-ink-muted">
            Resides in {countryNameByCode(profile.residenceCountryCode)} · {profile.travellerCount}{' '}
            {profile.travellerCount === 1 ? 'traveller' : 'travellers'}
          </p>
        </div>

        <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <PlaneLanding className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
            Entry point
          </div>
          <p className="font-editorial text-xl font-medium text-burgundy leading-tight">
            {entryPointMeta ? entryPointMeta.label.split(' — ')[0] : profile.arrivalEntryPoint}
          </p>
          <p className="text-xs text-ink-muted">
            {profile.isFirstVisit ? 'First visit to India' : 'Returning visitor'} · {languageLabel}
          </p>
        </div>

        <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Preparation checklist</span>
            <span className="font-semibold text-burgundy tabular-nums">{progressPct}%</span>
          </div>
          <p className="font-editorial text-xl font-medium text-burgundy tabular-nums">
            {remainingTasks === 0
              ? 'All items checked'
              : `${remainingTasks} task${remainingTasks === 1 ? '' : 's'} remaining`}
          </p>
          <div className="h-1.5 rounded-full bg-cream-warm overflow-hidden">
            <div
              className="h-full bg-burgundy transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Phase 2 Deep-Linkable Dashboard Sub-Navigation */}
      <nav
        aria-label="Preparation dashboard sections"
        className="flex gap-1.5 overflow-x-auto pb-1 border-b border-line"
      >
        {DASHBOARD_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onTabChange(tab.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-t-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors cursor-pointer border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                active
                  ? 'border-burgundy bg-cream-light text-burgundy'
                  : 'border-transparent text-ink-muted hover:text-burgundy hover:bg-cream-warm/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {tab.label}
                {tab.id === 'saved' && savedInfoIds.length > 0 ? ` (${savedInfoIds.length})` : ''}
              </span>
            </button>
          );
        })}
      </nav>

      {activeTab === 'timeline' ? (
        <PreparationTimeline profile={profile} />
      ) : activeTab === 'customs' ? (
        <CustomsCurrencyGuide />
      ) : activeTab === 'arrival' ? (
        <AirportArrivalGuide defaultEntryPointId={profile.arrivalEntryPoint} />
      ) : activeTab === 'saved' ? (
        <section aria-label="Saved official information" className="space-y-5">
          <div className="rounded-2xl bg-cream-light border border-line p-6 space-y-1.5">
            <h3 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
              Saved Official Information
            </h3>
            <p className="text-xs text-ink-muted">
              Bookmarks stay strictly in this browser so you can quickly reopen visa, customs,
              currency, or emergency guides offline.
            </p>
          </div>
          {savedInfoIds.length === 0 ? (
            <div className="rounded-2xl bg-cream-light border border-line p-8 text-center space-y-3">
              <Bookmark className="w-6 h-6 text-terracotta mx-auto" aria-hidden="true" />
              <p className="font-editorial text-xl text-burgundy">No saved guides yet</p>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                Click &ldquo;Save&rdquo; on any card inside the Traveller Information Centre to
                bookmark official rules and links here.
              </p>
              <button
                type="button"
                onClick={() => onOpenGuideSection('visa_overview')}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
              >
                Browse Information Guide
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {savedCmsArticles.map((article) => (
                <article
                  key={`cms-${article.id}`}
                  className="rounded-2xl bg-cream-light border border-burgundy/25 p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-terracotta">
                        {cmsCategoryLabel(article.category)} · Published Guide
                      </p>
                      <h4 className="font-editorial text-xl font-medium text-burgundy">
                        {article.title}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleSavedInfo(cmsBookmarkId(article.id))}
                      className="text-xs font-medium text-ink-muted hover:text-red-700 underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <p className="text-sm text-ink leading-relaxed">{article.summary}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/70 text-xs">
                    {onOpenCmsArticle ? (
                      <button
                        type="button"
                        onClick={() => onOpenCmsArticle(article.slug)}
                        className="font-medium text-burgundy underline hover:text-terracotta cursor-pointer"
                      >
                        Read full guide
                      </button>
                    ) : (
                      <span className="text-ink-muted">
                        Verified {article.lastVerifiedDate ?? article.updatedAt.slice(0, 10)}
                      </span>
                    )}
                    <a
                      href={article.officialSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-burgundy underline hover:text-terracotta"
                    >
                      {article.officialSourceAuthority}
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}
              {entries
                .filter((e) => savedInfoIds.includes(e.id))
                .map((entry) => (
                  <article
                    key={`${entry.collection}-${entry.id}`}
                    className="rounded-2xl bg-cream-light border border-line p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-terracotta">
                          {INFO_SECTIONS.find((s) => s.id === entry.section)?.shortLabel ??
                            entry.section}
                        </p>
                        <h4 className="font-editorial text-xl font-medium text-burgundy">
                          {entry.title}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleSavedInfo(entry.id)}
                        className="text-xs font-medium text-ink-muted hover:text-red-700 underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <p className="text-sm text-ink leading-relaxed">{entry.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/70 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenGuideSection(entry.section)}
                        className="font-medium text-burgundy underline hover:text-terracotta cursor-pointer"
                      >
                        Open in guide
                      </button>
                      <a
                        href={entry.officialSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-burgundy underline hover:text-terracotta"
                      >
                        Official source
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </article>
                ))}
            </div>
          )}
        </section>
      ) : (
      /* Main Two-Column Body */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Checklist + Visa Guidance */}
        <div className="lg:col-span-8 space-y-8">
          {/* Interactive Preparation Checklist */}
          <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
              <div>
                <h3 className="font-editorial text-2xl font-medium text-burgundy">
                  Personalised Preparation Checklist
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  {completedTasks} of {totalTasks} complete. Checkmarks stay privately in your
                  browser and are never uploaded.
                </p>
              </div>
              {completedTasks > 0 && (
                <button
                  type="button"
                  onClick={resetChecklist}
                  className="inline-flex items-center gap-1 text-xs text-burgundy underline hover:text-terracotta cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Reset ticks
                </button>
              )}
            </div>

            <div className="space-y-5">
              {groupedChecklist.map(([groupName, items]) => (
                <div key={groupName} className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-terracotta">
                    {groupName}
                  </h4>
                  <ul className="space-y-2">
                    {items.map((item) => {
                      const checked = Boolean(checkedMap[item.id]);
                      return (
                        <li
                          key={item.id}
                          className="rounded-xl border border-line/80 bg-white/70 px-3.5 py-2.5 flex items-start justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => toggleItem(item.id)}
                            className="flex-1 text-left flex items-start gap-2.5 text-sm cursor-pointer group"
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
                                checked ? 'text-ink-muted line-through leading-relaxed' : 'text-ink leading-relaxed'
                              }
                            >
                              {item.label}
                            </span>
                          </button>
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Source: ${item.sourceName}`}
                            className="shrink-0 mt-0.5 text-burgundy/75 hover:text-terracotta"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="sr-only">Open official source ({item.sourceName})</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* Relevant Official Visa & Entry Guidance */}
          <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-line">
              <div>
                <h3 className="font-editorial text-2xl font-medium text-burgundy">
                  Relevant Official Guidance
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  General reference entries related to {guidance.purposeLabel}. Always confirm
                  eligibility and rules directly on official .gov.in portals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenGuideSection('visa_categories')}
                className="text-xs font-medium text-burgundy underline hover:text-terracotta cursor-pointer"
              >
                View all categories
              </button>
            </div>

            <div className="space-y-3">
              {guidance.relevantVisaEntries.map((entry) => (
                <article
                  key={`${entry.collection}-${entry.id}`}
                  className="rounded-xl bg-white/80 border border-line/80 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-editorial text-xl font-medium text-burgundy">
                      {entry.title}
                    </h4>
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      Reviewed {entry.lastReviewedDate ?? guidance.lastReviewedDate}
                    </span>
                  </div>
                  <p className="text-sm text-ink leading-relaxed">{entry.summary}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-ink-muted">
                      Source: <span className="text-ink font-medium">{entry.sourceName}</span>
                    </span>
                    <a
                      href={entry.officialSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-burgundy underline hover:text-terracotta"
                    >
                      Official portal
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}
            </div>

            <p className="px-3.5 py-2.5 rounded-lg bg-cream-warm border border-line text-[11px] text-ink-muted leading-relaxed">
              Disclaimer: India Visit does not evaluate visa eligibility, issue visas, make
              immigration recommendations, or guarantee approval outcomes.
            </p>
          </section>

          {relevantCmsArticles.length > 0 && (
            <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
              <div className="pb-3 border-b border-line">
                <h3 className="font-editorial text-2xl font-medium text-burgundy">
                  Published Guides for Your Trip
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Informational guides sourced from the official registry matching your travel
                  purpose or general entry topics. Nationality alone does not determine visa
                  eligibility — confirm directly on official portals.
                </p>
              </div>
              <div className="space-y-3">
                {relevantCmsArticles.map((article) => (
                  <article
                    key={article.id}
                    className="rounded-xl bg-white/80 border border-line/80 p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-editorial text-xl font-medium text-burgundy">
                        {article.title}
                      </h4>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {cmsCategoryLabel(article.category)} · Verified{' '}
                        {article.lastVerifiedDate ?? article.updatedAt.slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-sm text-ink leading-relaxed">{article.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      {onOpenCmsArticle ? (
                        <button
                          type="button"
                          onClick={() => onOpenCmsArticle(article.slug)}
                          className="font-medium text-burgundy underline hover:text-terracotta cursor-pointer"
                        >
                          Read full guide
                        </button>
                      ) : (
                        <span className="text-ink-muted">{article.officialSourceAuthority}</span>
                      )}
                      <a
                        href={article.officialSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-burgundy underline hover:text-terracotta"
                      >
                        Official portal
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Column: Profile Snapshot, Gov Links, Emergency Contacts */}
        <div className="lg:col-span-4 space-y-6">
          {/* Cities & Preferences Summary */}
          <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-4">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              Trip &amp; Preference Notes
            </h3>
            <dl className="space-y-3 text-xs">
              {arrangementsMeta && (
                <div>
                  <dt className="text-ink-muted">Arrangements status</dt>
                  <dd className="mt-0.5 font-medium text-ink">{arrangementsMeta.label}</dd>
                </div>
              )}
              <div>
                <dt className="text-ink-muted flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-terracotta" aria-hidden="true" />
                  Intended destinations
                </dt>
                <dd className="mt-1 text-ink">
                  {profile.intendedCities.length > 0
                    ? profile.intendedCities.join(' · ')
                    : 'Not specified yet'}
                </dd>
              </div>
              {entryPointMeta?.note && (
                <div className="px-3 py-2 rounded-lg bg-cream-warm border border-burgundy/20 text-burgundy">
                  {entryPointMeta.note}
                </div>
              )}
              {profile.accessibilityNeeds && (
                <div>
                  <dt className="text-ink-muted">Accessibility notes</dt>
                  <dd className="mt-0.5 text-ink">{profile.accessibilityNeeds}</dd>
                </div>
              )}
              {profile.dietaryNeeds && (
                <div>
                  <dt className="text-ink-muted">Dietary notes</dt>
                  <dd className="mt-0.5 text-ink">{profile.dietaryNeeds}</dd>
                </div>
              )}
              {profile.preparationNotes && (
                <div>
                  <dt className="text-ink-muted">Personal reminders</dt>
                  <dd className="mt-0.5 text-ink whitespace-pre-line">
                    {profile.preparationNotes}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Important Official Government Links */}
          <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              Official Government Links
            </h3>
            <ul className="space-y-2.5">
              {guidance.officialLinks.map((link) => (
                <li key={link.id}>
                  <a
                    href={link.officialSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-xl border border-line/80 bg-white/70 px-3.5 py-2.5 hover:border-burgundy/40 transition-colors"
                  >
                    <span className="flex items-center justify-between gap-2 text-xs font-semibold text-burgundy">
                      {link.title}
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </span>
                    <span className="block mt-0.5 text-[11px] text-ink-muted">
                      {link.sourceName || link.officialSourceUrl}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>

          {/* Emergency Contacts */}
          <section className="rounded-2xl bg-cream-light border border-burgundy/25 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-editorial text-xl font-medium text-burgundy">
                Emergency Contacts
              </h3>
              <button
                type="button"
                onClick={() => onOpenGuideSection('emergency')}
                className="text-[11px] font-medium text-burgundy underline cursor-pointer"
              >
                Full list
              </button>
            </div>
            <ul className="space-y-2.5">
              {guidance.emergencyEntries.map((em) => (
                <li
                  key={em.id}
                  className="rounded-xl bg-white/80 border border-line/80 p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink leading-snug">{em.title}</p>
                    <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                      {em.sourceName}
                    </p>
                  </div>
                  {em.contactNumber && (
                    <a
                      href={`tel:${em.contactNumber.split('/')[0].replace(/[^0-9+]/g, '')}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-burgundy text-cream text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 hover:bg-burgundy-deep"
                    >
                      <Phone className="w-3 h-3" aria-hidden="true" />
                      {em.contactNumber}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
