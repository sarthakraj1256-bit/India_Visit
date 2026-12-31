import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import {
  exportCmsMaintenanceReport,
  getCmsLinkCheckHistory,
  investigateCmsLinkIssue,
  listCmsLinkMonitorItems,
  loadCmsLinkMonitorOverview,
  resolveCmsLinkIssue,
  runCmsLinkMonitorSweep,
  triggerCmsLinkCheck,
} from '@/src/lib/infoCmsApi';
import {
  CMS_CATEGORIES_TAXONOMY,
  CMS_LINK_CHECK_OUTCOMES,
  CMS_SOURCE_AUTHORITIES,
  type CmsCategorySlug,
  type CmsLinkCheckOutcome,
  type CmsLinkMonitorItem,
  type CmsLinkMonitorOverview,
  type InformationLinkCheckRecord,
} from '@/shared/types/infoCms';
import { normalizeHttpsUrl } from '@/shared/utils/richText';
import type { CmsCapabilities, UserRole } from '@/shared/rbac/roles';

interface InfoCmsLinkMonitorPageProps {
  role: UserRole;
  capabilities: CmsCapabilities;
  onOpenSource: (sourceId: string) => void;
}

const OUTCOME_BADGES: Record<CmsLinkCheckOutcome, string> = {
  reachable: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  redirected: 'bg-amber-50 text-amber-800 border-amber-200',
  timeout: 'bg-orange-50 text-orange-800 border-orange-200',
  connection_failed: 'bg-red-50 text-red-800 border-red-200',
  access_restricted: 'bg-amber-50 text-amber-900 border-amber-300',
  invalid_url: 'bg-red-50 text-red-900 border-red-300',
  needs_manual_verification: 'bg-burgundy/10 text-burgundy border-burgundy/20',
};

function labelize(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function downloadCsv(filename: string, content: string) {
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

export function InfoCmsLinkMonitorPage({
  role,
  capabilities,
  onOpenSource,
}: InfoCmsLinkMonitorPageProps) {
  const [overview, setOverview] = useState<CmsLinkMonitorOverview | null>(null);
  const [items, setItems] = useState<CmsLinkMonitorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [authorityFilter, setAuthorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'' | CmsCategorySlug>('');
  const [outcomeFilter, setOutcomeFilter] = useState<'' | CmsLinkCheckOutcome>('');
  const [dateFrom, setDateFrom] = useState('');
  const [repeatedOnly, setRepeatedOnly] = useState(false);

  // History / Investigation / Resolve modals
  const [historySource, setHistorySource] = useState<CmsLinkMonitorItem | null>(null);
  const [historyRows, setHistoryRows] = useState<InformationLinkCheckRecord[]>([]);
  const [investigateTarget, setInvestigateTarget] = useState<CmsLinkMonitorItem | null>(null);
  const [investigateUid, setInvestigateUid] = useState('');
  const [investigateNote, setInvestigateNote] = useState('');
  const [resolveTarget, setResolveTarget] = useState<CmsLinkMonitorItem | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [clearFlags, setClearFlags] = useState(true);

  const canExport = role === 'admin' || role === 'super_admin' || role === 'read_only_admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [ovRes, listRes] = await Promise.all([
      loadCmsLinkMonitorOverview(),
      listCmsLinkMonitorItems({
        q: searchQ || undefined,
        authorityName: authorityFilter || undefined,
        category: categoryFilter || undefined,
        checkOutcome: outcomeFilter || undefined,
        dateFrom: dateFrom || undefined,
        repeatedOnly: repeatedOnly || undefined,
        limit: 50,
      }),
    ]);
    if (ovRes.ok) setOverview(ovRes.data);
    else setError(ovRes.message);
    if (listRes.ok) setItems(listRes.data.items);
    setLoading(false);
  }, [authorityFilter, categoryFilter, dateFrom, outcomeFilter, repeatedOnly, searchQ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCheckOne = async (source: CmsLinkMonitorItem) => {
    setBusy(true);
    setNotice(null);
    setError(null);
    const res = await triggerCmsLinkCheck(source.sourceId);
    if (res.ok) {
      setNotice(
        `Checked "${source.resourceTitle}": ${labelize(res.data.check.outcome)}${
          res.data.flaggedArticles > 0
            ? ` (${res.data.flaggedArticles} article(s) flagged for review — none unpublished)`
            : ''
        }.`
      );
      await loadData();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleRunSweep = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    const res = await runCmsLinkMonitorSweep(false);
    if (res.ok) {
      setNotice(res.data.summary);
      await loadData();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const openHistory = async (source: CmsLinkMonitorItem) => {
    setHistorySource(source);
    setHistoryRows([]);
    const res = await getCmsLinkCheckHistory(source.sourceId);
    if (res.ok) setHistoryRows(res.data);
    else setError(res.message);
  };

  const handleInvestigateSave = async () => {
    if (!investigateTarget) return;
    setBusy(true);
    const res = await investigateCmsLinkIssue(investigateTarget.sourceId, {
      assignedAdminUid: investigateUid.trim() || null,
      note: investigateNote.trim() || undefined,
    });
    if (res.ok) {
      setNotice(`Investigation notes updated for "${investigateTarget.resourceTitle}".`);
      setInvestigateTarget(null);
      await loadData();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleResolveSave = async () => {
    if (!resolveTarget || resolveNote.trim().length < 10) {
      setError('Enter a resolution note of at least 10 characters.');
      return;
    }
    setBusy(true);
    const res = await resolveCmsLinkIssue(resolveTarget.sourceId, {
      resolutionNote: resolveNote.trim(),
      flagLinkedArticlesCleared: clearFlags,
    });
    if (res.ok) {
      setNotice(
        `Link issue marked resolved for "${resolveTarget.resourceTitle}". Official URLs are only changed through the Source Registry approval flow.`
      );
      setResolveTarget(null);
      await loadData();
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  const handleExport = async () => {
    setBusy(true);
    const res = await exportCmsMaintenanceReport('broken_links');
    if (res.ok) {
      downloadCsv(res.filename, res.content);
      setNotice('Downloaded Broken-Link Report CSV.');
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-burgundy">Official Link Monitor</h2>
          <p className="text-sm text-ink-muted mt-1">
            HTTPS-only, rate-limited reachability checks for registered official sources. Failed checks never auto-unpublish content.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-line bg-white hover:bg-cream-warm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {canExport && (
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-burgundy text-burgundy hover:bg-burgundy hover:text-cream"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {capabilities.canManageSources && (
            <button
              type="button"
              onClick={() => void handleRunSweep()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg bg-burgundy text-cream hover:bg-burgundy/90 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Run Controlled Sweep
            </button>
          )}
        </div>
      </div>

      {/* Safeguard Note */}
      <div className="rounded-xl border border-line bg-cream-warm/50 px-4 py-3 text-xs text-ink flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 text-burgundy shrink-0 mt-0.5" />
        <span>
          Government portals frequently block automated HEAD requests. Access-restricted, timed-out, or redirected results are flagged for manual verification rather than declaring an official link invalid.
        </span>
      </div>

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

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Monitored Sources', value: overview?.totalMonitored ?? 0, tone: 'text-ink' },
          { label: 'Reachable', value: overview?.reachable ?? 0, tone: 'text-emerald-800' },
          { label: 'Redirected', value: overview?.redirected ?? 0, tone: 'text-amber-800' },
          { label: 'Failed Checks', value: overview?.failedChecks ?? 0, tone: 'text-red-800' },
          { label: 'Manual Review', value: overview?.requiringManualReview ?? 0, tone: 'text-burgundy' },
          { label: 'Repeated Failures', value: overview?.repeatedFailures ?? 0, tone: 'text-terracotta-dark' },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-line bg-white p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-ink-muted">{card.label}</p>
            <p className={`font-serif text-2xl mt-1 ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {overview && (
        <div className="text-[11px] text-ink-muted flex flex-wrap gap-4">
          <span>Last successful check: {overview.lastSuccessfulCheck?.slice(0, 19).replace('T', ' ') ?? '—'}</span>
          <span>Last failed check: {overview.lastFailedCheck?.slice(0, 19).replace('T', ' ') ?? '—'}</span>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 rounded-xl border border-line bg-white p-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search source title, domain, or URL..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-line"
          />
        </div>
        <select
          value={authorityFilter}
          onChange={(e) => setAuthorityFilter(e.target.value)}
          className="px-2.5 py-2 text-xs rounded-lg border border-line"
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
          onChange={(e) => setCategoryFilter(e.target.value as '' | CmsCategorySlug)}
          className="px-2.5 py-2 text-xs rounded-lg border border-line"
        >
          <option value="">All Categories</option>
          {CMS_CATEGORIES_TAXONOMY.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={outcomeFilter}
          onChange={(e) => setOutcomeFilter(e.target.value as '' | CmsLinkCheckOutcome)}
          className="px-2.5 py-2 text-xs rounded-lg border border-line"
        >
          <option value="">All Check Outcomes</option>
          {CMS_LINK_CHECK_OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {labelize(o)}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Failed since date"
            className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-line"
          />
          <label className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
            <input
              type="checkbox"
              checked={repeatedOnly}
              onChange={(e) => setRepeatedOnly(e.target.checked)}
            />
            Repeated
          </label>
        </div>
      </div>

      {/* Table / Cards */}
      {loading ? (
        <div className="py-10 flex items-center justify-center text-ink-muted text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading monitored sources...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-center text-sm text-ink-muted">
          No registered official sources match these filters.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((src) => {
            const safeHref = normalizeHttpsUrl(src.officialUrl);
            return (
              <div
                key={src.sourceId}
                className="rounded-xl border border-line bg-white p-4 space-y-2.5"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] uppercase tracking-wider text-ink-muted">
                        {src.authorityName}
                      </span>
                      {src.lastCheckOutcome && (
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium ${OUTCOME_BADGES[src.lastCheckOutcome]}`}
                        >
                          {labelize(src.lastCheckOutcome)}
                        </span>
                      )}
                      {src.consecutiveFailures > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 text-[11px]">
                          <AlertTriangle className="w-3 h-3" /> {src.consecutiveFailures} consecutive failure(s)
                        </span>
                      )}
                    </div>
                    <h3 className="font-medium text-ink text-sm">{src.resourceTitle}</h3>
                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-burgundy underline break-all"
                      >
                        <Link2 className="w-3 h-3 shrink-0" />
                        {src.officialUrl}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void openHistory(src)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-line hover:bg-cream-warm"
                    >
                      <History className="w-3.5 h-3.5" /> History
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSource(src.sourceId)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-line hover:bg-cream-warm"
                    >
                      Open Source
                    </button>
                    {capabilities.canManageSources && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCheckOne(src)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg bg-burgundy text-cream disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" /> Retry Check
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInvestigateTarget(src);
                            setInvestigateUid(src.assignedAdminUid ?? '');
                            setInvestigateNote('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-line hover:bg-cream-warm"
                        >
                          <Wrench className="w-3 h-3" /> Investigate
                        </button>
                        {src.requiresManualInvestigation && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolveTarget(src);
                              setResolveNote('');
                              setClearFlags(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Resolve
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-ink-muted flex flex-wrap gap-x-4 gap-y-1">
                  <span>HTTP: {src.lastHttpStatus ?? '—'}</span>
                  <span>Response: {src.lastResponseTimeMs != null ? `${src.lastResponseTimeMs} ms` : '—'}</span>
                  <span>Checked: {src.lastCheckedDate?.slice(0, 19).replace('T', ' ') ?? 'Never'}</span>
                  <span>Linked articles: {src.linkedArticleCount}</span>
                  <span>Assigned: {src.assignedAdminUid ?? 'Unassigned'}</span>
                  {src.lastRedirectUrl && <span className="text-amber-800">Redirect: {src.lastRedirectUrl}</span>}
                </div>
                {src.lastCheckError && (
                  <p className="text-xs text-red-800 bg-red-50/70 rounded-lg px-3 py-1.5 border border-red-100">
                    {src.lastCheckError}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* History Modal */}
      {historySource && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-y-auto p-6 space-y-4 border border-line">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-serif text-xl text-burgundy">Check History</h3>
                <p className="text-xs text-ink-muted">{historySource.resourceTitle}</p>
              </div>
              <button type="button" onClick={() => setHistorySource(null)}>
                <X className="w-5 h-5 text-ink-muted" />
              </button>
            </div>
            {historyRows.length === 0 ? (
              <p className="text-sm text-ink-muted">No monitoring checks recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {historyRows.map((h) => (
                  <div key={h.id} className="rounded-lg border border-line p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded border ${OUTCOME_BADGES[h.outcome]}`}>
                        {labelize(h.outcome)}
                      </span>
                      <span className="text-ink-muted">
                        {h.checkedAt.slice(0, 19).replace('T', ' ')} · {h.triggerMode}
                      </span>
                    </div>
                    <div className="text-ink-muted">
                      HTTP: {h.httpStatus ?? '—'} · {h.responseTimeMs ?? '—'} ms · Retry #{h.retryCount}
                    </div>
                    {h.redirectUrl && <div className="text-amber-800 break-all">Redirected to: {h.redirectUrl}</div>}
                    {h.errorDetails && <div className="text-red-800">{h.errorDetails}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Investigate Modal */}
      {investigateTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-line">
            <h3 className="font-serif text-xl text-burgundy">Assign Investigation</h3>
            <p className="text-xs text-ink-muted">{investigateTarget.resourceTitle}</p>
            <input
              type="text"
              value={investigateUid}
              onChange={(e) => setInvestigateUid(e.target.value)}
              placeholder="Assigned Administrator UID"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <textarea
              rows={3}
              value={investigateNote}
              onChange={(e) => setInvestigateNote(e.target.value)}
              placeholder="Investigation notes (min 5 chars)"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setInvestigateTarget(null)} className="px-3 py-2 text-xs rounded-lg border border-line">
                Cancel
              </button>
              <button type="button" onClick={() => void handleInvestigateSave()} className="px-4 py-2 text-xs rounded-lg bg-burgundy text-cream">
                Save Investigation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Resolve Modal */}
      {resolveTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-line">
            <h3 className="font-serif text-xl text-burgundy">Resolve Link Issue</h3>
            <p className="text-xs text-ink-muted">
              Resolving clears the active monitoring alert for "{resolveTarget.resourceTitle}". It does not replace the official URL or automatically mark the source verified.
            </p>
            <textarea
              rows={3}
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder="Document how the link issue was verified/resolved (min 10 chars)"
              className="w-full px-3 py-2 rounded-lg border border-line text-sm"
            />
            <label className="inline-flex items-center gap-2 text-xs text-ink">
              <input type="checkbox" checked={clearFlags} onChange={(e) => setClearFlags(e.target.checked)} />
              Clear "flagged for human review" banner on linked articles
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResolveTarget(null)} className="px-3 py-2 text-xs rounded-lg border border-line">
                Cancel
              </button>
              <button type="button" onClick={() => void handleResolveSave()} className="px-4 py-2 text-xs rounded-lg bg-burgundy text-cream">
                Mark Resolved
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
