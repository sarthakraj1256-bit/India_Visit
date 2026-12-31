import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { exportCmsAuditLogs, listCmsAuditLogs } from '@/src/lib/infoCmsApi';
import type { CmsCapabilities, UserRole } from '@/shared/rbac/roles';
import type { InformationAuditLogRecord } from '@/shared/types/infoCms';

interface InfoCmsAuditLogsPageProps {
  role: UserRole;
  capabilities: CmsCapabilities;
  onOpenArticleHistory: (articleId: string) => void;
}

const EXPORT_ALLOWED_ROLES: ReadonlyArray<UserRole> = [
  'admin',
  'super_admin',
  'read_only_admin',
];

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 16);
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function labelize(raw?: string | null): string {
  if (!raw) return '—';
  return raw.replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function InfoCmsAuditLogsPage({
  role,
  capabilities,
  onOpenArticleHistory,
}: InfoCmsAuditLogsPageProps) {
  const canExport = capabilities.canViewAuditLogs && EXPORT_ALLOWED_ROLES.includes(role);

  const [items, setItems] = useState<InformationAuditLogRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [rulesStatus, setRulesStatus] = useState<'ready' | 'pending_deployment'>('ready');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [searchText, setSearchText] = useState('');
  const [resourceType, setResourceType] = useState<
    '' | InformationAuditLogRecord['resourceType']
  >('');
  const [outcome, setOutcome] = useState<'' | 'success' | 'denied' | 'failure'>('');
  const [actorUid, setActorUid] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [selectedEvent, setSelectedEvent] = useState<InformationAuditLogRecord | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [exportNotice, setExportNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null
  );

  const fetchLogs = useCallback(
    async (cursor?: string, append = false) => {
      if (!capabilities.canViewAuditLogs) {
        setLoading(false);
        return;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await listCmsAuditLogs({
          q: searchText || undefined,
          resourceType: resourceType || undefined,
          outcome: outcome || undefined,
          actorUid: actorUid || undefined,
          action: actionFilter || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          sortOrder: 'desc',
          limit: 25,
          cursor,
        });
        setRulesStatus(res.rulesStatus);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [capabilities.canViewAuditLogs, searchText, resourceType, outcome, actorUid, actionFilter, dateFrom, dateTo]
  );

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    setExportNotice(null);
    try {
      const res = await exportCmsAuditLogs(format, {
        q: searchText || undefined,
        resourceType: resourceType || undefined,
        outcome: outcome || undefined,
        actorUid: actorUid || undefined,
        action: actionFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      if (!res.ok) {
        setExportNotice({ kind: 'error', text: res.message });
        return;
      }
      const blob = new Blob([res.content], { type: res.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportNotice({
        kind: 'ok',
        text: `Downloaded ${res.filename} (bounded report, capped at 250 records).`,
      });
    } finally {
      setExporting(null);
    }
  };

  if (!capabilities.canViewAuditLogs) {
    return (
      <section className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-2 text-burgundy">
          <AlertTriangle className="w-5 h-5 text-terracotta" aria-hidden="true" />
          <h2 className="font-editorial text-2xl font-medium">Audit Logs Restricted</h2>
        </div>
        <p className="text-sm text-ink-muted leading-relaxed">
          Administrative audit logs are restricted to Content Reviewers, Read-only Administrators,
          Admins, and Super Admins. Ordinary Content Editors cannot browse or export system audit
          records.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta">
              Administrative Traceability · /admin/information-centre/audit-logs
            </p>
            <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
              CMS Audit Log Dashboard
            </h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Append-only server-written record of article changes, source updates, review
              decisions, publication actions, and role governance events. Sensitive credentials and
              tokens are redacted prior to storage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('csv')}
                  className="min-h-[38px] px-3.5 rounded-lg border border-line bg-cream text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {exporting === 'csv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('json')}
                  className="min-h-[38px] px-3.5 rounded-lg border border-line bg-cream text-xs font-medium text-ink hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {exporting === 'json' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Export JSON</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchLogs()}
              className="min-h-[38px] px-3.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
              exportNotice.kind === 'ok'
                ? 'bg-cream-warm border-burgundy/30 text-burgundy'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <span>{exportNotice.text}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              aria-label="Dismiss notice"
              className="cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {rulesStatus === 'pending_deployment' && (
          <div className="rounded-xl bg-cream-warm border border-terracotta/40 px-4 py-2.5 text-xs text-ink">
            Audit logs will populate here automatically once the backend API is enabled or Phase 3
            Firestore rules are deployed. No historical events are fabricated.
          </div>
        )}

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-line">
          <label className="sm:col-span-2 relative block">
            <span className="sr-only">Search audit logs</span>
            <Search
              className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search article, source, action, UID…"
              className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          </label>

          <select
            aria-label="Filter by entity type"
            value={resourceType}
            onChange={(e) =>
              setResourceType(e.target.value as '' | InformationAuditLogRecord['resourceType'])
            }
            className="min-h-[38px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
          >
            <option value="">All Entities</option>
            <option value="article">Articles</option>
            <option value="source">Official Sources</option>
            <option value="review">Reviews</option>
            <option value="version">Versions</option>
            <option value="category">Categories</option>
            <option value="role">Roles</option>
            <option value="settings">Settings &amp; Exports</option>
          </select>

          <select
            aria-label="Filter by outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as '' | 'success' | 'denied' | 'failure')}
            className="min-h-[38px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
          >
            <option value="">All Outcomes</option>
            <option value="success">Success</option>
            <option value="denied">Denied</option>
            <option value="failure">Failure</option>
          </select>

          <input
            type="text"
            aria-label="Filter by actor UID"
            value={actorUid}
            onChange={(e) => setActorUid(e.target.value)}
            placeholder="Actor UID"
            className="min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
          />

          <input
            type="text"
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Action (e.g. restore)"
            className="min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
          />

          <label className="text-[11px] text-ink-muted sm:col-span-1">
            From Date
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="mt-0.5 block w-full min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          </label>
          <label className="text-[11px] text-ink-muted sm:col-span-1">
            To Date
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="mt-0.5 block w-full min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          </label>
        </div>
      </section>

      {/* Main Split View: Timeline Table + Detail Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          className={`${selectedEvent ? 'xl:col-span-7' : 'xl:col-span-12'} rounded-2xl bg-cream-light border border-line p-5 space-y-4`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              Event Timeline
            </h3>
            <span className="text-xs text-ink-muted tabular-nums">
              Showing {items.length} record{items.length === 1 ? '' : 's'}
            </span>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin text-burgundy" aria-hidden="true" />
              <span>Loading audit events…</span>
            </div>
          ) : items.length === 0 ? (
            <p className="text-sm text-ink-muted py-10 text-center border border-dashed border-line rounded-xl">
              No audit events match the active filters.
            </p>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-line text-ink-muted">
                      <th className="py-2 pr-3 font-medium">Action / Summary</th>
                      <th className="py-2 pr-3 font-medium">Resource</th>
                      <th className="py-2 pr-3 font-medium">Actor</th>
                      <th className="py-2 pr-3 font-medium">Outcome</th>
                      <th className="py-2 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((evt) => {
                      const active = selectedEvent?.id === evt.id;
                      return (
                        <tr
                          key={evt.id}
                          onClick={() => setSelectedEvent(evt)}
                          className={`border-b border-line/60 last:border-b-0 cursor-pointer transition-colors ${
                            active ? 'bg-cream-warm' : 'hover:bg-cream'
                          }`}
                        >
                          <td className="py-3 pr-3 text-ink">
                            <p className="font-medium">{evt.summary ?? labelize(evt.action)}</p>
                            <p className="text-[11px] text-ink-muted font-mono">{evt.action}</p>
                          </td>
                          <td className="py-3 pr-3 text-ink-muted">
                            <p className="text-ink">{labelize(evt.resourceType)}</p>
                            <p className="text-[11px] truncate max-w-[180px]">
                              {evt.resourceLabel ?? evt.resourceId}
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-ink-muted">
                            <p className="text-ink">{labelize(evt.actorRole)}</p>
                            <p className="text-[11px] truncate max-w-[120px]">{evt.actorUid}</p>
                          </td>
                          <td className="py-3 pr-3 font-medium">
                            <span
                              className={
                                evt.outcome === 'denied' || evt.outcome === 'failure'
                                  ? 'text-red-800'
                                  : 'text-burgundy'
                              }
                            >
                              {labelize(evt.outcome)}
                            </span>
                          </td>
                          <td className="py-3 text-ink-muted tabular-nums whitespace-nowrap">
                            {formatDateTime(evt.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-2.5">
                {items.map((evt) => (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => setSelectedEvent(evt)}
                    className={`w-full text-left rounded-xl border p-3.5 space-y-1 text-xs cursor-pointer ${
                      selectedEvent?.id === evt.id
                        ? 'border-burgundy bg-cream-warm'
                        : 'border-line bg-cream'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-burgundy">
                        {labelize(evt.outcome)} · {labelize(evt.resourceType)}
                      </span>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {formatDateTime(evt.createdAt)}
                      </span>
                    </div>
                    <p className="font-medium text-ink">{evt.summary ?? labelize(evt.action)}</p>
                    <p className="text-[11px] text-ink-muted">
                      {labelize(evt.actorRole)} · {evt.resourceLabel ?? evt.resourceId}
                    </p>
                  </button>
                ))}
              </div>

              {hasMore && nextCursor && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void fetchLogs(nextCursor, true)}
                    className="min-h-[40px] px-5 rounded-lg border border-line bg-cream text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Load Older Events</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Inline Event Detail Panel */}
        {selectedEvent && (
          <aside className="xl:col-span-5 rounded-2xl bg-cream-light border border-line p-5 space-y-4 self-start">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Audit Event Detail</span>
                </p>
                <h3 className="font-editorial text-xl font-medium text-burgundy leading-snug">
                  {selectedEvent.summary ?? labelize(selectedEvent.action)}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close event detail"
                onClick={() => setSelectedEvent(null)}
                className="p-1 text-ink-muted hover:text-burgundy cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-ink-muted">Action</dt>
                <dd className="font-mono text-[11px] text-ink mt-0.5 break-all">{selectedEvent.action}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Outcome</dt>
                <dd className="font-semibold text-burgundy mt-0.5">{labelize(selectedEvent.outcome)}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Actor UID</dt>
                <dd className="text-ink mt-0.5 break-all">{selectedEvent.actorUid}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Role</dt>
                <dd className="text-ink mt-0.5">{labelize(selectedEvent.actorRole)}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Entity</dt>
                <dd className="text-ink mt-0.5 break-all">
                  {labelize(selectedEvent.resourceType)} · {selectedEvent.resourceId}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Entity Version</dt>
                <dd className="text-ink mt-0.5 tabular-nums">
                  {selectedEvent.entityVersion != null ? `v${selectedEvent.entityVersion}` : '—'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-ink-muted">Timestamp</dt>
                <dd className="text-ink mt-0.5">{formatDateTime(selectedEvent.createdAt)}</dd>
              </div>
              {selectedEvent.requestId && (
                <div className="col-span-2">
                  <dt className="text-ink-muted">Request ID</dt>
                  <dd className="font-mono text-[11px] text-ink mt-0.5 break-all">
                    {selectedEvent.requestId}
                  </dd>
                </div>
              )}
              {selectedEvent.reason && (
                <div className="col-span-2">
                  <dt className="text-ink-muted">Reason / Explanation</dt>
                  <dd className="text-ink mt-0.5 leading-relaxed">{selectedEvent.reason}</dd>
                </div>
              )}
            </dl>

            {selectedEvent.resourceType === 'article' && (
              <button
                type="button"
                onClick={() => onOpenArticleHistory(selectedEvent.resourceId)}
                className="min-h-[36px] px-3.5 rounded-lg border border-line bg-cream text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
              >
                View Article Version History
              </button>
            )}

            {selectedEvent.previousValues && (
              <div className="space-y-1">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Previous Values (Redacted)
                </h4>
                <pre className="rounded-lg bg-cream border border-line p-3 text-[11px] text-ink overflow-x-auto">
                  {JSON.stringify(selectedEvent.previousValues, null, 2)}
                </pre>
              </div>
            )}

            {selectedEvent.newValues && (
              <div className="space-y-1">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  New Values (Redacted)
                </h4>
                <pre className="rounded-lg bg-cream border border-line p-3 text-[11px] text-ink overflow-x-auto">
                  {JSON.stringify(selectedEvent.newValues, null, 2)}
                </pre>
              </div>
            )}

            {selectedEvent.metadata && (
              <div className="space-y-1">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Metadata (Redacted)
                </h4>
                <pre className="rounded-lg bg-cream border border-line p-3 text-[11px] text-ink overflow-x-auto">
                  {JSON.stringify(selectedEvent.metadata, null, 2)}
                </pre>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
