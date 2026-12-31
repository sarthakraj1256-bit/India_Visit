import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  History,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  archiveCmsSource,
  createCmsSource,
  getCmsSourceDetail,
  getCmsSourceHistory,
  listCmsSources,
  loadCmsSourcesOverview,
  recheckCmsSourceUrl,
  restoreCmsSource,
  updateCmsSource,
  updateCmsSourceSchedule,
  verifyCmsSource,
  type SourceDetailResponse,
} from '@/src/lib/infoCmsApi';
import {
  CMS_CATEGORIES_TAXONOMY,
  CMS_REVIEW_FREQUENCIES,
  CMS_SOURCE_APPLICABILITY_TAGS,
  CMS_SOURCE_AUTHORITIES,
  CMS_SOURCE_VERIFICATION_STATUSES,
  type CmsCategorySlug,
  type CmsReviewFrequency,
  type CmsSourceDashboardCounts,
  type CmsSourceReviewState,
  type CmsSourceVerificationStatus,
  type InformationAuditLogRecord,
  type OfficialSourceListItem,
  type UrlHealthCheckResult,
} from '@/shared/types/infoCms';
import type { CmsCapabilities, UserRole } from '@/shared/rbac/roles';
import { inspectSourceUrl } from '@/shared/utils/richText';

interface InfoCmsSourcesPageProps {
  role: UserRole;
  capabilities: CmsCapabilities;
  currentUid: string;
  initialSourceId?: string | null;
  onNavigateSource: (sourceId?: string | null) => void;
  onOpenArticle: (articleId: string) => void;
}

const EMPTY_COUNTS: CmsSourceDashboardCounts = {
  totalSources: 0,
  verifiedSources: 0,
  pendingVerification: 0,
  dueForReview: 0,
  overdueReviews: 0,
  brokenOrInaccessible: 0,
  requiringManualInvestigation: 0,
  archivedSources: 0,
};

const STATUS_BADGE_STYLES: Record<CmsSourceVerificationStatus, string> = {
  unverified: 'bg-cream-warm text-ink-muted border-line',
  pending_verification: 'bg-amber-50 text-amber-800 border-amber-200',
  verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  needs_review: 'bg-amber-50 text-amber-900 border-amber-300',
  inaccessible: 'bg-red-50 text-red-800 border-red-200',
  broken: 'bg-red-50 text-red-800 border-red-200',
  archived: 'bg-stone-100 text-stone-600 border-stone-300',
};

const REVIEW_BADGE_STYLES: Record<CmsSourceReviewState, string> = {
  up_to_date: 'text-emerald-800',
  due_soon: 'text-amber-800',
  overdue: 'text-red-800',
  needs_manual_verification: 'text-terracotta-dark',
  archived: 'text-stone-500',
};

function labelize(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface SourceFormState {
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  additionalUrlsText: string;
  category: CmsCategorySlug;
  description: string;
  applicability: string;
  applicabilityTags: string[];
  reviewFrequency: CmsReviewFrequency;
  nextVerificationDate: string;
  assignedAdminUid: string;
  investigationNotes: string;
  reason: string;
}

const DEFAULT_FORM: SourceFormState = {
  authorityName: '',
  resourceTitle: '',
  officialUrl: '',
  additionalUrlsText: '',
  category: 'visa_overview',
  description: '',
  applicability: '',
  applicabilityTags: [],
  reviewFrequency: 'quarterly',
  nextVerificationDate: '',
  assignedAdminUid: '',
  investigationNotes: '',
  reason: '',
};

export function InfoCmsSourcesPage({
  capabilities,
  currentUid,
  initialSourceId = null,
  onNavigateSource,
  onOpenArticle,
}: InfoCmsSourcesPageProps) {
  const canManage = capabilities.canManageSources;

  const [counts, setCounts] = useState<CmsSourceDashboardCounts>(EMPTY_COUNTS);
  const [rulesStatus, setRulesStatus] = useState<'ready' | 'pending_deployment'>('ready');
  const [dataSource, setDataSource] = useState<'backend_api' | 'firestore_client'>('backend_api');

  const [items, setItems] = useState<OfficialSourceListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [authorityFilter, setAuthorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reviewStateFilter, setReviewStateFilter] = useState('');
  const [sortBy, setSortBy] = useState<
    'updatedAt' | 'authorityName' | 'resourceTitle' | 'nextVerificationDate' | 'lastVerifiedDate'
  >('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Notices
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recheckBusyId, setRecheckBusyId] = useState<string | null>(null);
  const [lastCheckResult, setLastCheckResult] = useState<{
    sourceId: string;
    result: UrlHealthCheckResult;
  } | null>(null);

  // Modals / Drawers
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<OfficialSourceListItem | null>(null);
  const [form, setForm] = useState<SourceFormState>(DEFAULT_FORM);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [verifyTarget, setVerifyTarget] = useState<OfficialSourceListItem | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<
    'unverified' | 'pending_verification' | 'verified' | 'needs_review' | 'inaccessible'
  >('needs_review');
  const [verifyDate, setVerifyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [verifyNextDate, setVerifyNextDate] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [scheduleTarget, setScheduleTarget] = useState<OfficialSourceListItem | null>(null);
  const [scheduleFreq, setScheduleFreq] = useState<CmsReviewFrequency>('quarterly');
  const [scheduleNextDate, setScheduleNextDate] = useState('');
  const [scheduleAdminUid, setScheduleAdminUid] = useState('');
  const [scheduleReason, setScheduleReason] = useState('');
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const [archiveTarget, setArchiveTarget] = useState<{
    source: OfficialSourceListItem;
    mode: 'archive' | 'restore';
  } | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<SourceDetailResponse | null>(null);
  const [detailHistory, setDetailHistory] = useState<InformationAuditLogRecord[]>([]);

  const urlInspection = useMemo(() => inspectSourceUrl(form.officialUrl), [form.officialUrl]);

  const loadAll = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [overviewRes, listRes] = await Promise.all([
          loadCmsSourcesOverview(),
          listCmsSources({
            q: searchTerm || undefined,
            authorityName: authorityFilter || undefined,
            category: (categoryFilter || undefined) as CmsCategorySlug | undefined,
            verificationStatus: (statusFilter || undefined) as
              | CmsSourceVerificationStatus
              | undefined,
            reviewState: (reviewStateFilter || undefined) as CmsSourceReviewState | undefined,
            sortBy,
            sortOrder,
            limit: 20,
            cursor,
          }),
        ]);
        setCounts(overviewRes.counts);
        setRulesStatus(
          overviewRes.rulesStatus === 'pending_deployment' ||
            listRes.rulesStatus === 'pending_deployment'
            ? 'pending_deployment'
            : 'ready'
        );
        setDataSource(listRes.dataSource);
        setItems((prev) => (cursor ? [...prev, ...listRes.items] : listRes.items));
        setNextCursor(listRes.nextCursor);
        setHasMore(listRes.hasMore);
      } catch {
        setErrorMsg('Unable to load official sources right now.');
      } finally {
        setLoading(false);
      }
    },
    [searchTerm, authorityFilter, categoryFilter, statusFilter, reviewStateFilter, sortBy, sortOrder]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openDetail = useCallback(
    async (sourceId: string) => {
      setDetailOpen(true);
      setDetailLoading(true);
      setDetailData(null);
      setDetailHistory([]);
      onNavigateSource(sourceId);
      try {
        const [detailRes, historyRes] = await Promise.all([
          getCmsSourceDetail(sourceId),
          capabilities.canViewAuditLogs ? getCmsSourceHistory(sourceId) : Promise.resolve([]),
        ]);
        if (detailRes.ok) {
          setDetailData(detailRes.data);
        } else {
          setErrorMsg(detailRes.message);
          setDetailOpen(false);
        }
        setDetailHistory(historyRes);
      } finally {
        setDetailLoading(false);
      }
    },
    [capabilities.canViewAuditLogs, onNavigateSource]
  );

  const openCreateModal = useCallback(() => {
    setEditingSource(null);
    setForm({ ...DEFAULT_FORM, assignedAdminUid: currentUid });
    setFormError(null);
    setEditorOpen(true);
  }, [currentUid]);

  const openEditModal = useCallback((source: OfficialSourceListItem) => {
    setEditingSource(source);
    setForm({
      authorityName: source.authorityName,
      resourceTitle: source.resourceTitle,
      officialUrl: source.officialUrl,
      additionalUrlsText: (source.additionalReferenceUrls ?? []).join('\n'),
      category: source.category,
      description: source.description,
      applicability: source.applicability ?? '',
      applicabilityTags: source.applicabilityTags ?? [],
      reviewFrequency: source.reviewFrequency ?? 'quarterly',
      nextVerificationDate: source.nextVerificationDate ?? '',
      assignedAdminUid: source.assignedAdminUid ?? '',
      investigationNotes: source.investigationNotes ?? '',
      reason: '',
    });
    setFormError(null);
    setEditorOpen(true);
  }, []);

  useEffect(() => {
    if (!initialSourceId) return;
    if (initialSourceId === 'new') {
      if (canManage) openCreateModal();
      return;
    }
    void openDetail(initialSourceId);
  }, [initialSourceId, canManage, openCreateModal, openDetail]);

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!urlInspection.valid || !urlInspection.normalizedUrl) {
      setFormError(urlInspection.error ?? 'Enter a valid HTTPS official URL.');
      return;
    }

    const extraUrls = form.additionalUrlsText
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean);
    for (const extra of extraUrls) {
      if (!inspectSourceUrl(extra).valid) {
        setFormError(`Additional reference URL must be valid HTTPS: ${extra}`);
        return;
      }
    }

    setFormBusy(true);
    try {
      const payload = {
        authorityName: form.authorityName.trim(),
        resourceTitle: form.resourceTitle.trim(),
        officialUrl: urlInspection.normalizedUrl,
        additionalReferenceUrls: extraUrls,
        category: form.category,
        description: form.description.trim(),
        applicability: form.applicability.trim() || undefined,
        applicabilityTags: form.applicabilityTags,
        reviewFrequency: form.reviewFrequency,
        nextVerificationDate: form.nextVerificationDate || undefined,
        assignedAdminUid: form.assignedAdminUid.trim() || null,
        investigationNotes: form.investigationNotes.trim() || undefined,
      };

      const res = editingSource
        ? await updateCmsSource(editingSource.id, {
            ...payload,
            expectedLockVersion: editingSource.lockVersion ?? 1,
            reason: form.reason.trim() || undefined,
          })
        : await createCmsSource(payload);

      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setEditorOpen(false);
      onNavigateSource(null);
      setNotice(
        editingSource
          ? res.data.verificationStatus === 'needs_review' &&
            editingSource.officialUrl !== res.data.officialUrl
            ? 'Source URL updated. Verification status was automatically reset to Needs Review.'
            : 'Official source details updated.'
          : 'Official source registered as Unverified. Human verification is required before linking as verified.'
      );
      await loadAll();
    } finally {
      setFormBusy(false);
    }
  };

  const handleRecheckUrl = async (source: OfficialSourceListItem) => {
    setRecheckBusyId(source.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await recheckCmsSourceUrl(source.id);
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setLastCheckResult({ sourceId: source.id, result: res.data.checkResult });
      setNotice(res.data.checkResult.reason);
      await loadAll();
    } finally {
      setRecheckBusyId(null);
    }
  };

  const openVerifyModal = (source: OfficialSourceListItem) => {
    setVerifyTarget(source);
    setVerifyStatus(
      source.verificationStatus === 'archived' || source.verificationStatus === 'broken'
        ? 'needs_review'
        : source.verificationStatus
    );
    setVerifyDate(new Date().toISOString().slice(0, 10));
    setVerifyNextDate(source.nextVerificationDate ?? '');
    setVerifyNotes(source.investigationNotes ?? '');
    setVerifyError(null);
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    if (verifyNotes.trim().length < 3) {
      setVerifyError('Record brief verification notes (at least 3 characters).');
      return;
    }
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const res = await verifyCmsSource(verifyTarget.id, {
        verificationStatus: verifyStatus,
        verificationDate: verifyDate,
        nextVerificationDate: verifyNextDate || undefined,
        investigationNotes: verifyNotes.trim(),
      });
      if (!res.ok) {
        setVerifyError(res.message);
        return;
      }
      setVerifyTarget(null);
      setNotice(`Verification decision recorded: ${labelize(res.data.verificationStatus)}.`);
      await loadAll();
    } finally {
      setVerifyBusy(false);
    }
  };

  const openScheduleModal = (source: OfficialSourceListItem) => {
    setScheduleTarget(source);
    setScheduleFreq(source.reviewFrequency ?? 'quarterly');
    setScheduleNextDate(source.nextVerificationDate ?? '');
    setScheduleAdminUid(source.assignedAdminUid ?? '');
    setScheduleReason('');
    setScheduleError(null);
  };

  const handleSubmitSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget) return;
    setScheduleBusy(true);
    setScheduleError(null);
    try {
      const res = await updateCmsSourceSchedule(scheduleTarget.id, {
        reviewFrequency: scheduleFreq,
        nextVerificationDate: scheduleNextDate || undefined,
        assignedAdminUid: scheduleAdminUid.trim() || null,
        reason: scheduleReason.trim() || undefined,
      });
      if (!res.ok) {
        setScheduleError(res.message);
        return;
      }
      setScheduleTarget(null);
      setNotice(
        'Review schedule updated. Verification status remains unchanged until a human reviewer verifies the source.'
      );
      await loadAll();
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleConfirmArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!archiveTarget) return;
    if (archiveReason.trim().length < 3) {
      setArchiveError('Provide an audit reason (at least 3 characters).');
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      const res =
        archiveTarget.mode === 'archive'
          ? await archiveCmsSource(archiveTarget.source.id, archiveReason.trim())
          : await restoreCmsSource(archiveTarget.source.id, archiveReason.trim());
      if (!res.ok) {
        setArchiveError(res.message);
        return;
      }
      setArchiveTarget(null);
      setArchiveReason('');
      setNotice(
        archiveTarget.mode === 'archive'
          ? 'Official source archived. Historical references are preserved.'
          : 'Official source restored with status Needs Review.'
      );
      await loadAll();
    } finally {
      setArchiveBusy(false);
    }
  };

  const toggleTag = (tag: string) => {
    setForm((prev) => ({
      ...prev,
      applicabilityTags: prev.applicabilityTags.includes(tag)
        ? prev.applicabilityTags.filter((t) => t !== tag)
        : [...prev.applicabilityTags, tag].slice(0, 15),
    }));
  };

  const metricCards = [
    { label: 'Total Sources', value: counts.totalSources, icon: Link2, tone: 'text-burgundy' },
    { label: 'Verified Sources', value: counts.verifiedSources, icon: ShieldCheck, tone: 'text-emerald-800' },
    { label: 'Pending Verification', value: counts.pendingVerification, icon: Clock, tone: 'text-amber-800' },
    { label: 'Due for Review', value: counts.dueForReview, icon: Calendar, tone: 'text-terracotta-dark' },
    { label: 'Overdue', value: counts.overdueReviews, icon: AlertTriangle, tone: 'text-red-800' },
    { label: 'Broken / Inaccessible', value: counts.brokenOrInaccessible, icon: ShieldAlert, tone: 'text-red-900' },
    {
      label: 'Manual Investigation',
      value: counts.requiringManualInvestigation,
      icon: RefreshCw,
      tone: 'text-amber-900',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-terracotta-dark">
            Official Source Registry
          </p>
          <h2 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Government Sources & Verification
          </h2>
          <p className="mt-1.5 text-sm text-ink-muted max-w-2xl">
            Register, schedule, and manually verify authoritative sources referenced across
            traveller guidance. Automated link checks test reachability only and never verify
            accuracy or official policy currency.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[40px] px-3.5 rounded-lg border border-line bg-cream-light text-sm text-ink hover:border-burgundy/40 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy/90 inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Official Source
            </button>
          )}
        </div>
      </div>

      {/* Transparency banner for preview / un-deployed rules */}
      {(rulesStatus === 'pending_deployment' || dataSource === 'firestore_client') && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
          <p className="leading-relaxed">
            {rulesStatus === 'pending_deployment'
              ? 'Official Source Registry rules are staged locally and pending deployment. Displaying honest zero counts — no sources have been fabricated.'
              : 'Connected in read-only client preview mode. Creating, verifying, archiving, and server-side URL rechecks require the trusted backend API.'}
          </p>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
            className="text-emerald-800 hover:text-emerald-950"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg(null)}
            className="text-red-700 hover:text-red-900"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 gap-3">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl bg-cream-light border border-line p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink-muted leading-tight">
                  {card.label}
                </span>
                <Icon className={`w-4 h-4 shrink-0 ${card.tone}`} aria-hidden="true" />
              </div>
              <p className="mt-2 font-editorial text-2xl font-medium text-burgundy">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-cream-light border border-line p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search title, authority, or domain..."
              aria-label="Search official sources"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-line bg-cream text-sm text-ink"
            />
          </div>

          <select
            value={authorityFilter}
            onChange={(e) => setAuthorityFilter(e.target.value)}
            aria-label="Filter by government authority"
            className="md:col-span-3 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-sm text-ink"
          >
            <option value="">All Authorities</option>
            {CMS_SOURCE_AUTHORITIES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="md:col-span-2 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-sm text-ink"
          >
            <option value="">All Categories</option>
            {CMS_CATEGORIES_TAXONOMY.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by verification status"
            className="md:col-span-3 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-sm text-ink"
          >
            <option value="">All Verification Statuses</option>
            {CMS_SOURCE_VERIFICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {labelize(s)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={reviewStateFilter}
              onChange={(e) => setReviewStateFilter(e.target.value)}
              aria-label="Filter by review state"
              className="min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            >
              <option value="">All Review States</option>
              <option value="up_to_date">Up to Date</option>
              <option value="due_soon">Due Soon (14 days)</option>
              <option value="overdue">Overdue</option>
              <option value="needs_manual_verification">Needs Manual Verification</option>
              <option value="archived">Archived</option>
            </select>

            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [f, o] = e.target.value.split(':');
                setSortBy(f as typeof sortBy);
                setSortOrder(o as 'asc' | 'desc');
              }}
              aria-label="Sort official sources"
              className="min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            >
              <option value="updatedAt:desc">Recently Updated</option>
              <option value="nextVerificationDate:asc">Next Review Date (Soonest)</option>
              <option value="lastVerifiedDate:desc">Last Verified (Newest)</option>
              <option value="authorityName:asc">Authority (A–Z)</option>
              <option value="resourceTitle:asc">Resource Title (A–Z)</option>
            </select>
          </div>

          <p className="text-xs text-ink-muted">
            {items.length} source{items.length === 1 ? '' : 's'} shown
          </p>
        </div>
      </div>

      {/* Registry List */}
      {loading && items.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-12 text-center text-sm text-ink-muted">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-burgundy" aria-hidden="true" />
          Loading official sources...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-12 text-center space-y-3">
          <Link2 className="w-7 h-7 mx-auto text-terracotta-dark" aria-hidden="true" />
          <h3 className="font-editorial text-2xl text-burgundy">No official sources registered yet</h3>
          <p className="text-sm text-ink-muted max-w-md mx-auto">
            Add official Government of India authorities manually. New records start as Unverified
            until a reviewer confirms the URL and policy guidance directly.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 rounded-lg bg-burgundy text-cream text-sm font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Register First Source
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-cream-light border border-line overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-line bg-cream-warm/60 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">Resource & Authority</th>
                    <th className="py-3 px-4">Domain / Category</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Verification & Schedule</th>
                    <th className="py-3 px-4 text-center">Linked</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-sm">
                  {items.map((source) => (
                    <tr key={source.id} className="hover:bg-cream/60 transition-colors">
                      <td className="py-3.5 px-4 max-w-xs">
                        <button
                          type="button"
                          onClick={() => void openDetail(source.id)}
                          className="text-left font-medium text-burgundy hover:underline line-clamp-1"
                        >
                          {source.resourceTitle}
                        </button>
                        <p className="text-xs text-ink-muted mt-0.5">{source.authorityName}</p>
                        {lastCheckResult?.sourceId === source.id && (
                          <p className="text-[11px] text-amber-900 mt-1">
                            Last check: {lastCheckResult.result.httpStatus ? `HTTP ${lastCheckResult.result.httpStatus}` : 'No response'} — manual review required
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <a
                          href={source.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-mono text-ink hover:text-burgundy inline-flex items-center gap-1"
                        >
                          {source.sourceDomain}
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                        <p className="text-[11px] text-ink-muted mt-0.5">
                          {CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === source.category)?.name ??
                            labelize(source.category)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            STATUS_BADGE_STYLES[source.verificationStatus]
                          }`}
                        >
                          {labelize(source.verificationStatus)}
                        </span>
                        <p className={`text-[11px] mt-1 font-medium ${REVIEW_BADGE_STYLES[source.reviewState]}`}>
                          {labelize(source.reviewState)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-ink-muted">
                        <p>Verified: {source.lastVerifiedDate ?? '—'}</p>
                        <p className="mt-0.5">Next review: {source.nextVerificationDate ?? '—'}</p>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => void openDetail(source.id)}
                          className="text-xs font-semibold text-burgundy hover:underline inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          {source.linkedArticleCount}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetail(source.id)}
                            title="View details & linked articles"
                            className="p-2 rounded-lg border border-line bg-cream hover:border-burgundy/40 text-ink"
                          >
                            <History className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(source)}
                                title="Edit source"
                                className="p-2 rounded-lg border border-line bg-cream hover:border-burgundy/40 text-ink"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              {source.verificationStatus !== 'archived' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openVerifyModal(source)}
                                    title="Manual verification"
                                    className="p-2 rounded-lg border border-line bg-cream hover:border-emerald-400 text-emerald-800"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openScheduleModal(source)}
                                    title="Update review schedule"
                                    className="p-2 rounded-lg border border-line bg-cream hover:border-burgundy/40 text-ink"
                                  >
                                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={recheckBusyId === source.id}
                                    onClick={() => void handleRecheckUrl(source)}
                                    title="Recheck URL reachability"
                                    className="p-2 rounded-lg border border-line bg-cream hover:border-burgundy/40 text-ink disabled:opacity-50"
                                  >
                                    <RefreshCw
                                      className={`w-3.5 h-3.5 ${
                                        recheckBusyId === source.id ? 'animate-spin' : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setArchiveTarget({ source, mode: 'archive' });
                                      setArchiveReason('');
                                      setArchiveError(null);
                                    }}
                                    title="Archive source"
                                    className="p-2 rounded-lg border border-line bg-cream hover:border-red-300 text-ink-muted hover:text-red-800"
                                  >
                                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                              {source.verificationStatus === 'archived' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setArchiveTarget({ source, mode: 'restore' });
                                    setArchiveReason('');
                                    setArchiveError(null);
                                  }}
                                  title="Restore source (as Needs Review)"
                                  className="p-2 rounded-lg border border-line bg-cream hover:border-burgundy/40 text-burgundy"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet Cards */}
          <div className="lg:hidden space-y-3">
            {items.map((source) => (
              <div
                key={source.id}
                className="rounded-2xl bg-cream-light border border-line p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => void openDetail(source.id)}
                      className="text-left font-editorial text-xl font-medium text-burgundy hover:underline"
                    >
                      {source.resourceTitle}
                    </button>
                    <p className="text-xs text-ink-muted">{source.authorityName}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      STATUS_BADGE_STYLES[source.verificationStatus]
                    }`}
                  >
                    {labelize(source.verificationStatus)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <a
                    href={source.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-ink hover:text-burgundy inline-flex items-center gap-1"
                  >
                    {source.sourceDomain}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <span className={REVIEW_BADGE_STYLES[source.reviewState]}>
                    {labelize(source.reviewState)}
                  </span>
                  <span>Linked: {source.linkedArticleCount}</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-ink-muted bg-cream rounded-lg p-2.5 border border-line">
                  <div>Last verified: {source.lastVerifiedDate ?? '—'}</div>
                  <div>Next review: {source.nextVerificationDate ?? '—'}</div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openDetail(source.id)}
                    className="min-h-[36px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
                  >
                    Details & History
                  </button>
                  {canManage && source.verificationStatus !== 'archived' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(source)}
                        className="min-h-[36px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openVerifyModal(source)}
                        className="min-h-[36px] px-3 rounded-lg bg-burgundy text-cream text-xs"
                      >
                        Verify
                      </button>
                      <button
                        type="button"
                        disabled={recheckBusyId === source.id}
                        onClick={() => void handleRecheckUrl(source)}
                        className="min-h-[36px] px-3 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-50"
                      >
                        Recheck URL
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {hasMore && nextCursor && (
            <div className="text-center pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadAll(nextCursor)}
                className="min-h-[40px] px-5 rounded-lg border border-line bg-cream-light text-sm text-burgundy hover:border-burgundy/50 disabled:opacity-50"
              >
                {loading ? 'Loading...' : 'Load More Sources'}
              </button>
            </div>
          )}
        </>
      )}

      {/* Add / Edit Official Source Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingSource ? 'Edit Official Source' : 'Add Official Source'}
        >
          <div className="bg-cream rounded-2xl border border-line max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <h3 className="font-editorial text-2xl text-burgundy">
                  {editingSource ? 'Edit Official Source' : 'Register Official Source'}
                </h3>
                <p className="text-xs text-ink-muted mt-1">
                  New sources always start as Unverified. Changing the official URL resets any
                  prior verification to Needs Review.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close form"
                onClick={() => {
                  setEditorOpen(false);
                  onNavigateSource(null);
                }}
                className="p-1.5 rounded-lg hover:bg-cream-warm text-ink-muted"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {formError}
              </div>
            )}

            <form onSubmit={(e) => void handleSaveSource(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs text-ink-muted">
                  Government Authority *
                  <select
                    required
                    value={form.authorityName}
                    onChange={(e) => setForm((f) => ({ ...f, authorityName: e.target.value }))}
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  >
                    <option value="">Select authority category...</option>
                    {CMS_SOURCE_AUTHORITIES.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-ink-muted">
                  Category *
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as CmsCategorySlug }))
                    }
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  >
                    {CMS_CATEGORIES_TAXONOMY.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs text-ink-muted">
                Resource Title *
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={form.resourceTitle}
                  onChange={(e) => setForm((f) => ({ ...f, resourceTitle: e.target.value }))}
                  placeholder="Official resource or portal section title"
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                />
              </label>

              <label className="block text-xs text-ink-muted">
                Official URL (HTTPS only) *
                <input
                  type="url"
                  required
                  value={form.officialUrl}
                  onChange={(e) => setForm((f) => ({ ...f, officialUrl: e.target.value }))}
                  placeholder="https://example.gov.in/..."
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm font-mono text-ink"
                />
              </label>

              {form.officialUrl.trim() && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] ${
                    urlInspection.valid
                      ? 'bg-cream-warm border-line text-ink-muted'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {urlInspection.valid ? (
                    <span>
                      Domain: <strong className="text-ink">{urlInspection.domain}</strong> — Domain
                      extensions do not automatically verify a source. Human verification is still
                      mandatory.
                    </span>
                  ) : (
                    <span>{urlInspection.error}</span>
                  )}
                </div>
              )}

              <label className="block text-xs text-ink-muted">
                Description *
                <textarea
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Summarize what guidance this official resource covers."
                  className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                />
              </label>

              <label className="block text-xs text-ink-muted">
                Additional Reference URLs (optional, one HTTPS URL per line)
                <textarea
                  rows={2}
                  value={form.additionalUrlsText}
                  onChange={(e) => setForm((f) => ({ ...f, additionalUrlsText: e.target.value }))}
                  className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-xs font-mono text-ink"
                />
              </label>

              <div>
                <p className="text-xs text-ink-muted mb-1.5">Applicability Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {CMS_SOURCE_APPLICABILITY_TAGS.map((tag) => {
                    const active = form.applicabilityTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-burgundy text-cream border-burgundy'
                            : 'bg-cream-light text-ink-muted border-line hover:border-burgundy/40'
                        }`}
                      >
                        {labelize(tag)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs text-ink-muted">
                  Review Frequency
                  <select
                    value={form.reviewFrequency}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        reviewFrequency: e.target.value as CmsReviewFrequency,
                      }))
                    }
                    className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  >
                    {CMS_REVIEW_FREQUENCIES.map((freq) => (
                      <option key={freq} value={freq}>
                        {labelize(freq)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-ink-muted">
                  Next Review Date
                  <input
                    type="date"
                    value={form.nextVerificationDate}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, nextVerificationDate: e.target.value }))
                    }
                    className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  />
                </label>

                <label className="block text-xs text-ink-muted">
                  Assigned Admin UID
                  <input
                    type="text"
                    value={form.assignedAdminUid}
                    onChange={(e) => setForm((f) => ({ ...f, assignedAdminUid: e.target.value }))}
                    className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-line bg-cream-light text-xs font-mono text-ink"
                  />
                </label>
              </div>

              <label className="block text-xs text-ink-muted">
                Private Verification Notes (Admins & Reviewers only — never shown publicly)
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={form.investigationNotes}
                  onChange={(e) => setForm((f) => ({ ...f, investigationNotes: e.target.value }))}
                  className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-xs text-ink"
                />
              </label>

              {editingSource && (
                <label className="block text-xs text-ink-muted">
                  Change Reason (recorded in audit history)
                  <input
                    type="text"
                    maxLength={400}
                    value={form.reason}
                    onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                    placeholder="Why is this source being updated?"
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  />
                </label>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => {
                    setEditorOpen(false);
                    onNavigateSource(null);
                  }}
                  className="min-h-[40px] px-4 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formBusy}
                  className="min-h-[40px] px-5 rounded-lg bg-burgundy text-cream text-sm font-medium disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {formBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {editingSource ? 'Save Changes' : 'Register Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Verification Modal */}
      {verifyTarget && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Verify Official Source"
        >
          <div className="bg-cream rounded-2xl border border-line max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-editorial text-2xl text-burgundy">Manual Verification</h3>
                <p className="text-xs text-ink-muted mt-0.5">{verifyTarget.resourceTitle}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setVerifyTarget(null)}
                className="p-1.5 rounded-lg hover:bg-cream-warm text-ink-muted"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-lg border border-line bg-cream-warm px-3 py-2 text-[11px] text-ink-muted">
              Open the official portal directly before marking Verified. HTTP 200 responses never
              guarantee policy accuracy.
              <a
                href={verifyTarget.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block mt-1 font-mono text-burgundy hover:underline inline-flex items-center gap-1"
              >
                {verifyTarget.officialUrl}
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>

            {verifyError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {verifyError}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmitVerification(e)} className="space-y-3.5">
              <label className="block text-xs text-ink-muted">
                Verification Decision
                <select
                  value={verifyStatus}
                  onChange={(e) => setVerifyStatus(e.target.value as typeof verifyStatus)}
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  <option value="verified">Verified</option>
                  <option value="pending_verification">Pending Verification</option>
                  <option value="needs_review">Needs Review</option>
                  <option value="inaccessible">Inaccessible</option>
                  <option value="unverified">Unverified</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs text-ink-muted">
                  Verification Date
                  <input
                    type="date"
                    value={verifyDate}
                    onChange={(e) => setVerifyDate(e.target.value)}
                    className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  />
                </label>
                <label className="block text-xs text-ink-muted">
                  Next Review Date
                  <input
                    type="date"
                    value={verifyNextDate}
                    onChange={(e) => setVerifyNextDate(e.target.value)}
                    className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                  />
                </label>
              </div>

              <label className="block text-xs text-ink-muted">
                Verification Notes * (private internal record)
                <textarea
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={3}
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  placeholder="Describe what you confirmed directly on the official portal."
                  className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-xs text-ink"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifyBusy}
                  className="min-h-[40px] px-5 rounded-lg bg-burgundy text-cream text-sm font-medium disabled:opacity-50"
                >
                  {verifyBusy ? 'Saving...' : 'Record Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Schedule Modal */}
      {scheduleTarget && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Review Schedule"
        >
          <div className="bg-cream rounded-2xl border border-line max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-editorial text-2xl text-burgundy">Review Schedule</h3>
                <p className="text-xs text-ink-muted mt-0.5">{scheduleTarget.resourceTitle}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setScheduleTarget(null)}
                className="p-1.5 rounded-lg hover:bg-cream-warm text-ink-muted"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[11px] text-ink-muted">
              Updating the review schedule does not change this source&apos;s verification status.
            </p>
            {scheduleError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {scheduleError}
              </div>
            )}
            <form onSubmit={(e) => void handleSubmitSchedule(e)} className="space-y-3">
              <label className="block text-xs text-ink-muted">
                Review Frequency
                <select
                  value={scheduleFreq}
                  onChange={(e) => setScheduleFreq(e.target.value as CmsReviewFrequency)}
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  {CMS_REVIEW_FREQUENCIES.map((freq) => (
                    <option key={freq} value={freq}>
                      {labelize(freq)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-ink-muted">
                Next Review Date
                <input
                  type="date"
                  value={scheduleNextDate}
                  onChange={(e) => setScheduleNextDate(e.target.value)}
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                />
              </label>
              <label className="block text-xs text-ink-muted">
                Assigned Admin UID
                <input
                  type="text"
                  value={scheduleAdminUid}
                  onChange={(e) => setScheduleAdminUid(e.target.value)}
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-xs font-mono text-ink"
                />
              </label>
              <label className="block text-xs text-ink-muted">
                Reason (optional)
                <input
                  type="text"
                  maxLength={400}
                  value={scheduleReason}
                  onChange={(e) => setScheduleReason(e.target.value)}
                  className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream-light text-sm text-ink"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setScheduleTarget(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={scheduleBusy}
                  className="min-h-[40px] px-5 rounded-lg bg-burgundy text-cream text-sm font-medium disabled:opacity-50"
                >
                  {scheduleBusy ? 'Saving...' : 'Update Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive / Restore Modal */}
      {archiveTarget && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={archiveTarget.mode === 'archive' ? 'Archive Source' : 'Restore Source'}
        >
          <div className="bg-cream rounded-2xl border border-line max-w-md w-full p-6 space-y-4">
            <h3 className="font-editorial text-2xl text-burgundy">
              {archiveTarget.mode === 'archive' ? 'Archive Official Source' : 'Restore Official Source'}
            </h3>
            <p className="text-xs text-ink-muted">
              {archiveTarget.mode === 'archive'
                ? 'Archiving hides this source from active verification queues while preserving linked article references and audit history.'
                : 'Restoring returns this source with status Needs Review — it must be manually re-verified before becoming Verified.'}
            </p>
            {archiveError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {archiveError}
              </div>
            )}
            <form onSubmit={(e) => void handleConfirmArchive(e)} className="space-y-3">
              <label className="block text-xs text-ink-muted">
                Audit Reason *
                <textarea
                  required
                  minLength={3}
                  maxLength={400}
                  rows={3}
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-sm text-ink"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setArchiveTarget(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-line bg-cream-light text-sm text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={archiveBusy}
                  className="min-h-[40px] px-5 rounded-lg bg-burgundy text-cream text-sm font-medium disabled:opacity-50"
                >
                  {archiveBusy
                    ? 'Saving...'
                    : archiveTarget.mode === 'archive'
                      ? 'Confirm Archive'
                      : 'Restore as Needs Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail / Linked Articles / Change History Drawer */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Official Source Details"
        >
          <div className="bg-cream w-full max-w-xl h-full overflow-y-auto border-l border-line p-6 space-y-6">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-terracotta-dark font-semibold">
                  Source Record
                </p>
                <h3 className="font-editorial text-2xl text-burgundy mt-0.5">
                  {detailData?.source.resourceTitle ?? 'Loading...'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => {
                  setDetailOpen(false);
                  onNavigateSource(null);
                }}
                className="p-1.5 rounded-lg hover:bg-cream-warm text-ink-muted"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {detailLoading || !detailData ? (
              <div className="py-10 text-center text-sm text-ink-muted">
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-burgundy" aria-hidden="true" />
                Loading source details...
              </div>
            ) : (
              <>
                <div className="space-y-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        STATUS_BADGE_STYLES[detailData.source.verificationStatus]
                      }`}
                    >
                      {labelize(detailData.source.verificationStatus)}
                    </span>
                    <span
                      className={`text-xs font-medium ${REVIEW_BADGE_STYLES[detailData.source.reviewState]}`}
                    >
                      {labelize(detailData.source.reviewState)}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted">{detailData.source.authorityName}</p>
                  <p className="text-sm text-ink leading-relaxed">{detailData.source.description}</p>
                  <a
                    href={detailData.source.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-burgundy hover:underline break-all"
                  >
                    {detailData.source.officialUrl}
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                  <div className="grid grid-cols-2 gap-2 text-xs bg-cream-light border border-line rounded-xl p-3">
                    <div>Last verified: {detailData.source.lastVerifiedDate ?? '—'}</div>
                    <div>Next review: {detailData.source.nextVerificationDate ?? '—'}</div>
                    <div>Last checked: {formatDateTime(detailData.source.lastCheckedDate)}</div>
                    <div>Last HTTP: {detailData.source.lastHttpStatus ?? '—'}</div>
                  </div>
                  {detailData.source.investigationNotes && (
                    <div className="rounded-xl border border-line bg-cream-warm p-3 text-xs">
                      <p className="font-semibold text-burgundy mb-1">
                        Private Verification Notes
                      </p>
                      <p className="text-ink whitespace-pre-wrap">
                        {detailData.source.investigationNotes}
                      </p>
                    </div>
                  )}
                </div>

                {/* Linked Articles */}
                <section className="space-y-2.5 border-t border-line pt-4">
                  <h4 className="font-editorial text-xl text-burgundy">
                    Linked Articles ({detailData.linkedArticles.length})
                  </h4>
                  {detailData.linkedArticles.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      No articles are currently linked to this official source.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {detailData.linkedArticles.map((art) => (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => {
                            setDetailOpen(false);
                            onOpenArticle(art.id);
                          }}
                          className="w-full text-left rounded-xl border border-line bg-cream-light p-3 hover:border-burgundy/40 flex items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-medium text-burgundy">{art.title}</p>
                            <p className="text-[11px] text-ink-muted">
                              {labelize(art.category)} · {labelize(art.status)}
                            </p>
                          </div>
                          <FileText className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Change History */}
                {capabilities.canViewAuditLogs && (
                  <section className="space-y-2.5 border-t border-line pt-4">
                    <h4 className="font-editorial text-xl text-burgundy">Change History</h4>
                    {detailHistory.length === 0 ? (
                      <p className="text-xs text-ink-muted">No audit entries recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {detailHistory.map((log) => (
                          <div
                            key={log.id}
                            className="rounded-xl border border-line bg-cream-light p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-burgundy">{log.action}</span>
                              <span className="text-ink-muted">
                                {formatDateTime(log.createdAt)}
                              </span>
                            </div>
                            {log.summary && <p className="text-ink">{log.summary}</p>}
                            {log.reason && (
                              <p className="text-ink-muted italic">Reason: {log.reason}</p>
                            )}
                            <p className="font-mono text-[10px] text-ink-muted">
                              Actor: {log.actorUid} ({log.actorRole})
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
