import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileDiff,
  FileText,
  History,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  addCmsReviewComment,
  approveCmsArticle,
  archiveCmsArticle,
  assignCmsReviewer,
  getCmsReviewWorkspace,
  listCmsReviewQueue,
  listCmsReviewers,
  loadCmsReviewsOverview,
  publishCmsArticle,
  rejectCmsArticle,
  requestCmsChanges,
  returnCmsToEditor,
  startCmsReview,
  type CmsReviewWorkspacePayload,
  type CmsReviewerSummary,
} from '@/src/lib/infoCmsApi';
import { SafeRichTextRenderer } from '@/src/components/admin/SafeRichTextRenderer';
import { computeContentDiff, summarizeDiffCounts } from '@/shared/utils/contentDiff';
import type { CmsCapabilities, UserRole } from '@/shared/rbac/roles';
import {
  CMS_CATEGORIES_TAXONOMY,
  CMS_REVIEW_CHECKLIST_ITEMS,
  CMS_REVIEW_PRIORITIES,
  type CmsArticleStatus,
  type CmsCategorySlug,
  type CmsReviewChecklist,
  type CmsReviewDashboardCounts,
  type CmsReviewPriority,
  type InformationArticleRecord,
} from '@/shared/types/infoCms';

interface InfoCmsReviewsPageProps {
  role: UserRole;
  capabilities: CmsCapabilities;
  currentUid: string;
  initialArticleId?: string | null;
  onNavigateReview: (articleId?: string | null) => void;
  onOpenArticle: (articleId: string) => void;
  onOpenHistory?: (articleId: string) => void;
  onDataChanged: () => void;
}

const EMPTY_CHECKLIST: CmsReviewChecklist = {
  supportedByAuthoritativeSources: false,
  officialUrlsCorrectAndRelevant: false,
  datesAndRequirementsSupported: false,
  clearAndUnderstandable: false,
  disclaimersIncluded: false,
  avoidsUnsupportedPromises: false,
  freeFromMisleadingClaims: false,
  verificationDatesRecorded: false,
  safeForPublicPublication: false,
};

const EMPTY_COUNTS: CmsReviewDashboardCounts = {
  pendingSubmissions: 0,
  assignedToMe: 0,
  inProgressReviews: 0,
  awaitingPublication: 0,
  rejectedSubmissions: 0,
  recentlyCompleted: 0,
  overdueReviews: 0,
};

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  content_reviewer: 'Content Reviewer',
  content_editor: 'Content Editor',
  read_only_admin: 'Read-only Admin',
};

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function prettyLabel(raw?: string | null): string {
  if (!raw) return '—';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function categoryName(slug: CmsCategorySlug): string {
  return CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === slug)?.name ?? prettyLabel(slug);
}

function statusStyle(status: CmsArticleStatus): string {
  switch (status) {
    case 'published':
    case 'approved':
      return 'text-emerald-800 border-emerald-200 bg-emerald-50/70';
    case 'under_review':
      return 'text-burgundy border-burgundy/25 bg-cream-warm';
    case 'submitted':
      return 'text-terracotta border-terracotta/30 bg-orange-50/60';
    case 'rejected':
      return 'text-red-800 border-red-200 bg-red-50/70';
    case 'archived':
      return 'text-ink-muted border-line bg-cream';
    default:
      return 'text-ink-muted border-line bg-cream-light';
  }
}

export function InfoCmsReviewsPage({
  role,
  capabilities,
  currentUid,
  initialArticleId = null,
  onNavigateReview,
  onOpenArticle,
  onOpenHistory,
  onDataChanged,
}: InfoCmsReviewsPageProps) {
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(initialArticleId);

  // Dashboard list state
  const [counts, setCounts] = useState<CmsReviewDashboardCounts>(EMPTY_COUNTS);
  const [rulesStatus, setRulesStatus] = useState<'ready' | 'pending_deployment'>('ready');
  const [queueItems, setQueueItems] = useState<InformationArticleRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [reviewers, setReviewers] = useState<CmsReviewerSummary[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<CmsArticleStatus | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<CmsCategorySlug | ''>('');
  const [assignedToMeOnly, setAssignedToMeOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'updatedAt' | 'submittedAt' | 'nextReviewDate' | 'title'>(
    'updatedAt'
  );
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Workspace state
  const [workspace, setWorkspace] = useState<CmsReviewWorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<'preview' | 'diff'>('preview');
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState(false);

  // Checklist & action inputs
  const [checklist, setChecklist] = useState<CmsReviewChecklist>(EMPTY_CHECKLIST);
  const [verifiedDateInput, setVerifiedDateInput] = useState('');
  const [commentText, setCommentText] = useState('');
  const [commentIsInternal, setCommentIsInternal] = useState(true);
  const [actionMode, setActionMode] = useState<
    'none' | 'approve' | 'reject' | 'changes' | 'return' | 'publish' | 'archive'
  >('none');
  const [reasonText, setReasonText] = useState('');
  const [publicDecisionComment, setPublicDecisionComment] = useState('');
  const [internalDecisionNote, setInternalDecisionNote] = useState('');

  // Assignment inputs (Admins only)
  const [assignReviewerId, setAssignReviewerId] = useState('');
  const [assignPriority, setAssignPriority] = useState<CmsReviewPriority>('normal');
  const [assignReason, setAssignReason] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedArticleId(initialArticleId);
  }, [initialArticleId]);

  const reviewerName = useCallback(
    (uid?: string | null) => {
      if (!uid) return 'Unassigned';
      const found = reviewers.find((r) => r.uid === uid);
      return found ? found.displayName : uid.slice(0, 12);
    },
    [reviewers]
  );

  const loadQueue = useCallback(
    async (cursor?: string) => {
      setLoadingQueue(true);
      try {
        const [ovRes, qRes, revList] = await Promise.all([
          cursor ? Promise.resolve(null) : loadCmsReviewsOverview(),
          listCmsReviewQueue(
            {
              q: searchTerm.trim() || undefined,
              status: statusFilter || undefined,
              category: categoryFilter || undefined,
              assignedToMe: assignedToMeOnly || undefined,
              sortBy,
              sortOrder,
              limit: 20,
              cursor,
            },
            role
          ),
          cursor ? Promise.resolve(reviewers) : listCmsReviewers(),
        ]);

        if (ovRes) {
          setCounts(ovRes.counts);
          setRulesStatus(ovRes.rulesStatus);
        } else {
          setRulesStatus(qRes.rulesStatus);
        }
        if (Array.isArray(revList)) {
          setReviewers(revList);
        }
        setQueueItems((prev) => (cursor ? [...prev, ...qRes.items] : qRes.items));
        setNextCursor(qRes.nextCursor);
        setHasMore(qRes.hasMore);
      } finally {
        setLoadingQueue(false);
      }
    },
    [searchTerm, statusFilter, categoryFilter, assignedToMeOnly, sortBy, sortOrder, role, reviewers]
  );

  const loadWorkspace = useCallback(async (articleId: string) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    setNotice(null);
    setErrorMsg(null);
    setActionMode('none');
    setReasonText('');
    setPublicDecisionComment('');
    setInternalDecisionNote('');
    try {
      const [wsRes, revList] = await Promise.all([
        getCmsReviewWorkspace(articleId),
        listCmsReviewers(),
      ]);
      setReviewers(revList);
      if (!wsRes.ok) {
        setWorkspace(null);
        setWorkspaceError(wsRes.message);
        return;
      }
      setWorkspace(wsRes.data);
      setChecklist(wsRes.data.article.approvalChecklist ?? EMPTY_CHECKLIST);
      setVerifiedDateInput(
        wsRes.data.article.lastVerifiedDate ?? new Date().toISOString().slice(0, 10)
      );
      setAssignReviewerId(wsRes.data.article.reviewerId ?? '');
      setAssignPriority(wsRes.data.article.reviewPriority ?? 'normal');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (selectedArticleId) {
      void loadWorkspace(selectedArticleId);
    } else {
      void loadQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedArticleId]);

  // Refetch queue when filters change
  useEffect(() => {
    if (selectedArticleId) return;
    const timer = window.setTimeout(() => {
      void loadQueue();
    }, 200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, statusFilter, categoryFilter, assignedToMeOnly, sortBy, sortOrder]);

  const openWorkspace = (articleId: string) => {
    setSelectedArticleId(articleId);
    onNavigateReview(articleId);
  };

  const backToQueue = () => {
    setSelectedArticleId(null);
    setWorkspace(null);
    onNavigateReview(null);
    void loadQueue();
  };

  const allChecklistChecked = useMemo(
    () => CMS_REVIEW_CHECKLIST_ITEMS.every((item) => checklist[item.key] === true),
    [checklist]
  );
  const checkedCount = useMemo(
    () => CMS_REVIEW_CHECKLIST_ITEMS.filter((item) => checklist[item.key] === true).length,
    [checklist]
  );

  // Content diff: compare latest prior version snapshot against current article content
  const diffData = useMemo(() => {
    if (!workspace) return { lines: [], summary: { added: 0, removed: 0, unchanged: 0 }, fromLabel: '', toLabel: '' };
    const versions = workspace.versions;
    const currentHtml = workspace.article.content;
    const currentLabel = `Current (v${workspace.article.version})`;
    const prior =
      versions.find((v) => v.previousContent && v.previousContent !== currentHtml) ??
      versions.find((v) => v.updatedContent !== currentHtml) ??
      versions[versions.length - 1];
    const previousHtml = prior?.previousContent ?? prior?.updatedContent ?? '';
    const fromLabel = prior ? `Previous snapshot (v${prior.versionNumber})` : 'No prior version';
    const lines = computeContentDiff(previousHtml, currentHtml);
    return {
      lines,
      summary: summarizeDiffCounts(lines),
      fromLabel,
      toLabel: currentLabel,
    };
  }, [workspace]);

  const article = workspace?.article ?? null;
  const isOwnArticle = article ? article.authorId === currentUid : false;
  const canActAsReviewer = Boolean(
    article &&
      capabilities.canReview &&
      !isOwnArticle &&
      (article.status === 'submitted' || article.status === 'under_review')
  );
  const canApproveOrReject = Boolean(
    article &&
      capabilities.canApprove &&
      !isOwnArticle &&
      (article.status === 'submitted' || article.status === 'under_review')
  );
  const canAssignReviewer = Boolean(article && capabilities.canEditAny);
  const canPublish = Boolean(
    article &&
      capabilities.canPublish &&
      article.status === 'approved' &&
      article.approvalStatus === 'approved' &&
      !workspace?.integrity.modifiedAfterApproval
  );
  const canArchive = Boolean(
    article &&
      capabilities.canArchive &&
      (article.status === 'published' || article.status === 'approved')
  );

  const handleStartReview = async () => {
    if (!article) return;
    setBusyAction('start');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await startCmsReview(article.id, article.lockVersion ?? article.version ?? 1);
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setNotice('Review started. Article status moved to Under Review.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssign = async () => {
    if (!article || !assignReviewerId) return;
    setBusyAction('assign');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await assignCmsReviewer(article.id, {
        reviewerId: assignReviewerId,
        priority: assignPriority,
        reason: assignReason.trim() || undefined,
        expectedLockVersion: article.lockVersion ?? article.version ?? 1,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setAssignReason('');
      setNotice('Reviewer assignment saved and recorded in the review log.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddComment = async () => {
    if (!article || commentText.trim().length < 3) {
      setErrorMsg('Please enter at least 3 characters for your review comment.');
      return;
    }
    setBusyAction('comment');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await addCmsReviewComment(article.id, commentText.trim(), commentIsInternal);
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setCommentText('');
      setNotice(
        commentIsInternal
          ? 'Private internal review note recorded.'
          : 'Reviewer comment added for the author.'
      );
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = async () => {
    if (!article) return;
    if (!allChecklistChecked) {
      setErrorMsg('All 9 mandatory review checklist items must be checked before approving.');
      return;
    }
    setBusyAction('approve');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await approveCmsArticle(article.id, {
        expectedLockVersion: article.lockVersion ?? article.version ?? 1,
        expectedVersion: article.version,
        checklist,
        comments: publicDecisionComment.trim() || undefined,
        internalComments: internalDecisionNote.trim() || undefined,
        lastVerifiedDateConfirmed: verifiedDateInput || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setNotice('Article approved with integrity snapshot. Ready for Admin publication.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async () => {
    if (!article) return;
    if (reasonText.trim().length < 5) {
      setErrorMsg('Please provide a rejection reason of at least 5 characters.');
      return;
    }
    setBusyAction('reject');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await rejectCmsArticle(article.id, {
        expectedLockVersion: article.lockVersion ?? article.version ?? 1,
        rejectionReason: reasonText.trim(),
        comments: publicDecisionComment.trim() || undefined,
        internalComments: internalDecisionNote.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setReasonText('');
      setNotice('Article rejected and author notified. Historical versions preserved.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestChanges = async () => {
    if (!article) return;
    if (reasonText.trim().length < 5) {
      setErrorMsg('Please describe the requested changes (at least 5 characters).');
      return;
    }
    setBusyAction('changes');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await requestCmsChanges(article.id, {
        expectedLockVersion: article.lockVersion ?? article.version ?? 1,
        requestedChanges: reasonText.trim(),
        comments: publicDecisionComment.trim() || undefined,
        internalComments: internalDecisionNote.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setReasonText('');
      setNotice('Returned to draft with requested changes visible to the author.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReturnToEditor = async () => {
    if (!article) return;
    if (reasonText.trim().length < 5) {
      setErrorMsg('Please provide a short reason before returning to the editor.');
      return;
    }
    setBusyAction('return');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await returnCmsToEditor(
        article.id,
        article.lockVersion ?? article.version ?? 1,
        reasonText.trim()
      );
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setReasonText('');
      setNotice('Article returned to draft status without deleting review history.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async () => {
    if (!article) return;
    setBusyAction('publish');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await publishCmsArticle(article.id, {
        expectedLockVersion: article.lockVersion ?? article.version ?? 1,
        expectedVersion: article.version,
        changeExplanation: reasonText.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setReasonText('');
      setNotice('Approved article published to the public Information Centre.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleArchive = async () => {
    if (!article) return;
    if (reasonText.trim().length < 5) {
      setErrorMsg('Please provide an archiving reason (at least 5 characters).');
      return;
    }
    setBusyAction('archive');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await archiveCmsArticle(
        article.id,
        article.lockVersion ?? article.version ?? 1,
        reasonText.trim()
      );
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setActionMode('none');
      setReasonText('');
      setNotice('Article archived and removed from public publication.');
      onDataChanged();
      await loadWorkspace(article.id);
    } finally {
      setBusyAction(null);
    }
  };

  // =========================================================================
  // REVIEWER WORKSPACE VIEW
  // =========================================================================
  if (selectedArticleId) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={backToQueue}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-line bg-cream-light text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Review Queue</span>
          </button>

          {article && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenArticle(article.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-line bg-cream-light text-xs font-medium text-ink hover:bg-cream-warm cursor-pointer"
              >
                Open in Editor
              </button>
              {onOpenHistory && (
                <button
                  type="button"
                  onClick={() => onOpenHistory(article.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-line bg-cream-light text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>View History</span>
                </button>
              )}
              <button
                type="button"
                disabled={loadingWorkspace}
                onClick={() => void loadWorkspace(article.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-line bg-cream-light text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Reload</span>
              </button>
            </div>
          )}
        </div>

        {loadingWorkspace && (
          <div className="rounded-2xl bg-cream-light border border-line p-10 flex flex-col items-center gap-3 text-burgundy">
            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            <p className="text-sm text-ink-muted">Loading editorial review workspace…</p>
          </div>
        )}

        {!loadingWorkspace && workspaceError && (
          <div className="rounded-2xl bg-cream-light border border-terracotta/40 p-6 space-y-2">
            <div className="flex items-center gap-2 text-burgundy font-medium text-sm">
              <ShieldAlert className="w-4 h-4 text-terracotta" aria-hidden="true" />
              <span>Unable to load review workspace</span>
            </div>
            <p className="text-xs text-ink-muted">{workspaceError}</p>
          </div>
        )}

        {!loadingWorkspace && workspace && article && (
          <div className="space-y-5">
            {/* Article Summary Banner */}
            <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2.5 py-0.5 rounded border font-medium ${statusStyle(article.status)}`}
                    >
                      {prettyLabel(article.status)}
                    </span>
                    <span className="text-ink-muted">{categoryName(article.category)}</span>
                    <span className="text-ink-muted tabular-nums">
                      Version v{article.version} · Lock #{article.lockVersion ?? 1}
                    </span>
                    <span className="text-ink-muted">
                      Priority: <strong className="text-ink">{prettyLabel(article.reviewPriority ?? 'normal')}</strong>
                    </span>
                  </div>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy leading-snug">
                    {article.title}
                  </h2>
                  <p className="text-sm text-ink-muted max-w-3xl leading-relaxed">
                    {article.summary}
                  </p>
                </div>

                {article.status === 'submitted' && canActAsReviewer && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleStartReview()}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'start' ? 'Starting…' : 'Start Review'}
                  </button>
                )}
              </div>

              {isOwnArticle && capabilities.canReview && (
                <div className="rounded-lg bg-cream-warm border border-terracotta/40 px-4 py-2.5 text-xs text-ink flex items-center gap-2">
                  <Lock className="w-4 h-4 text-terracotta shrink-0" aria-hidden="true" />
                  <span>
                    You are the author of this article. Another authorised reviewer or administrator
                    must review and approve it.
                  </span>
                </div>
              )}

              {workspace.integrity.modifiedAfterApproval && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Content Modified After Approval</p>
                    <p className="mt-0.5">
                      The current article content or metadata no longer matches the approved
                      snapshot. Publication is blocked until it is re-reviewed and re-approved.
                    </p>
                  </div>
                </div>
              )}

              {article.rejectionReason && (
                <div className="rounded-lg bg-red-50/80 border border-red-200 px-4 py-3 text-xs text-red-900">
                  <strong className="block mb-0.5">Previous Rejection Reason</strong>
                  <span>{article.rejectionReason}</span>
                </div>
              )}

              {article.requestedChanges && (
                <div className="rounded-lg bg-orange-50/70 border border-terracotta/35 px-4 py-3 text-xs text-ink">
                  <strong className="block text-burgundy mb-0.5">Requested Changes</strong>
                  <span>{article.requestedChanges}</span>
                </div>
              )}

              {notice && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-900 flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </section>

            {/* Mobile Collapsible Source Panel Toggle */}
            <div className="lg:hidden">
              <button
                type="button"
                onClick={() => setMobileSourcesOpen((o) => !o)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-line bg-cream-light text-sm font-medium text-burgundy flex items-center justify-between cursor-pointer"
              >
                <span>
                  Sources, Checklist & Actions ({checkedCount}/{CMS_REVIEW_CHECKLIST_ITEMS.length})
                </span>
                {mobileSourcesOpen ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Side-by-Side Desktop Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT: Article Content & Diff Comparison */}
              <div className="lg:col-span-7 space-y-5 min-w-0">
                <section className="rounded-2xl bg-cream-light border border-line overflow-hidden">
                  <div className="px-5 py-3 border-b border-line flex items-center justify-between gap-3 bg-cream-warm/40">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLeftTab('preview')}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          leftTab === 'preview'
                            ? 'bg-burgundy text-cream'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Submitted Content</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeftTab('diff')}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          leftTab === 'diff'
                            ? 'bg-burgundy text-cream'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream'
                        }`}
                      >
                        <FileDiff className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          Compare Changes (+{diffData.summary.added}/-{diffData.summary.removed})
                        </span>
                      </button>
                    </div>
                  </div>

                  {leftTab === 'preview' ? (
                    <div className="p-5 sm:p-6 space-y-5">
                      <SafeRichTextRenderer html={article.content} />
                      {article.disclaimer && (
                        <div className="pt-4 border-t border-line text-xs text-ink-muted leading-relaxed">
                          <strong className="text-burgundy">Disclaimer:</strong> {article.disclaimer}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-5 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                        <span>
                          Comparing <strong className="text-ink">{diffData.fromLabel}</strong> →{' '}
                          <strong className="text-ink">{diffData.toLabel}</strong>
                        </span>
                        <span className="tabular-nums">
                          +{diffData.summary.added} added · -{diffData.summary.removed} removed ·{' '}
                          {diffData.summary.unchanged} unchanged
                        </span>
                      </div>
                      {diffData.lines.length === 0 ? (
                        <p className="text-xs text-ink-muted py-6 text-center border border-dashed border-line rounded-xl">
                          No content differences detected.
                        </p>
                      ) : (
                        <div className="space-y-1.5 text-xs leading-relaxed font-sans">
                          {diffData.lines.map((line, idx) => (
                            <div
                              key={idx}
                              className={`px-3 py-2 rounded border ${
                                line.kind === 'added'
                                  ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                                  : line.kind === 'removed'
                                    ? 'bg-red-50/80 border-red-200 text-red-950 line-through'
                                    : 'bg-cream/60 border-line/60 text-ink-muted'
                              }`}
                            >
                              <span className="inline-block w-4 font-semibold select-none">
                                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
                              </span>
                              <span>{line.text}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Review History & Comments Timeline */}
                <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-burgundy" aria-hidden="true" />
                    <h3 className="font-editorial text-xl font-medium text-burgundy">
                      Review History & Comments
                    </h3>
                  </div>

                  {workspace.reviews.length === 0 ? (
                    <p className="text-xs text-ink-muted py-4 border border-dashed border-line rounded-xl text-center">
                      No review events recorded for this article yet.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {workspace.reviews.map((rev) => (
                        <li
                          key={rev.id}
                          className="pb-3 border-b border-line/60 last:border-b-0 last:pb-0 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-burgundy">
                              {prettyLabel(rev.decision)} · v{rev.articleVersion}
                            </span>
                            <span className="text-ink-muted tabular-nums">
                              {formatDate(rev.createdAt)}
                            </span>
                          </div>
                          <p className="text-ink leading-relaxed">{rev.comments}</p>
                          {rev.rejectionReason && rev.rejectionReason !== rev.comments && (
                            <p className="text-red-800">
                              <strong>Reason:</strong> {rev.rejectionReason}
                            </p>
                          )}
                          {rev.internalComments && (
                            <p className="rounded bg-cream-warm border border-line px-2.5 py-1.5 text-ink-muted">
                              <strong className="text-burgundy">Internal note:</strong>{' '}
                              {rev.internalComments}
                            </p>
                          )}
                          <p className="text-[11px] text-ink-muted">
                            By {reviewerName(rev.reviewerId)}
                            {rev.previousStatus && rev.newStatus && rev.previousStatus !== rev.newStatus
                              ? ` · ${prettyLabel(rev.previousStatus)} → ${prettyLabel(rev.newStatus)}`
                              : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}

                  {capabilities.canReview && (
                    <div className="pt-3 border-t border-line space-y-2.5">
                      <label className="block text-xs font-medium text-burgundy">
                        Add Review Comment
                      </label>
                      <textarea
                        rows={3}
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Add factual verification feedback, source clarification, or editorial guidance…"
                        className="w-full rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                          <input
                            type="checkbox"
                            checked={commentIsInternal}
                            onChange={(e) => setCommentIsInternal(e.target.checked)}
                            className="rounded border-line text-burgundy focus:ring-terracotta"
                          />
                          <span>Internal note (hidden from Content Editors)</span>
                        </label>
                        <button
                          type="button"
                          disabled={busyAction !== null || commentText.trim().length < 3}
                          onClick={() => void handleAddComment()}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{busyAction === 'comment' ? 'Posting…' : 'Post Comment'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* RIGHT: Official Sources, Metadata, Assignment, Checklist & Decisions */}
              <div
                className={`lg:col-span-5 space-y-5 min-w-0 ${
                  mobileSourcesOpen ? 'block' : 'hidden lg:block'
                }`}
              >
                {/* Official Sources & Metadata */}
                <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-burgundy" aria-hidden="true" />
                    <h3 className="font-editorial text-xl font-medium text-burgundy">
                      Official Sources & Metadata
                    </h3>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <dt className="text-ink-muted">Authority</dt>
                      <dd className="font-medium text-ink">{article.officialSourceAuthority}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Source Status</dt>
                      <dd className="font-medium text-burgundy">
                        {prettyLabel(article.sourceVerificationStatus ?? 'unverified')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Last Verified</dt>
                      <dd className="font-medium text-ink tabular-nums">
                        {article.lastVerifiedDate ?? 'Not recorded'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Next Review Due</dt>
                      <dd className="font-medium text-ink tabular-nums">
                        {article.nextReviewDate ?? 'Not scheduled'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Submitted</dt>
                      <dd className="font-medium text-ink tabular-nums">
                        {formatDate(article.submittedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Assigned Reviewer</dt>
                      <dd className="font-medium text-ink">{reviewerName(article.reviewerId)}</dd>
                    </div>
                  </dl>

                  <div className="pt-2 border-t border-line space-y-2 text-xs">
                    <a
                      href={article.officialSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-burgundy font-medium underline underline-offset-4 hover:text-terracotta break-all"
                    >
                      <span>{article.officialSourceTitle || article.officialSourceUrl}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                    {workspace.officialSources.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {workspace.officialSources.map((src) => (
                          <div
                            key={src.id}
                            className="rounded-lg bg-cream border border-line p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-ink">{src.resourceTitle}</span>
                              <span className="text-[11px] font-medium text-burgundy">
                                {prettyLabel(src.verificationStatus)}
                              </span>
                            </div>
                            <p className="text-[11px] text-ink-muted">
                              {src.authorityName} · Verified {src.lastVerifiedDate ?? '—'} · Next{' '}
                              {src.nextVerificationDate ?? '—'}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Reviewer Assignment (Admins / Super Admins Only) */}
                {canAssignReviewer && (
                  <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-burgundy" aria-hidden="true" />
                      <h3 className="font-editorial text-xl font-medium text-burgundy">
                        Reviewer Assignment
                      </h3>
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <select
                        value={assignReviewerId}
                        onChange={(e) => setAssignReviewerId(e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                      >
                        <option value="">Select a reviewer…</option>
                        {reviewers
                          .filter((r) => r.uid !== article.authorId)
                          .map((r) => (
                            <option key={r.uid} value={r.uid}>
                              {r.displayName} ({ROLE_LABELS[r.role] ?? r.role})
                            </option>
                          ))}
                      </select>
                      <select
                        value={assignPriority}
                        onChange={(e) => setAssignPriority(e.target.value as CmsReviewPriority)}
                        className="w-full min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                      >
                        {CMS_REVIEW_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            Priority: {prettyLabel(p)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={assignReason}
                        onChange={(e) => setAssignReason(e.target.value)}
                        placeholder="Optional assignment note…"
                        className="w-full min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                      />
                      <button
                        type="button"
                        disabled={busyAction !== null || !assignReviewerId}
                        onClick={() => void handleAssign()}
                        className="w-full min-h-[40px] rounded-lg border border-burgundy text-burgundy text-xs font-medium hover:bg-burgundy hover:text-cream transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === 'assign' ? 'Saving…' : 'Assign / Reassign Reviewer'}
                      </button>
                    </div>
                  </section>
                )}

                {/* Mandatory 9-Item Review Checklist */}
                <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-editorial text-xl font-medium text-burgundy">
                      Mandatory Review Checklist
                    </h3>
                    <span className="text-xs font-semibold tabular-nums text-burgundy">
                      {checkedCount}/{CMS_REVIEW_CHECKLIST_ITEMS.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    All items must be confirmed before approval. Completing this checklist does not
                    automatically verify factual accuracy against government law.
                  </p>

                  <div className="space-y-2">
                    {CMS_REVIEW_CHECKLIST_ITEMS.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-start gap-2.5 text-xs text-ink leading-snug cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={!canApproveOrReject}
                          checked={Boolean(checklist[item.key])}
                          onChange={(e) =>
                            setChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                          }
                          className="mt-0.5 rounded border-line text-burgundy focus:ring-terracotta disabled:opacity-60"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>

                  {canApproveOrReject && (
                    <div className="pt-2 border-t border-line space-y-1">
                      <label className="block text-[11px] font-medium text-ink-muted">
                        Confirmed Source Verification Date
                      </label>
                      <input
                        type="date"
                        value={verifiedDateInput}
                        onChange={(e) => setVerifiedDateInput(e.target.value)}
                        className="w-full min-h-[38px] rounded-lg border border-line bg-cream px-3 py-1.5 text-xs text-ink"
                      />
                    </div>
                  )}
                </section>

                {/* Workflow Decision Controls */}
                {(canApproveOrReject || canActAsReviewer || canPublish || canArchive) && (
                  <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3">
                    <h3 className="font-editorial text-xl font-medium text-burgundy">
                      Workflow Actions
                    </h3>

                    <div className="grid grid-cols-2 gap-2">
                      {canApproveOrReject && (
                        <button
                          type="button"
                          onClick={() => setActionMode('approve')}
                          className="min-h-[42px] px-3 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Approve</span>
                        </button>
                      )}
                      {canApproveOrReject && (
                        <button
                          type="button"
                          onClick={() => setActionMode('reject')}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-red-300 text-red-800 bg-red-50/70 text-xs font-medium hover:bg-red-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reject</span>
                        </button>
                      )}
                      {canActAsReviewer && (
                        <button
                          type="button"
                          onClick={() => setActionMode('changes')}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-terracotta/50 text-burgundy bg-cream-warm text-xs font-medium hover:bg-cream inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Request Changes</span>
                        </button>
                      )}
                      {canActAsReviewer && (
                        <button
                          type="button"
                          onClick={() => setActionMode('return')}
                          className="min-h-[42px] px-3 py-2 rounded-lg border border-line text-ink bg-cream text-xs font-medium hover:bg-cream-warm cursor-pointer"
                        >
                          Return to Editor
                        </button>
                      )}
                      {canPublish && (
                        <button
                          type="button"
                          onClick={() => setActionMode('publish')}
                          className="col-span-2 min-h-[44px] px-3 py-2 rounded-lg bg-emerald-800 text-cream text-xs font-medium hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Publish Approved Article</span>
                        </button>
                      )}
                      {canArchive && (
                        <button
                          type="button"
                          onClick={() => setActionMode('archive')}
                          className="col-span-2 min-h-[40px] px-3 py-2 rounded-lg border border-line text-ink-muted text-xs font-medium hover:bg-cream-warm cursor-pointer"
                        >
                          Archive Article
                        </button>
                      )}
                    </div>

                    {actionMode !== 'none' && (
                      <div className="pt-3 border-t border-line space-y-2.5 text-xs">
                        {(actionMode === 'reject' ||
                          actionMode === 'changes' ||
                          actionMode === 'return' ||
                          actionMode === 'archive') && (
                          <textarea
                            rows={3}
                            value={reasonText}
                            onChange={(e) => setReasonText(e.target.value)}
                            placeholder={
                              actionMode === 'reject'
                                ? 'Required rejection reason…'
                                : actionMode === 'changes'
                                  ? 'Required guidance describing requested changes…'
                                  : actionMode === 'return'
                                    ? 'Required reason for returning to editor…'
                                    : 'Required archiving reason…'
                            }
                            className="w-full rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                          />
                        )}
                        {actionMode === 'publish' && (
                          <input
                            type="text"
                            value={reasonText}
                            onChange={(e) => setReasonText(e.target.value)}
                            placeholder="Optional publication note…"
                            className="w-full min-h-[38px] rounded-lg border border-line bg-cream px-3 py-1.5 text-xs text-ink"
                          />
                        )}
                        {(actionMode === 'approve' ||
                          actionMode === 'reject' ||
                          actionMode === 'changes') && (
                          <>
                            <input
                              type="text"
                              value={publicDecisionComment}
                              onChange={(e) => setPublicDecisionComment(e.target.value)}
                              placeholder="Optional note visible to editor…"
                              className="w-full min-h-[38px] rounded-lg border border-line bg-cream px-3 py-1.5 text-xs text-ink"
                            />
                            <input
                              type="text"
                              value={internalDecisionNote}
                              onChange={(e) => setInternalDecisionNote(e.target.value)}
                              placeholder="Optional internal-only reviewer note…"
                              className="w-full min-h-[38px] rounded-lg border border-line bg-cream px-3 py-1.5 text-xs text-ink"
                            />
                          </>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => {
                              if (actionMode === 'approve') void handleApprove();
                              else if (actionMode === 'reject') void handleReject();
                              else if (actionMode === 'changes') void handleRequestChanges();
                              else if (actionMode === 'return') void handleReturnToEditor();
                              else if (actionMode === 'publish') void handlePublish();
                              else if (actionMode === 'archive') void handleArchive();
                            }}
                            className="flex-1 min-h-[40px] rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer disabled:opacity-50"
                          >
                            {busyAction ? 'Processing…' : `Confirm ${prettyLabel(actionMode)}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActionMode('none')}
                            className="min-h-[40px] px-3 rounded-lg border border-line text-xs text-ink-muted hover:bg-cream cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // REVIEW DASHBOARD & QUEUE VIEW
  // =========================================================================
  const kpiCards = [
    { label: 'Pending Submissions', value: counts.pendingSubmissions, tone: 'text-terracotta' },
    { label: 'Assigned to Me', value: counts.assignedToMe, tone: 'text-burgundy' },
    { label: 'In Progress', value: counts.inProgressReviews, tone: 'text-burgundy' },
    { label: 'Awaiting Publication', value: counts.awaitingPublication, tone: 'text-emerald-800' },
    { label: 'Rejected', value: counts.rejectedSubmissions, tone: 'text-red-800' },
    { label: 'Completed Decisions', value: counts.recentlyCompleted, tone: 'text-ink' },
    { label: 'Overdue Reviews', value: counts.overdueReviews, tone: 'text-red-800' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
            Content Review & Approval Queue
          </h2>
          <p className="text-xs text-ink-muted mt-1">
            Independent editorial review, mandatory verification checklists, and controlled
            publication approvals.
          </p>
        </div>
        <button
          type="button"
          disabled={loadingQueue}
          onClick={() => void loadQueue()}
          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-line bg-cream-light text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh Queue</span>
        </button>
      </div>

      {rulesStatus === 'pending_deployment' && (
        <div className="rounded-xl bg-cream-warm border border-terracotta/40 px-4 py-3 text-xs text-ink">
          <strong className="text-burgundy">Pending Rules Deployment:</strong> Review metrics
          reflect live stored values only (currently 0 until rules are deployed or the backend API
          is enabled).
        </div>
      )}

      {/* Real Database Review Metrics */}
      <section aria-label="Review metrics" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {kpiCards.map((c) => (
          <div key={c.label} className="rounded-xl bg-cream-light border border-line p-4 space-y-1">
            <p className="text-[11px] text-ink-muted leading-snug">{c.label}</p>
            <p className={`font-editorial text-2xl font-medium tabular-nums ${c.tone}`}>
              {loadingQueue && queueItems.length === 0 ? '—' : c.value}
            </p>
          </div>
        ))}
      </section>

      {/* Search & Filters */}
      <section className="rounded-2xl bg-cream-light border border-line p-4 sm:p-5 space-y-3">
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
              placeholder="Search title, authority, summary…"
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-line bg-cream text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as CmsArticleStatus | '')}
            className="md:col-span-2 min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink"
          >
            <option value="">Active Review Queue</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="approved">Approved (Unpublished)</option>
            <option value="rejected">Rejected</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as CmsCategorySlug | '')}
            className="md:col-span-2 min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink"
          >
            <option value="">All Categories</option>
            {CMS_CATEGORIES_TAXONOMY.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, ord] = e.target.value.split(':');
              setSortBy(field as typeof sortBy);
              setSortOrder(ord as typeof sortOrder);
            }}
            className="md:col-span-2 min-h-[40px] rounded-lg border border-line bg-cream px-3 py-2 text-xs text-ink"
          >
            <option value="updatedAt:desc">Recently Updated</option>
            <option value="submittedAt:desc">Newest Submitted</option>
            <option value="submittedAt:asc">Oldest Submitted</option>
            <option value="nextReviewDate:asc">Review Due Soonest</option>
            <option value="title:asc">Title (A–Z)</option>
          </select>

          <label className="md:col-span-2 min-h-[40px] px-3 py-2 rounded-lg border border-line bg-cream flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={assignedToMeOnly}
              onChange={(e) => setAssignedToMeOnly(e.target.checked)}
              className="rounded border-line text-burgundy focus:ring-terracotta"
            />
            <span>Assigned to me</span>
          </label>
        </div>
      </section>

      {/* Queue Table (Desktop) & Cards (Mobile) */}
      <section className="rounded-2xl bg-cream-light border border-line overflow-hidden">
        {loadingQueue && queueItems.length === 0 ? (
          <div className="p-10 flex flex-col items-center gap-2 text-burgundy">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            <p className="text-xs text-ink-muted">Loading review queue…</p>
          </div>
        ) : queueItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Clock className="w-6 h-6 text-ink-muted mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-burgundy">No articles match this queue filter</p>
            <p className="text-xs text-ink-muted">
              Submitted articles awaiting review, approval, or publication will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-line bg-cream-warm/40 text-ink-muted">
                    <th className="py-3 px-4 font-medium">Article Title</th>
                    <th className="py-3 px-3 font-medium">Category</th>
                    <th className="py-3 px-3 font-medium">Submitted By</th>
                    <th className="py-3 px-3 font-medium">Submitted</th>
                    <th className="py-3 px-3 font-medium">Reviewer</th>
                    <th className="py-3 px-3 font-medium">Source Status</th>
                    <th className="py-3 px-3 font-medium">Priority</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {queueItems.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-line/60 last:border-b-0 hover:bg-cream-warm/30"
                    >
                      <td className="py-3 px-4 font-medium text-burgundy max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => openWorkspace(item.id)}
                          className="text-left hover:underline cursor-pointer"
                        >
                          {item.title}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                        {categoryName(item.category)}
                      </td>
                      <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                        {item.authorId.slice(0, 10)}
                      </td>
                      <td className="py-3 px-3 text-ink-muted tabular-nums whitespace-nowrap">
                        {formatDate(item.submittedAt ?? item.updatedAt)}
                      </td>
                      <td className="py-3 px-3 text-ink whitespace-nowrap">
                        {reviewerName(item.reviewerId)}
                      </td>
                      <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                        {prettyLabel(item.sourceVerificationStatus ?? 'unverified')}
                      </td>
                      <td className="py-3 px-3 text-ink whitespace-nowrap">
                        {prettyLabel(item.reviewPriority ?? 'normal')}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium ${statusStyle(item.status)}`}
                        >
                          {prettyLabel(item.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openWorkspace(item.id)}
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-burgundy/40 text-burgundy font-medium hover:bg-burgundy hover:text-cream transition-colors cursor-pointer"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-line">
              {queueItems.map((item) => (
                <div key={item.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openWorkspace(item.id)}
                      className="text-left text-sm font-medium text-burgundy hover:underline cursor-pointer"
                    >
                      {item.title}
                    </button>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded border text-[11px] font-medium ${statusStyle(item.status)}`}
                    >
                      {prettyLabel(item.status)}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {categoryName(item.category)} · Reviewer: {reviewerName(item.reviewerId)} ·{' '}
                    Priority: {prettyLabel(item.reviewPriority ?? 'normal')}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="tabular-nums">
                      {formatDate(item.submittedAt ?? item.updatedAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openWorkspace(item.id)}
                      className="min-h-[34px] px-3 rounded-lg border border-burgundy/40 text-burgundy font-medium cursor-pointer"
                    >
                      Open Workspace
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {hasMore && nextCursor && (
              <div className="p-4 border-t border-line flex justify-center">
                <button
                  type="button"
                  disabled={loadingQueue}
                  onClick={() => void loadQueue(nextCursor)}
                  className="min-h-[40px] px-5 py-2 rounded-lg border border-line bg-cream text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer disabled:opacity-50"
                >
                  {loadingQueue ? 'Loading…' : 'Load More'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
