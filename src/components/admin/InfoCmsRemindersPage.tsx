import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  Filter,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import {
  assignCmsMaintenanceTask,
  completeCmsMaintenanceTask,
  createCmsMaintenanceTask,
  exportCmsMaintenanceReport,
  listCmsMaintenanceTasks,
  listCmsReminders,
  loadCmsMaintenancePolicy,
  loadCmsRemindersOverview,
  runCmsReminderSweep,
  updateCmsArticleReminderSchedule,
  updateCmsMaintenancePolicy,
  updateCmsMaintenanceTask,
} from '@/src/lib/infoCmsApi';
import {
  CMS_MAINTENANCE_REVIEW_STATUSES,
  CMS_REPORT_TYPES,
  CMS_REVIEW_FREQUENCIES,
  CMS_REVIEW_PRIORITIES,
  CMS_TASK_STATUSES,
  CMS_VERIFICATION_OUTCOMES,
  type CmsMaintenancePolicy,
  type CmsMaintenanceReviewStatus,
  type CmsReminderItem,
  type CmsRemindersOverview,
  type CmsReportType,
  type CmsReviewFrequency,
  type CmsReviewPriority,
  type CmsTaskStatus,
  type CmsVerificationOutcome,
  type InformationMaintenanceTaskRecord,
} from '@/shared/types/infoCms';
import type { CmsCapabilities, UserRole } from '@/shared/rbac/roles';

interface InfoCmsRemindersPageProps {
  role: UserRole;
  capabilities: CmsCapabilities;
  currentUid: string;
  onOpenArticle: (articleId: string) => void;
  onOpenReview: (articleId: string) => void;
  onOpenSource: (sourceId: string) => void;
}

const REVIEW_STATUS_BADGES: Record<CmsMaintenanceReviewStatus, string> = {
  up_to_date: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  due_soon: 'bg-amber-50 text-amber-800 border-amber-200',
  due_today: 'bg-orange-50 text-orange-800 border-orange-200',
  overdue: 'bg-red-50 text-red-800 border-red-200',
  needs_verification: 'bg-burgundy/10 text-burgundy border-burgundy/20',
  under_review: 'bg-sky-50 text-sky-800 border-sky-200',
};

const TASK_STATUS_BADGES: Record<CmsTaskStatus, string> = {
  open: 'bg-amber-50 text-amber-800 border-amber-200',
  assigned: 'bg-sky-50 text-sky-800 border-sky-200',
  in_progress: 'bg-burgundy/10 text-burgundy border-burgundy/20',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-stone-100 text-stone-600 border-stone-300',
};

const REPORT_LABELS: Record<CmsReportType, string> = {
  upcoming_reviews: 'Upcoming Content Reviews',
  overdue_reviews: 'Overdue Content Reviews',
  source_verification: 'Source Verification Status',
  broken_links: 'Broken-Link Report',
  unassigned_tasks: 'Unassigned Review Tasks',
  completed_reviews: 'Completed Review History',
};

function labelize(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function triggerCsvDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function InfoCmsRemindersPage({
  role,
  capabilities,
  onOpenArticle,
  onOpenReview,
  onOpenSource,
}: InfoCmsRemindersPageProps) {
  const [tab, setTab] = useState<'reminders' | 'timeline' | 'tasks' | 'reports'>('reminders');
  const [overview, setOverview] = useState<CmsRemindersOverview | null>(null);
  const [reminders, setReminders] = useState<CmsReminderItem[]>([]);
  const [tasks, setTasks] = useState<InformationMaintenanceTaskRecord[]>([]);
  const [policy, setPolicy] = useState<CmsMaintenancePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [recordTypeFilter, setRecordTypeFilter] = useState<'' | 'article' | 'source'>('');
  const [statusFilter, setStatusFilter] = useState<'' | CmsMaintenanceReviewStatus>('');
  const [priorityFilter, setPriorityFilter] = useState<'' | CmsReviewPriority>('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [taskStatusFilter, setTaskStatusFilter] = useState<'' | CmsTaskStatus>('');

  // Schedule editor modal
  const [scheduleTarget, setScheduleTarget] = useState<CmsReminderItem | null>(null);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleFreq, setScheduleFreq] = useState<CmsReviewFrequency>('quarterly');
  const [scheduleReason, setScheduleReason] = useState('');

  // Task action modals
  const [assignTarget, setAssignTarget] = useState<InformationMaintenanceTaskRecord | null>(null);
  const [assignUid, setAssignUid] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [completeTarget, setCompleteTarget] = useState<InformationMaintenanceTaskRecord | null>(null);
  const [completeOutcome, setCompleteOutcome] = useState<CmsVerificationOutcome>('verified_accurate');
  const [completeNotes, setCompleteNotes] = useState('');

  // Policy draft
  const [intervalsText, setIntervalsText] = useState('30, 14, 7, 0');
  const [overdueRepeat, setOverdueRepeat] = useState(7);
  const [escalationDays, setEscalationDays] = useState(14);
  const [policyTimezone, setPolicyTimezone] = useState('Asia/Kolkata');

  const canRunSweep = role === 'admin' || role === 'super_admin';
  const canExport = role === 'admin' || role === 'super_admin' || role === 'read_only_admin';

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [ovRes, remRes, taskRes, polRes] = await Promise.all([
      loadCmsRemindersOverview(),
      listCmsReminders({
        q: searchQ || undefined,
        recordType: recordTypeFilter || undefined,
        reviewStatus: statusFilter || undefined,
        priority: priorityFilter || undefined,
        unassignedOnly: unassignedOnly || undefined,
        limit: 50,
      }),
      listCmsMaintenanceTasks({
        status: taskStatusFilter || undefined,
        limit: 50,
      }),
      loadCmsMaintenancePolicy(),
    ]);

    if (ovRes.ok) setOverview(ovRes.data);
    else setError(ovRes.message);

    if (remRes.ok) setReminders(remRes.data.items);
    if (taskRes.ok) setTasks(taskRes.data.items);
    if (polRes.ok) {
      setPolicy(polRes.data);
      setIntervalsText(polRes.data.upcomingReminderIntervalsDays.join(', '));
      setOverdueRepeat(polRes.data.overdueRepeatDays);
      setEscalationDays(polRes.data.escalationOverdueDays);
      setPolicyTimezone(polRes.data.timezone);
    }
    setLoading(false);
  }, [priorityFilter, recordTypeFilter, searchQ, statusFilter, taskStatusFilter, unassignedOnly]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRunSweep = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    const res = await runCmsReminderSweep();
    if (res.ok) {
      setNotice(res.data.summary);
      await loadAll();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleCreateTask = async (item: CmsReminderItem) => {
    setBusy(true);
    setNotice(null);
    setError(null);
    const res = await createCmsMaintenanceTask({
      recordType: item.recordType,
      recordId: item.id,
      taskType: item.reviewStatus === 'overdue' ? 'overdue_review' : 'scheduled_review',
      priority: item.priority,
      assignedReviewerUid: item.assignedReviewerUid ?? null,
      dueDate: item.nextReviewDate ?? null,
    });
    if (res.ok) {
      setNotice(`Created maintenance task for "${item.title}".`);
      await loadAll();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleSaveSchedule = async () => {
    if (!scheduleTarget) return;
    if (scheduleTarget.recordType !== 'article') {
      setError('Source review schedules are updated directly in the Official Source Registry.');
      return;
    }
    if (!scheduleDate || scheduleReason.trim().length < 5) {
      setError('Provide a valid next review date and a brief reason (min 5 characters).');
      return;
    }
    setBusy(true);
    const res = await updateCmsArticleReminderSchedule(scheduleTarget.id, {
      nextReviewDate: scheduleDate,
      reviewFrequency: scheduleFreq,
      reason: scheduleReason.trim(),
    });
    if (res.ok) {
      setNotice(
        `Review schedule updated to ${scheduleDate}. Verification status remains unchanged until a full review is completed.`
      );
      setScheduleTarget(null);
      await loadAll();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleAssignSubmit = async () => {
    if (!assignTarget || !assignUid.trim()) return;
    setBusy(true);
    const res = await assignCmsMaintenanceTask(assignTarget.id, {
      assignedReviewerUid: assignUid.trim(),
      note: assignNote.trim() || undefined,
      expectedLockVersion: assignTarget.lockVersion,
    });
    if (res.ok) {
      setNotice(`Task assigned to ${assignUid.trim()}.`);
      setAssignTarget(null);
      setAssignUid('');
      setAssignNote('');
      await loadAll();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleCompleteSubmit = async () => {
    if (!completeTarget) return;
    if (completeNotes.trim().length < 10) {
      setError('Please record outcome notes (at least 10 characters) before completing a review task.');
      return;
    }
    setBusy(true);
    const res = await completeCmsMaintenanceTask(completeTarget.id, {
      verificationOutcome: completeOutcome,
      outcomeNotes: completeNotes.trim(),
      expectedLockVersion: completeTarget.lockVersion,
    });
    if (res.ok) {
      setNotice(`Completed task with outcome "${labelize(completeOutcome)}".`);
      setCompleteTarget(null);
      setCompleteNotes('');
      await loadAll();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleSavePolicy = async () => {
    const parsedIntervals = intervalsText
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 180);
    if (parsedIntervals.length === 0) {
      setError('Enter at least one valid reminder interval in days (e.g., 30, 14, 7, 0).');
      return;
    }
    setBusy(true);
    const res = await updateCmsMaintenancePolicy({
      timezone: policyTimezone.trim() || 'Asia/Kolkata',
      upcomingReminderIntervalsDays: parsedIntervals,
      overdueRepeatDays: overdueRepeat,
      escalationOverdueDays: escalationDays,
    });
    if (res.ok) {
      setPolicy(res.data);
      setNotice('Maintenance reminder intervals updated.');
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleExport = async (reportType: CmsReportType) => {
    setBusy(true);
    setError(null);
    const res = await exportCmsMaintenanceReport(reportType);
    if (res.ok) {
      triggerCsvDownload(res.filename, res.content);
      setNotice(`Downloaded ${REPORT_LABELS[reportType]} CSV.`);
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-burgundy">Review Reminders & Maintenance</h2>
          <p className="text-sm text-ink-muted mt-1">
            Track scheduled verification dates, overdue guidance, review tasks, and CSV reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading || busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-line bg-white hover:bg-cream-warm text-ink"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canRunSweep && (
            <button
              type="button"
              onClick={() => void handleRunSweep()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-burgundy text-cream hover:bg-burgundy/90 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Run Reminder Sweep
            </button>
          )}
        </div>
      </div>

      {/* Honest Scheduler Deployment Banner */}
      {overview && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                Scheduler status:{' '}
                {overview.scheduler.secretConfigured
                  ? 'External trigger configured (awaiting cron hookup)'
                  : 'Manual only — automated background scheduler not running'}
              </span>
              <p className="text-amber-900/90 mt-0.5">{overview.scheduler.deploymentNote}</p>
            </div>
          </div>
          <span className="text-[11px] font-medium whitespace-nowrap text-amber-900">
            Timezone: {overview.timezone} ({overview.todayYmd})
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Upcoming Reviews', value: overview?.totalUpcoming ?? 0, tone: 'text-amber-800' },
          { label: 'Due Today', value: overview?.dueToday ?? 0, tone: 'text-orange-800' },
          { label: 'Overdue Articles', value: overview?.overdueArticles ?? 0, tone: 'text-red-800' },
          { label: 'Overdue Sources', value: overview?.overdueSources ?? 0, tone: 'text-red-800' },
          { label: 'Unassigned Tasks', value: overview?.unassignedTasks ?? 0, tone: 'text-burgundy' },
          { label: 'Completed Reviews', value: overview?.completedReviews ?? 0, tone: 'text-emerald-800' },
          { label: 'Failed Deliveries', value: overview?.failedDeliveries ?? 0, tone: 'text-terracotta-dark' },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-line bg-white p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-ink-muted">{card.label}</p>
            <p className={`font-serif text-2xl mt-1 ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-line pb-2">
        {[
          { id: 'reminders', label: 'Reminders Table', icon: Clock },
          { id: 'timeline', label: 'Timeline', icon: Calendar },
          { id: 'tasks', label: 'Review Tasks', icon: ClipboardList },
          { id: 'reports', label: 'Reports & Settings', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                active ? 'bg-burgundy text-cream' : 'text-ink-muted hover:bg-cream-warm'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Reminders Table */}
      {tab === 'reminders' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search article, source, or authority..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-line bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-line bg-white sm:w-auto"
            >
              <Filter className="w-3.5 h-3.5" />
              Filters
            </button>
          </div>

          {filtersOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-xl border border-line bg-cream-warm/40 p-3">
              <select
                value={recordTypeFilter}
                onChange={(e) => setRecordTypeFilter(e.target.value as '' | 'article' | 'source')}
                className="px-3 py-2 text-xs rounded-lg border border-line bg-white"
              >
                <option value="">All Record Types</option>
                <option value="article">Articles</option>
                <option value="source">Official Sources</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as '' | CmsMaintenanceReviewStatus)}
                className="px-3 py-2 text-xs rounded-lg border border-line bg-white"
              >
                <option value="">All Statuses</option>
                {CMS_MAINTENANCE_REVIEW_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {labelize(s)}
                  </option>
                ))}
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as '' | CmsReviewPriority)}
                className="px-3 py-2 text-xs rounded-lg border border-line bg-white"
              >
                <option value="">All Priorities</option>
                {CMS_REVIEW_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {labelize(p)}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-ink px-2">
                <input
                  type="checkbox"
                  checked={unassignedOnly}
                  onChange={(e) => setUnassignedOnly(e.target.checked)}
                />
                Unassigned only
              </label>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center text-ink-muted text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading review reminders...
            </div>
          ) : reminders.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-8 text-center text-sm text-ink-muted">
              No published articles or active sources match these filters.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-line bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-cream-warm/70 border-b border-line text-ink-muted uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-3 px-4">Title</th>
                      <th className="py-3 px-3">Type</th>
                      <th className="py-3 px-3">Last Verified</th>
                      <th className="py-3 px-3">Next Review</th>
                      <th className="py-3 px-3">Reviewer</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Priority</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {reminders.map((item) => (
                      <tr key={`${item.recordType}-${item.id}`} className="hover:bg-cream-warm/30">
                        <td className="py-3 px-4">
                          <div className="font-medium text-ink">{item.title}</div>
                          {item.flaggedForReview && (
                            <div className="text-[11px] text-red-700 inline-flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3" /> Flagged for human review
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 capitalize text-ink-muted">{item.recordType}</td>
                        <td className="py-3 px-3 text-ink-muted">{item.lastVerifiedDate?.slice(0, 10) ?? '—'}</td>
                        <td className="py-3 px-3 font-medium text-ink">
                          {item.nextReviewDate?.slice(0, 10) ?? 'Unset'}
                        </td>
                        <td className="py-3 px-3 text-ink-muted">
                          {item.assignedReviewerUid ?? <span className="text-red-700">Unassigned</span>}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-medium ${REVIEW_STATUS_BADGES[item.reviewStatus]}`}
                          >
                            {labelize(item.reviewStatus)}
                          </span>
                        </td>
                        <td className="py-3 px-3 capitalize text-ink-muted">{item.priority}</td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              item.recordType === 'article' ? onOpenArticle(item.id) : onOpenSource(item.id)
                            }
                            className="px-2 py-1 rounded border border-line hover:bg-cream-warm text-[11px]"
                          >
                            Open
                          </button>
                          {item.recordType === 'article' && (
                            <button
                              type="button"
                              onClick={() => onOpenReview(item.id)}
                              className="px-2 py-1 rounded border border-line hover:bg-cream-warm text-[11px]"
                            >
                              Review
                            </button>
                          )}
                          {capabilities.canReview && item.recordType === 'article' && (
                            <button
                              type="button"
                              onClick={() => {
                                setScheduleTarget(item);
                                setScheduleDate(item.nextReviewDate?.slice(0, 10) ?? '');
                                setScheduleFreq(item.reviewFrequency);
                                setScheduleReason('');
                              }}
                              className="px-2 py-1 rounded border border-line hover:bg-cream-warm text-[11px]"
                            >
                              Schedule
                            </button>
                          )}
                          {capabilities.canReview && !item.activeTaskId && (
                            <button
                              type="button"
                              onClick={() => void handleCreateTask(item)}
                              disabled={busy}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-burgundy text-cream text-[11px]"
                            >
                              <Plus className="w-3 h-3" /> Task
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {reminders.map((item) => (
                  <div
                    key={`m-${item.recordType}-${item.id}`}
                    className="rounded-xl border border-line bg-white p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                          {item.recordType} · {item.priority}
                        </p>
                        <h3 className="font-medium text-ink text-sm">{item.title}</h3>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] shrink-0 ${REVIEW_STATUS_BADGES[item.reviewStatus]}`}
                      >
                        {labelize(item.reviewStatus)}
                      </span>
                    </div>
                    <div className="text-xs text-ink-muted grid grid-cols-2 gap-1">
                      <span>Verified: {item.lastVerifiedDate?.slice(0, 10) ?? '—'}</span>
                      <span>Due: {item.nextReviewDate?.slice(0, 10) ?? 'Unset'}</span>
                      <span className="col-span-2">
                        Reviewer: {item.assignedReviewerUid ?? 'Unassigned'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          item.recordType === 'article' ? onOpenArticle(item.id) : onOpenSource(item.id)
                        }
                        className="px-3 py-1.5 rounded-lg border border-line text-xs"
                      >
                        Open <ExternalLink className="w-3 h-3 inline ml-0.5" />
                      </button>
                      {capabilities.canReview && !item.activeTaskId && (
                        <button
                          type="button"
                          onClick={() => void handleCreateTask(item)}
                          className="px-3 py-1.5 rounded-lg bg-burgundy text-cream text-xs"
                        >
                          Create Task
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: Timeline */}
      {tab === 'timeline' && (
        <div className="space-y-3">
          {reminders
            .slice()
            .sort((a, b) => (a.nextReviewDate ?? '9999').localeCompare(b.nextReviewDate ?? '9999'))
            .map((item) => (
              <div
                key={`tl-${item.recordType}-${item.id}`}
                className="rounded-xl border border-line bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3">
                  <div className="px-2.5 py-1.5 rounded-lg bg-cream-warm text-burgundy text-xs font-mono shrink-0">
                    {item.nextReviewDate?.slice(0, 10) ?? 'Unset'}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-ink">{item.title}</p>
                    <p className="text-xs text-ink-muted">
                      {labelize(item.recordType)} · {item.authorityName ?? item.category}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex px-2.5 py-1 rounded border text-xs self-start sm:self-center ${REVIEW_STATUS_BADGES[item.reviewStatus]}`}
                >
                  {labelize(item.reviewStatus)}
                </span>
              </div>
            ))}
        </div>
      )}

      {/* TAB 3: Review Tasks */}
      {tab === 'tasks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select
              value={taskStatusFilter}
              onChange={(e) => setTaskStatusFilter(e.target.value as '' | CmsTaskStatus)}
              className="px-3 py-2 text-xs rounded-lg border border-line bg-white"
            >
              <option value="">All Task Statuses</option>
              {CMS_TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {labelize(s)}
                </option>
              ))}
            </select>
          </div>
          {tasks.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-8 text-center text-sm text-ink-muted">
              No maintenance review tasks recorded yet. Create tasks from due articles or sources in the Reminders Table.
            </div>
          ) : (
            <div className="space-y-3">
              {tasks.map((task) => (
                <div key={task.id} className="rounded-xl border border-line bg-white p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                        {labelize(task.taskType)} · {task.recordType} · Priority: {task.priority}
                      </p>
                      <h3 className="font-medium text-ink">{task.recordTitle}</h3>
                    </div>
                    <span
                      className={`inline-flex px-2.5 py-1 rounded border text-xs self-start ${TASK_STATUS_BADGES[task.status]}`}
                    >
                      {labelize(task.status)}
                    </span>
                  </div>
                  <div className="text-xs text-ink-muted flex flex-wrap gap-x-4 gap-y-1">
                    <span>Assignee: {task.assignedReviewerUid ?? 'Unassigned'}</span>
                    <span>Due: {task.dueDate?.slice(0, 10) ?? '—'}</span>
                    {task.verificationOutcome && (
                      <span className="text-emerald-800 font-medium">
                        Outcome: {labelize(task.verificationOutcome)}
                      </span>
                    )}
                  </div>
                  {task.status !== 'completed' && task.status !== 'cancelled' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {capabilities.canApprove && (
                        <button
                          type="button"
                          onClick={() => {
                            setAssignTarget(task);
                            setAssignUid(task.assignedReviewerUid ?? '');
                            setAssignNote('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-line text-xs hover:bg-cream-warm"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          {task.assignedReviewerUid ? 'Reassign' : 'Assign'}
                        </button>
                      )}
                      {capabilities.canReview && task.status !== 'in_progress' && (
                        <button
                          type="button"
                          onClick={() =>
                            void updateCmsMaintenanceTask(task.id, {
                              status: 'in_progress',
                              expectedLockVersion: task.lockVersion,
                            }).then(() => loadAll())
                          }
                          className="px-3 py-1.5 rounded-lg border border-line text-xs hover:bg-cream-warm"
                        >
                          Start Progress
                        </button>
                      )}
                      {capabilities.canReview && (
                        <button
                          type="button"
                          onClick={() => {
                            setCompleteTarget(task);
                            setCompleteOutcome('verified_accurate');
                            setCompleteNotes('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-burgundy text-cream text-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Complete Review
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Reports & Settings */}
      {tab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-line bg-white p-5 space-y-4">
            <h3 className="font-serif text-lg text-burgundy">Downloadable Administrative Reports (CSV)</h3>
            <p className="text-xs text-ink-muted">
              Bounded exports (max 250 rows) restricted to Admins, Super Admins, and Read-Only Admins. All exports are recorded in the audit log and formula-safe.
            </p>
            <div className="space-y-2">
              {CMS_REPORT_TYPES.map((rt) => (
                <div
                  key={rt}
                  className="flex items-center justify-between rounded-lg border border-line px-3.5 py-2.5"
                >
                  <span className="text-sm text-ink">{REPORT_LABELS[rt]}</span>
                  <button
                    type="button"
                    disabled={!canExport || busy}
                    onClick={() => void handleExport(rt)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-burgundy text-burgundy text-xs hover:bg-burgundy hover:text-cream disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-white p-5 space-y-4">
            <h3 className="font-serif text-lg text-burgundy">Configurable Reminder Intervals</h3>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-medium text-ink">Server Timezone (IANA)</span>
                <input
                  type="text"
                  value={policyTimezone}
                  onChange={(e) => setPolicyTimezone(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-line"
                />
              </label>
              <label className="block">
                <span className="font-medium text-ink">Reminder Intervals (days before due, comma-separated)</span>
                <input
                  type="text"
                  value={intervalsText}
                  onChange={(e) => setIntervalsText(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-line"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-medium text-ink">Overdue Repeat (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={overdueRepeat}
                    onChange={(e) => setOverdueRepeat(Number(e.target.value) || 7)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-line"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-ink">Escalate to Super Admin (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={escalationDays}
                    onChange={(e) => setEscalationDays(Number(e.target.value) || 14)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-line"
                  />
                </label>
              </div>
              {policy?.updatedAt && (
                <p className="text-[11px] text-ink-muted">Last updated: {policy.updatedAt.slice(0, 10)}</p>
              )}
              {canRunSweep && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSavePolicy()}
                  className="px-4 py-2 rounded-lg bg-burgundy text-cream font-medium hover:bg-burgundy/90 disabled:opacity-50"
                >
                  Save Reminder Policy
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Schedule Modal */}
      {scheduleTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-line">
            <h3 className="font-serif text-xl text-burgundy">Change Review Schedule</h3>
            <p className="text-xs text-ink-muted">
              Updating the next review date does <strong>not</strong> mark "{scheduleTarget.title}" verified.
            </p>
            <input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <select
              value={scheduleFreq}
              onChange={(e) => setScheduleFreq(e.target.value as CmsReviewFrequency)}
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            >
              {CMS_REVIEW_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {labelize(f)}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={scheduleReason}
              onChange={(e) => setScheduleReason(e.target.value)}
              placeholder="Reason for adjusting schedule (min 5 chars)"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setScheduleTarget(null)}
                className="px-3 py-2 text-xs rounded-lg border border-line"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSchedule()}
                className="px-4 py-2 text-xs rounded-lg bg-burgundy text-cream"
              >
                Save Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Task Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-line">
            <h3 className="font-serif text-xl text-burgundy">Assign Review Task</h3>
            <p className="text-xs text-ink-muted">{assignTarget.recordTitle}</p>
            <input
              type="text"
              value={assignUid}
              onChange={(e) => setAssignUid(e.target.value)}
              placeholder="Reviewer or Admin UID"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <textarea
              rows={2}
              value={assignNote}
              onChange={(e) => setAssignNote(e.target.value)}
              placeholder="Optional assignment note"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="px-3 py-2 text-xs rounded-lg border border-line"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleAssignSubmit()}
                className="px-4 py-2 text-xs rounded-lg bg-burgundy text-cream"
              >
                Confirm Assignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete Task Modal */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-line">
            <h3 className="font-serif text-xl text-burgundy">Complete Review Task</h3>
            <p className="text-xs text-ink-muted">
              A documented verification outcome is required before closing "{completeTarget.recordTitle}".
            </p>
            <select
              value={completeOutcome}
              onChange={(e) => setCompleteOutcome(e.target.value as CmsVerificationOutcome)}
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            >
              {CMS_VERIFICATION_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {labelize(o)}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              value={completeNotes}
              onChange={(e) => setCompleteNotes(e.target.value)}
              placeholder="Verification outcome notes (minimum 10 characters)"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="px-3 py-2 text-xs rounded-lg border border-line"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleCompleteSubmit()}
                className="px-4 py-2 text-xs rounded-lg bg-burgundy text-cream"
              >
                Mark Complete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
