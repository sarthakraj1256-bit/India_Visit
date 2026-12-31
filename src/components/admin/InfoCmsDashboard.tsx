import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  FileEdit,
  FileText,
  FolderKanban,
  History,
  LayoutDashboard,
  Link2,
  Link2Off,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigation } from '@/src/context/NavigationContext';
import { SiteHeader } from '@/src/components/layout/SiteHeader';
import { InfoCenterAdminPanel } from '@/src/components/info/InfoCenterAdminPanel';
import { InfoCmsArticlesPage } from '@/src/components/admin/InfoCmsArticlesPage';
import { InfoCmsArticleHistoryPage } from '@/src/components/admin/InfoCmsArticleHistoryPage';
import { InfoCmsAuditLogsPage } from '@/src/components/admin/InfoCmsAuditLogsPage';
import { InfoCmsLinkMonitorPage } from '@/src/components/admin/InfoCmsLinkMonitorPage';
import { InfoCmsRemindersPage } from '@/src/components/admin/InfoCmsRemindersPage';
import { InfoCmsReviewsPage } from '@/src/components/admin/InfoCmsReviewsPage';
import { InfoCmsSourcesPage } from '@/src/components/admin/InfoCmsSourcesPage';
import { AuthModal } from '@/src/components/auth/AuthModal';
import {
  checkCmsAccess,
  loadCmsAdminUsers,
  loadCmsCategories,
  loadCmsOverview,
  updateCmsCategory,
  updateCmsUserRole,
  type CmsAccessState,
} from '@/src/lib/infoCmsApi';
import type { CmsAdminSection } from '@/src/lib/navigation';
import { USER_ROLES, getCmsCapabilities, type UserRole } from '@/shared/rbac/roles';
import {
  CMS_CATEGORIES_TAXONOMY,
  type CmsAdminUserSummary,
  type CmsOverviewResponse,
  type ContentCategoryRecord,
} from '@/shared/types/infoCms';

interface InfoCmsDashboardProps {
  initialSection?: CmsAdminSection;
  initialArticleId?: string | null;
  initialHistoryArticleId?: string | null;
  initialSourceId?: string | null;
  initialReviewArticleId?: string | null;
  onExitToInfoCenter: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  content_reviewer: 'Content Reviewer',
  content_editor: 'Content Editor',
  read_only_admin: 'Read-only Administrator',
  support_agent: 'Support Agent',
  partner_owner: 'Partner Owner',
  partner_staff: 'Partner Staff',
  traveller: 'Traveller',
};

const CAPABILITY_ROWS: Array<{
  key: keyof ReturnType<typeof getCmsCapabilities>;
  label: string;
  description: string;
}> = [
  { key: 'canViewCms', label: 'View CMS Dashboard', description: 'Read overview metrics and published/administrative content.' },
  { key: 'canCreateDraft', label: 'Create Draft Articles', description: 'Author new draft guidance entries.' },
  { key: 'canEditOwnDraft', label: 'Edit Own Drafts', description: 'Modify drafts created under your own account.' },
  { key: 'canEditAny', label: 'Edit Any Article', description: 'Update articles created by other authors.' },
  { key: 'canSubmitReview', label: 'Submit for Review', description: 'Move completed drafts into the reviewer queue.' },
  { key: 'canReview', label: 'Review Submissions', description: 'Inspect articles and record reviewer comments.' },
  { key: 'canApprove', label: 'Approve / Reject', description: 'Approve or reject other authors’ submissions.' },
  { key: 'canPublish', label: 'Publish Approved Content', description: 'Release approved content to the public Information Centre.' },
  { key: 'canArchive', label: 'Archive Content', description: 'Retire outdated published records from public view.' },
  { key: 'canManageSources', label: 'Manage Official Sources', description: 'Register and verify official .gov.in authorities.' },
  { key: 'canViewAuditLogs', label: 'View Audit Logs', description: 'Inspect immutable review and administrative history.' },
  { key: 'canManageRoles', label: 'Manage Admin Roles', description: 'Assign or revoke editorial and administrative permissions.' },
  { key: 'canDelete', label: 'Delete Records', description: 'Permanently remove records (Super Admin only).' },
];

const NAV_ITEMS: Array<{
  id: CmsAdminSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'articles', label: 'Articles', icon: FileText },
  { id: 'reviews', label: 'Reviews', icon: CheckSquare },
  { id: 'sources', label: 'Official Sources', icon: Link2 },
  { id: 'reminders', label: 'Reminders', icon: Clock },
  { id: 'link-monitor', label: 'Link Monitor', icon: Link2Off },
  { id: 'audit-logs', label: 'Audit Logs', icon: History },
  { id: 'categories', label: 'Categories', icon: FolderKanban },
  { id: 'roles', label: 'Access & Roles', icon: Users },
  { id: 'legacy', label: 'Existing Guides', icon: BookOpen },
];

const EMPTY_ACCESS: CmsAccessState = {
  authorized: false,
  role: null,
  status: null,
  emailVerified: false,
  capabilities: getCmsCapabilities(null),
  source: 'none',
};

function formatTimestamp(iso?: string): string {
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

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function InfoCmsDashboard({
  initialSection = 'overview',
  initialArticleId = null,
  initialHistoryArticleId = null,
  initialSourceId = null,
  initialReviewArticleId = null,
  onExitToInfoCenter,
}: InfoCmsDashboardProps) {
  const { user, authReady } = useAuth();
  const { navigateHash } = useNavigation();

  const [section, setSection] = useState<CmsAdminSection>(initialSection);
  const [articleRouteId, setArticleRouteId] = useState<string | null>(initialArticleId);
  const [historyRouteArticleId, setHistoryRouteArticleId] = useState<string | null>(
    initialHistoryArticleId
  );
  const [sourceRouteId, setSourceRouteId] = useState<string | null>(initialSourceId);
  const [reviewRouteArticleId, setReviewRouteArticleId] = useState<string | null>(
    initialReviewArticleId
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [access, setAccess] = useState<CmsAccessState>(EMPTY_ACCESS);
  const [checkingAccess, setCheckingAccess] = useState(true);

  const [overview, setOverview] = useState<CmsOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [categories, setCategories] = useState<ContentCategoryRecord[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  const [adminUsers, setAdminUsers] = useState<CmsAdminUserSummary[]>([]);
  const [adminsApiAvailable, setAdminsApiAvailable] = useState(false);
  const [adminsMessage, setAdminsMessage] = useState<string | undefined>(undefined);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
  const [roleReason, setRoleReason] = useState('');
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);
  const [roleNotice, setRoleNotice] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [categoryNotice, setCategoryNotice] = useState<string | null>(null);
  const [categoryBusySlug, setCategoryBusySlug] = useState<string | null>(null);

  useEffect(() => {
    setSection(initialSection);
    setArticleRouteId(initialArticleId);
    setHistoryRouteArticleId(initialHistoryArticleId);
    setSourceRouteId(initialSourceId);
    setReviewRouteArticleId(initialReviewArticleId);
  }, [initialSection, initialArticleId, initialHistoryArticleId, initialSourceId, initialReviewArticleId]);

  const changeSection = useCallback(
    (
      next: CmsAdminSection,
      nextArticleId?: string | null,
      nextSourceId?: string | null,
      nextReviewArticleId?: string | null,
      nextHistoryArticleId?: string | null
    ) => {
      setSection(next);
      setArticleRouteId(next === 'articles' && !nextHistoryArticleId ? nextArticleId ?? null : null);
      setHistoryRouteArticleId(next === 'articles' ? nextHistoryArticleId ?? null : null);
      setSourceRouteId(next === 'sources' ? nextSourceId ?? null : null);
      setReviewRouteArticleId(next === 'reviews' ? nextReviewArticleId ?? null : null);
      setActionNotice(null);
      if (next === 'articles' && nextHistoryArticleId) {
        navigateHash(`#admin/information-centre/articles/${nextHistoryArticleId}/history`);
        return;
      }
      if (next === 'articles' && nextArticleId) {
        navigateHash(`#admin/information-centre/articles/${nextArticleId}`);
        return;
      }
      if (next === 'sources' && nextSourceId) {
        navigateHash(`#admin/information-centre/sources/${nextSourceId}`);
        return;
      }
      if (next === 'reviews' && nextReviewArticleId) {
        navigateHash(`#admin/information-centre/reviews/${nextReviewArticleId}`);
        return;
      }
      navigateHash(
        next === 'overview'
          ? '#admin/information-centre'
          : `#admin/information-centre/${next}`
      );
    },
    [navigateHash]
  );

  const refreshOverview = useCallback(async (role: UserRole) => {
    setLoadingOverview(true);
    try {
      const data = await loadCmsOverview(role);
      setOverview(data);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const refreshCategories = useCallback(async () => {
    setLoadingCategories(true);
    try {
      const res = await loadCmsCategories();
      setCategories(res.items);
    } finally {
      setLoadingCategories(false);
    }
  }, []);

  const refreshAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    setRoleError(null);
    try {
      const res = await loadCmsAdminUsers();
      setAdminUsers(res.users);
      setAdminsApiAvailable(res.available);
      setAdminsMessage(res.message);
      const nextDrafts: Record<string, UserRole> = {};
      for (const u of res.users) {
        if ((USER_ROLES as readonly string[]).includes(u.role)) {
          nextDrafts[u.uid] = u.role as UserRole;
        }
      }
      setRoleDrafts(nextDrafts);
    } finally {
      setLoadingAdmins(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setAccess(EMPTY_ACCESS);
      setOverview(null);
      setCheckingAccess(false);
      return;
    }
    let cancelled = false;
    setCheckingAccess(true);
    void checkCmsAccess()
      .then((res) => {
        if (cancelled) return;
        setAccess(res);
        if (res.authorized && res.role) {
          void refreshOverview(res.role);
          void refreshCategories();
          if (res.capabilities.canManageRoles) {
            void refreshAdmins();
          }
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingAccess(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, refreshOverview, refreshCategories, refreshAdmins]);

  const handleSaveRole = async (target: CmsAdminUserSummary) => {
    const nextRole = roleDrafts[target.uid];
    if (!nextRole || nextRole === target.role) return;
    if (roleReason.trim().length < 5) {
      setRoleError('Please provide an audit explanation of at least 5 characters.');
      return;
    }
    setRoleError(null);
    setRoleNotice(null);
    setRoleBusyUid(target.uid);
    try {
      const res = await updateCmsUserRole(target.uid, nextRole, roleReason.trim());
      if (!res.ok) {
        setRoleError(res.message);
        return;
      }
      setRoleNotice(`Updated ${target.displayName} to ${ROLE_LABELS[nextRole] ?? nextRole}.`);
      setRoleReason('');
      await refreshAdmins();
      if (access.role) await refreshOverview(access.role);
    } finally {
      setRoleBusyUid(null);
    }
  };

  const handleQuickAction = (
    action: 'create' | 'source' | 'review' | 'categories' | 'history' | 'reports'
  ) => {
    setActionNotice(null);
    if (action === 'categories') {
      changeSection('categories');
      return;
    }
    if (action === 'history') {
      changeSection('audit-logs');
      return;
    }
    if (action === 'create') {
      if (!access.capabilities.canCreateDraft) {
        setActionNotice('Your current role does not include permission to create draft articles.');
        return;
      }
      changeSection('articles', 'new');
      return;
    }
    if (action === 'source') {
      if (!access.capabilities.canManageSources) {
        setActionNotice('Your current role does not include permission to manage official sources.');
        return;
      }
      changeSection('sources', null, 'new');
      return;
    }
    if (action === 'review') {
      changeSection('reviews');
      return;
    }
    setActionNotice('Review reminders and broken-link reports launch in Phase 3.6.');
  };

  const counts = overview?.counts ?? {
    publishedArticles: 0,
    draftArticles: 0,
    pendingReviews: 0,
    rejectedSubmissions: 0,
    requiringVerification: 0,
    overdueReviews: 0,
    brokenOfficialLinks: 0,
  };

  const kpiCards = [
    { label: 'Published Articles', value: counts.publishedArticles, icon: FileText, tone: 'text-burgundy' },
    { label: 'Draft Articles', value: counts.draftArticles, icon: FileEdit, tone: 'text-ink' },
    { label: 'Pending Reviews', value: counts.pendingReviews, icon: Clock, tone: 'text-terracotta' },
    { label: 'Rejected Submissions', value: counts.rejectedSubmissions, icon: X, tone: 'text-red-700' },
    { label: 'Needs Verification', value: counts.requiringVerification, icon: ShieldAlert, tone: 'text-terracotta' },
    { label: 'Overdue Reviews', value: counts.overdueReviews, icon: AlertTriangle, tone: 'text-red-700' },
    { label: 'Broken Official Links', value: counts.brokenOfficialLinks, icon: Link2Off, tone: 'text-red-700' },
  ];

  // Unauthenticated / Loading / Unauthorized fail-closed states
  if (!authReady || checkingAccess) {
    return (
      <div className="min-h-screen bg-cream text-ink flex flex-col">
        <SiteHeader variant="solid" subtitle="Information Centre CMS" />
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="flex flex-col items-center gap-3 text-burgundy">
            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            <p className="text-sm text-ink-muted">Verifying administrator permissions…</p>
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-cream text-ink flex flex-col">
        <SiteHeader variant="solid" subtitle="Information Centre CMS" />
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-8 py-12">
          <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 space-y-5">
            <div className="flex items-center gap-2 text-terracotta">
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wider">Restricted Admin Area</span>
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy leading-tight">
              Information Centre Content Management
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              Sign in with a verified India Visit administrator, reviewer, or editorial account to
              access the official Traveller Information Centre CMS. Access is enforced strictly on
              the backend and by database security rules.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={onExitToInfoCenter}
                className="min-h-[44px] px-5 py-2.5 rounded-lg border border-line text-ink text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer"
              >
                Public Information Centre
              </button>
            </div>
          </div>
          <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </main>
      </div>
    );
  }

  if (!access.authorized || !access.role) {
    return (
      <div className="min-h-screen bg-cream text-ink flex flex-col">
        <SiteHeader variant="solid" subtitle="Information Centre CMS" />
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-8 py-12">
          <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 space-y-4">
            <div className="flex items-center gap-2.5 text-burgundy">
              <ShieldAlert className="w-5 h-5 text-terracotta shrink-0" aria-hidden="true" />
              <h1 className="font-editorial text-2xl sm:text-3xl font-medium">
                Authorization Required
              </h1>
            </div>
            <p className="text-sm text-ink-muted leading-relaxed">
              Your account does not have permission to open the Information Centre Admin Dashboard.
              Access requires an active, email-verified account with one of the following roles:
              <strong> Super Admin</strong>, <strong>Admin</strong>, <strong>Content Reviewer</strong>,
              <strong> Content Editor</strong>, or <strong>Read-only Administrator</strong>.
            </p>
            <p className="text-xs text-ink-muted">
              Account role:{' '}
              <span className="font-medium text-ink">{ROLE_LABELS[access.role ?? ''] ?? access.role ?? 'none'}</span>{' '}
              · Email verified:{' '}
              <span className="font-medium text-ink">{access.emailVerified ? 'Yes' : 'No'}</span>
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onExitToInfoCenter}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
              >
                Return to Information Centre
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      <SiteHeader
        variant="solid"
        subtitle="Information Centre CMS"
        rightSlot={
          <button
            type="button"
            onClick={onExitToInfoCenter}
            className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Public Guide</span>
          </button>
        }
      />

      <div className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 flex flex-col lg:flex-row gap-6">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 flex-col gap-5">
          <div className="rounded-2xl bg-cream-light border border-line p-4 space-y-4">
            <div className="px-2 pb-3 border-b border-line">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta">
                Admin CMS · Phase 3.6
              </p>
              <p className="mt-1 font-editorial text-xl font-medium text-burgundy">
                Editorial Console
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Signed in as <strong className="text-ink">{ROLE_LABELS[access.role] ?? access.role}</strong>
              </p>
            </div>

            <nav aria-label="Admin CMS sections" className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  section === item.id || (item.id === 'audit-logs' && section === 'activity');
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => changeSection(item.id)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-2.5 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                      active
                        ? 'bg-burgundy text-cream'
                        : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-line text-[11px] text-ink-muted leading-relaxed px-2">
              India Visit is an independent private platform. All official guidance requires human
              review against verified government sources.
            </div>
          </div>
        </aside>

        {/* Mobile / Tablet Section Switcher */}
        <nav
          aria-label="Admin CMS mobile sections"
          className="lg:hidden flex gap-2 overflow-x-auto pb-1 -mx-1 px-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              section === item.id || (item.id === 'audit-logs' && section === 'activity');
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => changeSection(item.id)}
                className={`shrink-0 min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-burgundy text-cream border-burgundy'
                    : 'bg-cream-light text-ink border-line hover:bg-cream-warm'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        <main className="flex-1 min-w-0 space-y-6">
          {/* Header Banner */}
          <section className="rounded-2xl bg-burgundy-deep text-cream on-dark p-6 sm:p-8 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-gold-soft tracking-wide">
                /admin/information-centre · {ROLE_LABELS[access.role] ?? access.role}
              </p>
              <h1 className="font-editorial text-3xl sm:text-4xl font-medium leading-tight">
                Official Information Centre CMS
              </h1>
              <p className="text-sm text-cream/85 leading-relaxed">
                Manage, verify, review, approve, and publish international traveller guidance
                sourced from authoritative Indian government portals.
              </p>
            </div>
            <button
              type="button"
              disabled={loadingOverview}
              onClick={() => access.role && void refreshOverview(access.role)}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-cream/25 text-xs font-medium text-cream hover:bg-cream/10 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh Metrics</span>
            </button>
          </section>

          {overview?.rulesStatus === 'pending_deployment' && (
            <div className="rounded-xl bg-cream-warm border border-terracotta/40 px-4 py-3 text-xs text-ink leading-relaxed">
              <strong className="text-burgundy">Phase 3 Collections Pending Rules Deployment:</strong>{' '}
              Counts below show real stored values only (currently 0 where new Phase 3 collections
              have not yet been deployed to Firestore). No numbers are fabricated. Existing live
              guidance remains accessible under{' '}
              <button
                type="button"
                onClick={() => changeSection('legacy')}
                className="underline text-burgundy font-medium cursor-pointer"
              >
                Existing Guides
              </button>
              .
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              {/* Live KPI Grid */}
              <section aria-label="Content overview metrics" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {kpiCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.label}
                      className="rounded-xl bg-cream-light border border-line p-4 sm:p-5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-ink-muted leading-snug">{card.label}</span>
                        <Icon className={`w-4 h-4 shrink-0 ${card.tone}`} aria-hidden="true" />
                      </div>
                      <p className={`font-editorial text-3xl font-medium tabular-nums ${card.tone}`}>
                        {loadingOverview ? '—' : card.value}
                      </p>
                    </div>
                  );
                })}
                {/* Existing Published Legacy Records (honest cross-reference) */}
                <div className="rounded-xl bg-cream-warm border border-line p-4 sm:p-5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-ink-muted leading-snug">Current Live Guides</span>
                    <BookOpen className="w-4 h-4 shrink-0 text-burgundy" aria-hidden="true" />
                  </div>
                  <p className="font-editorial text-3xl font-medium tabular-nums text-burgundy">
                    {loadingOverview
                      ? '—'
                      : (overview?.legacyCounts?.visaContentPublished ?? 0) +
                        (overview?.legacyCounts?.customsContentPublished ?? 0)}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {overview?.legacyCounts?.baselineEntries ?? 0} verified baseline entries
                  </p>
                </div>
              </section>

              {/* Quick Actions */}
              <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">Quick Actions</h2>
                  <span className="text-xs text-ink-muted">
                    Enabled according to your role: {ROLE_LABELS[access.role] ?? access.role}
                  </span>
                </div>

                {actionNotice && (
                  <div className="rounded-lg bg-cream-warm border border-line px-4 py-2.5 text-xs text-ink flex items-center justify-between gap-3">
                    <span>{actionNotice}</span>
                    <button
                      type="button"
                      onClick={() => setActionNotice(null)}
                      aria-label="Dismiss notice"
                      className="text-ink-muted hover:text-burgundy cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[
                    {
                      id: 'create' as const,
                      label: 'Create New Article',
                      meta: access.capabilities.canCreateDraft ? 'Open rich-text editor' : 'Restricted by role',
                      icon: Plus,
                      allowed: access.capabilities.canCreateDraft,
                    },
                    {
                      id: 'source' as const,
                      label: 'Add Official Source',
                      meta: access.capabilities.canManageSources ? 'Register & verify sources' : 'Restricted by role',
                      icon: ShieldCheck,
                      allowed: access.capabilities.canManageSources,
                    },
                    {
                      id: 'review' as const,
                      label: 'Review Pending Content',
                      meta: access.capabilities.canReview
                        ? 'Open review & approval queue'
                        : 'View submission status',
                      icon: Check,
                      allowed: true,
                    },
                    {
                      id: 'categories' as const,
                      label: 'Manage Categories',
                      meta: 'View all 12 content categories',
                      icon: FolderKanban,
                      allowed: true,
                    },
                    {
                      id: 'history' as const,
                      label: 'View Content History',
                      meta: access.capabilities.canViewAuditLogs ? 'Inspect recorded activity' : 'Restricted by role',
                      icon: History,
                      allowed: access.capabilities.canViewAuditLogs,
                    },
                    {
                      id: 'reports' as const,
                      label: 'View Reports',
                      meta: 'Reminders & broken links in Phase 3.6',
                      icon: AlertTriangle,
                      allowed: true,
                    },
                  ].map((qa) => {
                    const Icon = qa.icon;
                    return (
                      <button
                        key={qa.id}
                        type="button"
                        onClick={() => handleQuickAction(qa.id)}
                        className={`min-h-[64px] rounded-xl border p-4 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          qa.allowed
                            ? 'border-line bg-cream hover:border-burgundy/40 hover:bg-cream-warm/70'
                            : 'border-line/60 bg-cream/60 text-ink-muted'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <span className="flex items-center gap-2 text-sm font-medium text-burgundy">
                            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{qa.label}</span>
                          </span>
                          <span className="block text-xs text-ink-muted">{qa.meta}</span>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-ink-muted shrink-0 mt-0.5" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Recently Modified Content & Activity Preview */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <section className="xl:col-span-7 rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">
                    Recently Modified Content
                  </h2>
                  {overview && overview.recentArticles.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-line text-ink-muted">
                            <th className="py-2 pr-3 font-medium">Title</th>
                            <th className="py-2 pr-3 font-medium">Category</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 font-medium">Updated</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overview.recentArticles.map((article) => (
                            <tr key={article.id} className="border-b border-line/60 last:border-b-0">
                              <td className="py-3 pr-3 font-medium text-ink">
                                <button
                                  type="button"
                                  onClick={() => changeSection('articles', article.id)}
                                  className="text-left text-burgundy hover:underline cursor-pointer"
                                >
                                  {article.title}
                                </button>
                              </td>
                              <td className="py-3 pr-3 text-ink-muted">{statusLabel(article.category)}</td>
                              <td className="py-3 pr-3 text-burgundy font-medium">{statusLabel(article.status)}</td>
                              <td className="py-3 text-ink-muted tabular-nums whitespace-nowrap">
                                {formatTimestamp(article.updatedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-muted py-6 border border-dashed border-line rounded-xl text-center">
                      No Phase 3 articles recorded yet. Existing published guides remain available
                      under <strong>Existing Guides</strong>.
                    </p>
                  )}
                </section>

                <section className="xl:col-span-5 rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-editorial text-2xl font-medium text-burgundy">
                      Recent Activity
                    </h2>
                    {access.capabilities.canViewAuditLogs && (
                      <button
                        type="button"
                        onClick={() => changeSection('audit-logs')}
                        className="text-xs font-medium text-burgundy underline underline-offset-4 hover:text-terracotta cursor-pointer"
                      >
                        View all
                      </button>
                    )}
                  </div>
                  {!access.capabilities.canViewAuditLogs ? (
                    <p className="text-xs text-ink-muted leading-relaxed py-4">
                      Audit activity logs are restricted to Reviewers, Read-only Administrators,
                      Admins, and Super Admins.
                    </p>
                  ) : overview && overview.recentActivity.length > 0 ? (
                    <ul className="space-y-3">
                      {overview.recentActivity.slice(0, 6).map((evt) => (
                        <li
                          key={evt.id}
                          className="pb-3 border-b border-line/60 last:border-b-0 last:pb-0 text-xs space-y-0.5"
                        >
                          <p className="font-medium text-ink">
                            {evt.summary ?? statusLabel(evt.action)}
                          </p>
                          <p className="text-ink-muted">
                            {ROLE_LABELS[evt.actorRole] ?? evt.actorRole} · {formatTimestamp(evt.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-ink-muted py-6 border border-dashed border-line rounded-xl text-center">
                      No audit events recorded yet.
                    </p>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ARTICLES (PHASE 3.2) & FULL VERSION HISTORY (PHASE 3.5) */}
          {section === 'articles' && historyRouteArticleId && (
            <InfoCmsArticleHistoryPage
              articleId={historyRouteArticleId}
              onBackToArticles={() => changeSection('articles')}
              onOpenArticle={(articleId) => changeSection('articles', articleId)}
              onOpenReview={(articleId) => changeSection('reviews', null, null, articleId)}
              onDataChanged={() => {
                if (access.role) void refreshOverview(access.role);
              }}
            />
          )}

          {section === 'articles' && !historyRouteArticleId && (
            <InfoCmsArticlesPage
              access={access}
              currentUid={user.uid}
              initialArticleId={articleRouteId}
              onRouteChange={(nextId) => changeSection('articles', nextId ?? null)}
              onOpenHistory={(articleId) => changeSection('articles', null, null, null, articleId)}
              onDataChanged={() => {
                if (access.role) void refreshOverview(access.role);
              }}
            />
          )}

          {/* CONTENT REVIEWS & APPROVALS (PHASE 3.4) */}
          {section === 'reviews' && (
            <InfoCmsReviewsPage
              role={access.role}
              capabilities={access.capabilities}
              currentUid={user.uid}
              initialArticleId={reviewRouteArticleId}
              onNavigateReview={(nextId) => changeSection('reviews', null, null, nextId ?? null)}
              onOpenArticle={(articleId) => changeSection('articles', articleId)}
              onOpenHistory={(articleId) => changeSection('articles', null, null, null, articleId)}
              onDataChanged={() => {
                if (access.role) void refreshOverview(access.role);
              }}
            />
          )}

          {/* OFFICIAL SOURCES (PHASE 3.3) */}
          {section === 'sources' && (
            <InfoCmsSourcesPage
              role={access.role}
              capabilities={access.capabilities}
              currentUid={user.uid}
              initialSourceId={sourceRouteId}
              onNavigateSource={(nextSourceId) => changeSection('sources', null, nextSourceId ?? null)}
              onOpenArticle={(articleId) => changeSection('articles', articleId)}
            />
          )}

          {/* REVIEW REMINDERS & TASKS (PHASE 3.6) */}
          {section === 'reminders' && (
            <InfoCmsRemindersPage
              role={access.role}
              capabilities={access.capabilities}
              currentUid={user?.uid ?? ''}
              onOpenArticle={(articleId) => changeSection('articles', articleId)}
              onOpenReview={(articleId) => changeSection('reviews', null, null, articleId)}
              onOpenSource={(sourceId) => changeSection('sources', null, sourceId)}
            />
          )}

          {/* BROKEN-LINK MONITOR (PHASE 3.6) */}
          {section === 'link-monitor' && (
            <InfoCmsLinkMonitorPage
              role={access.role}
              capabilities={access.capabilities}
              onOpenSource={(sourceId) => changeSection('sources', null, sourceId)}
            />
          )}

          {/* AUDIT LOGS (PHASE 3.5 — also serves legacy #activity alias) */}
          {(section === 'audit-logs' || section === 'activity') && (
            <InfoCmsAuditLogsPage
              role={access.role}
              capabilities={access.capabilities}
              onOpenArticleHistory={(articleId) =>
                changeSection('articles', null, null, null, articleId)
              }
            />
          )}

          {/* CATEGORIES */}
          {section === 'categories' && (
            <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">
                    Content Categories
                  </h2>
                  <p className="text-xs text-ink-muted mt-1">
                    All 12 official Traveller Information Centre categories supported by Phase 3.
                  </p>
                </div>
                {loadingCategories && (
                  <Loader2 className="w-4 h-4 animate-spin text-burgundy" aria-hidden="true" />
                )}
              </div>
              {categoryNotice && (
                <div className="rounded-lg bg-cream-warm border border-line px-3.5 py-2 text-xs text-burgundy flex items-center justify-between gap-2">
                  <span>{categoryNotice}</span>
                  <button
                    type="button"
                    onClick={() => setCategoryNotice(null)}
                    aria-label="Dismiss category notice"
                    className="cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {CMS_CATEGORIES_TAXONOMY.map((cat) => {
                  const stored = categories.find((c) => c.slug === cat.slug);
                  const isActive = stored ? stored.active : true;
                  return (
                    <div
                      key={cat.slug}
                      className="rounded-xl border border-line bg-cream p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-burgundy">{cat.name}</h3>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-ink-muted">
                            {stored ? (stored.active ? 'Active (DB)' : 'Inactive') : 'Taxonomy Ready'}
                          </span>
                          {access.capabilities.canManageCategories && (
                            <button
                              type="button"
                              disabled={categoryBusySlug === cat.slug}
                              onClick={async () => {
                                setCategoryBusySlug(cat.slug);
                                setCategoryNotice(null);
                                const res = await updateCmsCategory(cat.slug, {
                                  active: !isActive,
                                });
                                setCategoryBusySlug(null);
                                if (!res.ok) {
                                  setCategoryNotice(res.message);
                                  return;
                                }
                                setCategoryNotice(
                                  `${cat.name} marked ${res.data.active ? 'active' : 'inactive'}.`
                                );
                                await refreshCategories();
                              }}
                              className="min-h-[28px] px-2 rounded border border-line text-[11px] font-medium text-burgundy hover:bg-cream-warm cursor-pointer disabled:opacity-50"
                            >
                              {categoryBusySlug === cat.slug
                                ? '…'
                                : isActive
                                  ? 'Set Inactive'
                                  : 'Activate'}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-ink-muted leading-relaxed">{cat.description}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* ACCESS & ROLES */}
          {section === 'roles' && (
            <div className="space-y-6">
              <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">
                    Your Active Permissions
                  </h2>
                  <p className="text-xs text-ink-muted mt-1">
                    Resolved from{' '}
                    <strong>
                      {access.source === 'backend_api'
                        ? 'Authoritative Backend API'
                        : 'Firestore Security Rules'}
                    </strong>{' '}
                    · Role: <strong className="text-ink">{ROLE_LABELS[access.role] ?? access.role}</strong>
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-line text-ink-muted">
                        <th className="py-2 pr-3 font-medium">Capability</th>
                        <th className="py-2 pr-3 font-medium">Scope</th>
                        <th className="py-2 font-medium text-right">Access</th>
                      </tr>
                    </thead>
                    <tbody>
                      {CAPABILITY_ROWS.map((row) => {
                        const allowed = access.capabilities[row.key];
                        return (
                          <tr key={row.key} className="border-b border-line/60 last:border-b-0">
                            <td className="py-2.5 pr-3 font-medium text-ink">{row.label}</td>
                            <td className="py-2.5 pr-3 text-ink-muted">{row.description}</td>
                            <td className="py-2.5 text-right font-semibold whitespace-nowrap">
                              {allowed ? (
                                <span className="text-burgundy">Allowed</span>
                              ) : (
                                <span className="text-ink-muted">Denied</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {access.capabilities.canManageRoles && (
                <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-editorial text-2xl font-medium text-burgundy">
                        Administrator Role Governance
                      </h2>
                      <p className="text-xs text-ink-muted mt-1">
                        Super Admin only. All role changes are validated on the backend and logged
                        permanently.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshAdmins()}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
                    >
                      Refresh List
                    </button>
                  </div>

                  {roleNotice && (
                    <div className="rounded-lg bg-cream-warm border border-burgundy/30 px-4 py-2.5 text-xs text-burgundy">
                      {roleNotice}
                    </div>
                  )}
                  {roleError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-800">
                      {roleError}
                    </div>
                  )}

                  {loadingAdmins ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-ink-muted">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Loading accounts…
                    </div>
                  ) : !adminsApiAvailable ? (
                    <p className="text-xs text-ink-muted leading-relaxed rounded-xl border border-dashed border-line p-4">
                      {adminsMessage ??
                        'Server-side role management API is unavailable in this preview environment.'}
                    </p>
                  ) : adminUsers.length === 0 ? (
                    <p className="text-sm text-ink-muted py-6 text-center">
                      No editorial or admin accounts returned.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <label className="block text-xs text-ink-muted">
                        Audit reason for role update (required, min 5 characters)
                        <input
                          type="text"
                          value={roleReason}
                          onChange={(e) => setRoleReason(e.target.value)}
                          placeholder="e.g., Assigned quarterly policy review responsibility"
                          className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
                        />
                      </label>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-line text-ink-muted">
                              <th className="py-2 pr-3 font-medium">Name</th>
                              <th className="py-2 pr-3 font-medium">Email</th>
                              <th className="py-2 pr-3 font-medium">Current Role</th>
                              <th className="py-2 font-medium">Update</th>
                            </tr>
                          </thead>
                          <tbody>
                            {adminUsers.map((acct) => (
                              <tr key={acct.uid} className="border-b border-line/60 last:border-b-0">
                                <td className="py-3 pr-3 font-medium text-ink">{acct.displayName}</td>
                                <td className="py-3 pr-3 text-ink-muted">{acct.email}</td>
                                <td className="py-3 pr-3 text-burgundy font-medium">
                                  {ROLE_LABELS[acct.role] ?? acct.role}
                                </td>
                                <td className="py-3 flex items-center gap-2">
                                  <select
                                    aria-label={`Select role for ${acct.displayName}`}
                                    value={roleDrafts[acct.uid] ?? acct.role}
                                    onChange={(e) =>
                                      setRoleDrafts((prev) => ({
                                        ...prev,
                                        [acct.uid]: e.target.value as UserRole,
                                      }))
                                    }
                                    className="min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
                                  >
                                    {USER_ROLES.map((r) => (
                                      <option key={r} value={r}>
                                        {ROLE_LABELS[r] ?? r}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={
                                      roleBusyUid === acct.uid ||
                                      (roleDrafts[acct.uid] ?? acct.role) === acct.role
                                    }
                                    onClick={() => void handleSaveRole(acct)}
                                    className="min-h-[36px] px-3 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep disabled:opacity-50 cursor-pointer"
                                  >
                                    {roleBusyUid === acct.uid ? 'Saving…' : 'Apply'}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* EXISTING LEGACY GUIDES BRIDGE */}
          {section === 'legacy' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-cream-warm border border-line px-4 py-3 text-xs text-ink-muted leading-relaxed">
                This embedded manager preserves full continuity with the existing{' '}
                <code>visaContent</code> and <code>customsContent</code> collections while the Phase
                3 article editor (3.2) and review workflow (3.4) are rolled out incrementally.
              </div>
              <InfoCenterAdminPanel
                showDashboardLink={false}
                onDataChanged={() => {
                  if (access.role) void refreshOverview(access.role);
                }}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
