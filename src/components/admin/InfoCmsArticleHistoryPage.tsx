import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Columns2,
  ExternalLink,
  Eye,
  FileDiff,
  History,
  List,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  compareCmsArticleVersions,
  getCmsArticleHistory,
  restoreCmsArticleVersion,
  type CmsArticleHistoryResponse,
  type CmsVersionCompareResponse,
} from '@/src/lib/infoCmsApi';
import { SafeRichTextRenderer } from '@/src/components/admin/SafeRichTextRenderer';
import { normalizeHttpsUrl } from '@/shared/utils/richText';
import type { InformationVersionRecord } from '@/shared/types/infoCms';

interface InfoCmsArticleHistoryPageProps {
  articleId: string;
  onBackToArticles: () => void;
  onOpenArticle: (articleId: string) => void;
  onOpenReview: (articleId: string) => void;
  onDataChanged: () => void;
}

type HistoryTab = 'versions' | 'compare' | 'reviews' | 'audit';

function formatDateTime(iso?: string | null): string {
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

export function InfoCmsArticleHistoryPage({
  articleId,
  onBackToArticles,
  onOpenArticle,
  onOpenReview,
  onDataChanged,
}: InfoCmsArticleHistoryPageProps) {
  const [tab, setTab] = useState<HistoryTab>('versions');
  const [history, setHistory] = useState<CmsArticleHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    message: string;
    resultingArticleId?: string;
    isDraftCopy?: boolean;
  } | null>(null);

  const [selectedVersion, setSelectedVersion] = useState<InformationVersionRecord | null>(null);

  // Version comparison state
  const [compareFromId, setCompareFromId] = useState<string>('');
  const [compareToId, setCompareToId] = useState<string>('current');
  const [compareMode, setCompareMode] = useState<'side-by-side' | 'unified'>('side-by-side');
  const [compareResult, setCompareResult] = useState<CmsVersionCompareResponse | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Controlled restore state
  const [restoreTarget, setRestoreTarget] = useState<InformationVersionRecord | null>(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getCmsArticleHistory(articleId);
      if (!res.ok) {
        setError(res.message);
        setHistory(null);
        return;
      }
      setHistory(res.data);
      const vers = res.data.versions ?? [];
      if (vers.length > 0) {
        setSelectedVersion((prev) =>
          prev ? vers.find((v) => v.id === prev.id) ?? vers[0] : vers[0]
        );
        const older = vers.length > 1 ? vers[1] : vers[0];
        setCompareFromId((prev) => (prev && vers.some((v) => v.id === prev) ? prev : older.id));
      }
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runCompare = useCallback(
    async (fromId: string, toId: string) => {
      if (!fromId || !toId) return;
      setComparing(true);
      setCompareError(null);
      try {
        const res = await compareCmsArticleVersions(articleId, fromId, toId);
        if (!res.ok) {
          setCompareError(res.message);
          setCompareResult(null);
          return;
        }
        setCompareResult(res.data);
      } finally {
        setComparing(false);
      }
    },
    [articleId]
  );

  useEffect(() => {
    if (tab === 'compare' && compareFromId && compareToId) {
      void runCompare(compareFromId, compareToId);
    }
  }, [tab, compareFromId, compareToId, runCompare]);

  const handleOpenCompareForVersion = (ver: InformationVersionRecord) => {
    setCompareFromId(ver.id);
    setCompareToId('current');
    setTab('compare');
  };

  const handleRestoreSubmit = async () => {
    if (!history || !restoreTarget) return;
    if (restoreReason.trim().length < 5) {
      setRestoreError('Please provide a change explanation of at least 5 characters.');
      return;
    }
    setRestoring(true);
    setRestoreError(null);
    setNotice(null);
    try {
      const idempotencyKey = `restore-${articleId}-${restoreTarget.id}-${restoreReason.trim().slice(0, 24)}-${history.article.lockVersion ?? history.article.version}`;
      const res = await restoreCmsArticleVersion(articleId, restoreTarget.id, {
        expectedLockVersion: history.article.lockVersion ?? history.article.version ?? 1,
        changeExplanation: restoreReason.trim(),
        idempotencyKey,
      });
      if (!res.ok) {
        setRestoreError(res.message);
        return;
      }
      const isDraftCopy = res.data.mode === 'draft_copy';
      setNotice({
        message: isDraftCopy
          ? `Created draft copy "${res.data.article.title}" from v${restoreTarget.versionNumber}. The live published article remains untouched until the new draft is reviewed and approved.`
          : `Restored v${restoreTarget.versionNumber} as draft v${res.data.article.version}. It is marked pending review and will not publish automatically.`,
        resultingArticleId: res.data.article.id,
        isDraftCopy,
      });
      setRestoreTarget(null);
      setRestoreReason('');
      await loadHistory();
      onDataChanged();
    } finally {
      setRestoring(false);
    }
  };

  const versionsAsc = useMemo(
    () => [...(history?.versions ?? [])].sort((a, b) => a.versionNumber - b.versionNumber),
    [history]
  );

  if (loading) {
    return (
      <section className="rounded-2xl bg-cream-light border border-line p-10 flex items-center justify-center gap-3 text-burgundy">
        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
        <span className="text-sm text-ink-muted">Loading version history and linked audit records…</span>
      </section>
    );
  }

  if (error || !history) {
    return (
      <section className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8 space-y-4">
        <button
          type="button"
          onClick={onBackToArticles}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy hover:underline cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Articles
        </button>
        <div className="rounded-xl bg-cream-warm border border-terracotta/40 p-4 text-sm text-ink flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
          <p>{error ?? 'Unable to load article version history.'}</p>
        </div>
      </section>
    );
  }

  const { article, versions, reviews, auditEvents, canViewAuditLogs, canRestoreVersions } = history;
  const isPublished = article.status === 'published';

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onOpenArticle(article.id)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Editor</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenReview(article.id)}
              className="min-h-[36px] px-3 rounded-lg border border-line text-xs font-medium text-ink hover:bg-cream-warm cursor-pointer"
            >
              Open Review Workspace
            </button>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="min-h-[36px] px-3 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta">
            Version History &amp; Traceability · /admin/information-centre/articles/{article.id}/history
          </p>
          <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy leading-tight">
            {article.title}
          </h2>
          <p className="text-xs text-ink-muted">
            Current version <strong className="text-ink">v{article.version}</strong> · Status:{' '}
            <strong className="text-burgundy">{labelize(article.status)}</strong> · Approval:{' '}
            <strong className="text-ink">{labelize(article.approvalStatus)}</strong> · Last updated{' '}
            {formatDateTime(article.updatedAt)}
          </p>
          <p className="text-[11px] text-ink-muted">
            Version snapshots are append-only server-written records for normal application roles.
            Restoring a historical version never auto-approves or auto-publishes content.
          </p>
        </div>

        {notice && (
          <div className="rounded-xl bg-cream-warm border border-burgundy/30 px-4 py-3 text-xs text-ink flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-burgundy shrink-0 mt-0.5" aria-hidden="true" />
              <span>{notice.message}</span>
            </div>
            {notice.resultingArticleId && (
              <button
                type="button"
                onClick={() => onOpenArticle(notice.resultingArticleId!)}
                className="min-h-[32px] px-3 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
              >
                {notice.isDraftCopy ? 'Open New Draft Copy' : 'Open Restored Draft'}
              </button>
            )}
          </div>
        )}

        {/* Section Tabs */}
        <div role="tablist" aria-label="Article history views" className="flex flex-wrap gap-2 pt-1 border-t border-line">
          {[
            { id: 'versions' as const, label: `Versions (${versions.length})`, icon: History },
            { id: 'compare' as const, label: 'Compare Versions', icon: FileDiff },
            { id: 'reviews' as const, label: `Review & Publication (${reviews.length})`, icon: ShieldCheck },
            ...(canViewAuditLogs
              ? [{ id: 'audit' as const, label: `Audit Trail (${auditEvents.length})`, icon: List }]
              : []),
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-burgundy text-cream'
                    : 'bg-cream border border-line text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Restore Confirmation Card (Inline, never browser alert/confirm) */}
      {restoreTarget && (
        <section
          aria-label="Confirm controlled version restore"
          className="rounded-2xl bg-cream-warm border border-terracotta/50 p-5 sm:p-6 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <RotateCcw className="w-4 h-4 text-burgundy shrink-0 mt-1" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="font-editorial text-xl font-medium text-burgundy">
                Restore v{restoreTarget.versionNumber}
              </h3>
              <p className="text-xs text-ink leading-relaxed">
                {isPublished
                  ? 'Because this article is currently published, restoring will leave the live published article untouched and create a separate new draft copy awaiting independent review and approval.'
                  : 'Restoring creates a new sequential draft version (status: draft, approval: pending) while preserving every historical version unchanged.'}
              </p>
            </div>
          </div>

          <label className="block text-xs text-ink-muted">
            Change explanation (required, min 5 characters)
            <textarea
              value={restoreReason}
              onChange={(e) => setRestoreReason(e.target.value)}
              rows={2}
              maxLength={600}
              placeholder="Explain why this earlier version is being restored for review…"
              className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream-light text-xs text-ink"
            />
          </label>

          {restoreError && <p className="text-xs text-red-700">{restoreError}</p>}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={restoring}
              onClick={() => void handleRestoreSubmit()}
              className="min-h-[40px] px-4 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {restoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{isPublished ? 'Create Draft Copy' : 'Restore as Draft Version'}</span>
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => {
                setRestoreTarget(null);
                setRestoreReason('');
                setRestoreError(null);
              }}
              className="min-h-[40px] px-4 rounded-lg border border-line bg-cream-light text-xs font-medium text-ink hover:bg-cream cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* TAB: VERSIONS & RESTORE */}
      {tab === 'versions' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <section className="xl:col-span-6 rounded-2xl bg-cream-light border border-line p-5 space-y-4">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              Immutable Version Timeline
            </h3>
            {versions.length === 0 ? (
              <p className="text-sm text-ink-muted py-6 text-center border border-dashed border-line rounded-xl">
                No historical version snapshots have been recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {versions.map((ver) => {
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <article
                      key={ver.id}
                      className={`rounded-xl border p-4 space-y-2 transition-colors ${
                        isSelected
                          ? 'border-burgundy bg-cream-warm/70'
                          : 'border-line bg-cream hover:border-burgundy/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-burgundy tabular-nums">
                          Version {ver.versionNumber}
                          {ver.versionNumber === article.version ? ' (Current)' : ''}
                        </p>
                        <span className="text-[11px] font-medium text-ink-muted">
                          {labelize(ver.articleStatus ?? article.status)} · {labelize(ver.approvalStatus)}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed">{ver.changeExplanation}</p>
                      <p className="text-[11px] text-ink-muted">
                        By <strong className="text-ink">{ver.editorId ?? ver.updatedByUid}</strong> ·{' '}
                        {formatDateTime(ver.createdAt)}
                      </p>
                      {ver.restoredFromVersionNumber != null && (
                        <p className="text-[11px] text-terracotta font-medium">
                          Restored from v{ver.restoredFromVersionNumber}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedVersion(ver)}
                          className="min-h-[34px] px-3 rounded-lg border border-line bg-cream-light text-[11px] font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenCompareForVersion(ver)}
                          className="min-h-[34px] px-3 rounded-lg border border-line bg-cream-light text-[11px] font-medium text-ink hover:bg-cream-warm inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileDiff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Compare vs Current</span>
                        </button>
                        {canRestoreVersions && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTarget(ver);
                              setRestoreError(null);
                              setRestoreReason('');
                            }}
                            className="min-h-[34px] px-3 rounded-lg border border-terracotta/40 bg-cream-light text-[11px] font-medium text-terracotta hover:bg-cream-warm inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Restore</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="xl:col-span-6 rounded-2xl bg-cream-light border border-line p-5 space-y-4">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              {selectedVersion ? `Snapshot Viewer — v${selectedVersion.versionNumber}` : 'Select a Version'}
            </h3>
            {selectedVersion ? (
              <div className="space-y-4">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-b border-line pb-4">
                  <div>
                    <dt className="text-ink-muted">Title</dt>
                    <dd className="font-medium text-ink mt-0.5">{selectedVersion.title ?? article.title}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Modified By</dt>
                    <dd className="font-medium text-ink mt-0.5 break-all">{selectedVersion.updatedByUid}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Review / Publication State</dt>
                    <dd className="font-medium text-burgundy mt-0.5">
                      {labelize(selectedVersion.approvalStatus)} / {labelize(selectedVersion.articleStatus ?? article.status)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Changed Fields</dt>
                    <dd className="text-ink mt-0.5">{selectedVersion.changedFields.join(', ') || '—'}</dd>
                  </div>
                  {selectedVersion.officialSourceUrl && (
                    <div className="sm:col-span-2">
                      <dt className="text-ink-muted">Official Source Reference</dt>
                      <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">
                          {selectedVersion.officialSourceAuthority ?? 'Source'}
                        </span>
                        {selectedVersion.officialSourceUrl &&
                          normalizeHttpsUrl(selectedVersion.officialSourceUrl) && (
                            <a
                              href={normalizeHttpsUrl(selectedVersion.officialSourceUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-burgundy underline break-all"
                          >
                            <span>{selectedVersion.officialSourceUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        )}
                      </dd>
                    </div>
                  )}
                  {selectedVersion.publishedAt && (
                    <div>
                      <dt className="text-ink-muted">Published Timestamp</dt>
                      <dd className="text-ink mt-0.5">{formatDateTime(selectedVersion.publishedAt)}</dd>
                    </div>
                  )}
                  {selectedVersion.publishedByUid && (
                    <div>
                      <dt className="text-ink-muted">Published By</dt>
                      <dd className="text-ink mt-0.5 break-all">{selectedVersion.publishedByUid}</dd>
                    </div>
                  )}
                </dl>

                {selectedVersion.summary && (
                  <p className="text-xs text-ink-muted italic leading-relaxed">
                    {selectedVersion.summary}
                  </p>
                )}

                <div className="rounded-xl border border-line bg-cream p-4">
                  <SafeRichTextRenderer html={selectedVersion.updatedContent} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-ink-muted py-6 text-center">
                Choose a version snapshot from the list to inspect its full content and metadata.
              </p>
            )}
          </section>
        </div>
      )}

      {/* TAB: COMPARE VERSIONS */}
      {tab === 'compare' && (
        <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-ink-muted">
                Compare From
                <select
                  value={compareFromId}
                  onChange={(e) => setCompareFromId(e.target.value)}
                  className="mt-1 block min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
                >
                  {versionsAsc.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} ({labelize(v.articleStatus ?? article.status)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-ink-muted">
                Compare To
                <select
                  value={compareToId}
                  onChange={(e) => setCompareToId(e.target.value)}
                  className="mt-1 block min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
                >
                  <option value="current">Current Live (v{article.version})</option>
                  {versionsAsc.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} ({labelize(v.articleStatus ?? article.status)})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-cream p-1">
              <button
                type="button"
                onClick={() => setCompareMode('side-by-side')}
                className={`min-h-[32px] px-3 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  compareMode === 'side-by-side' ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Side-by-Side</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('unified')}
                className={`min-h-[32px] px-3 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  compareMode === 'unified' ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Unified</span>
              </button>
            </div>
          </div>

          {comparing && (
            <div className="flex items-center gap-2 text-xs text-ink-muted py-4">
              <Loader2 className="w-4 h-4 animate-spin text-burgundy" aria-hidden="true" />
              <span>Computing structured diff…</span>
            </div>
          )}

          {compareError && (
            <p className="text-xs text-red-700 py-2">{compareError}</p>
          )}

          {compareResult && !comparing && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-medium text-emerald-800">
                  +{compareResult.diff.counts.added} added
                </span>
                <span className="font-medium text-red-800">
                  −{compareResult.diff.counts.removed} removed
                </span>
                <span className="text-ink-muted">
                  {compareResult.diff.counts.unchanged} unchanged
                </span>
                {!compareResult.diff.hasAnyChange && (
                  <span className="text-burgundy font-medium">No differences detected.</span>
                )}
              </div>

              {/* Heading Changes */}
              {(compareResult.diff.headingChanges.added.length > 0 ||
                compareResult.diff.headingChanges.removed.length > 0) && (
                <div className="rounded-xl border border-line bg-cream p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-burgundy uppercase tracking-wider">
                    Heading Changes
                  </h4>
                  <ul className="space-y-1 text-xs">
                    {compareResult.diff.headingChanges.removed.map((h, i) => (
                      <li key={`hr-${i}`} className="text-red-800 bg-red-50 px-2.5 py-1 rounded">
                        − {h}
                      </li>
                    ))}
                    {compareResult.diff.headingChanges.added.map((h, i) => (
                      <li key={`ha-${i}`} className="text-emerald-900 bg-emerald-50 px-2.5 py-1 rounded">
                        + {h}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Structured Field Diffs */}
              {(
                [
                  { title: 'Metadata Changes', rows: compareResult.diff.metadataChanges },
                  { title: 'Official Source Reference Changes', rows: compareResult.diff.sourceChanges },
                  { title: 'Applicability Changes', rows: compareResult.diff.applicabilityChanges },
                ] as const
              )
                .filter((sec) => sec.rows.length > 0)
                .map((sec) => (
                  <div key={sec.title} className="rounded-xl border border-line bg-cream p-4 space-y-2">
                    <h4 className="text-xs font-semibold text-burgundy uppercase tracking-wider">
                      {sec.title}
                    </h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-line text-ink-muted">
                            <th className="py-1.5 pr-3 font-medium">Field</th>
                            <th className="py-1.5 pr-3 font-medium">From (v{compareResult.fromVersion.versionNumber})</th>
                            <th className="py-1.5 font-medium">To (v{compareResult.toVersion.versionNumber})</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sec.rows.map((row) => (
                            <tr key={row.field} className="border-b border-line/60 last:border-b-0">
                              <td className="py-2 pr-3 font-medium text-ink whitespace-nowrap">{row.label}</td>
                              <td className="py-2 pr-3 text-red-900 bg-red-50/50 break-words">{row.before}</td>
                              <td className="py-2 text-emerald-900 bg-emerald-50/50 break-words">{row.after}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}

              {/* Body Comparison */}
              <div className="rounded-xl border border-line bg-cream p-4 space-y-3">
                <h4 className="text-xs font-semibold text-burgundy uppercase tracking-wider">
                  Body Content Changes (Safe Text Comparison)
                </h4>
                {compareMode === 'side-by-side' ? (
                  <div className="overflow-x-auto">
                    <div className="min-w-[600px] grid grid-cols-2 border border-line rounded-lg overflow-hidden text-xs">
                      <div className="bg-cream-warm px-3 py-2 font-semibold text-burgundy border-b border-r border-line">
                        From · v{compareResult.fromVersion.versionNumber}
                      </div>
                      <div className="bg-cream-warm px-3 py-2 font-semibold text-burgundy border-b border-line">
                        To · v{compareResult.toVersion.versionNumber}
                        {compareResult.isComparingWithCurrent ? ' (Current)' : ''}
                      </div>
                      {compareResult.diff.sideBySideRows.map((row, idx) => (
                        <div key={idx} className="contents">
                          <div
                            className={`px-3 py-2 border-b border-r border-line/60 leading-relaxed whitespace-pre-wrap break-words ${
                              row.leftKind === 'removed'
                                ? 'bg-red-50 text-red-950'
                                : row.leftKind === 'empty'
                                  ? 'bg-cream-light/50 text-transparent'
                                  : 'bg-cream-light text-ink'
                            }`}
                          >
                            {row.leftKind === 'removed' ? `− ${row.leftText}` : row.leftText || ' '}
                          </div>
                          <div
                            className={`px-3 py-2 border-b border-line/60 leading-relaxed whitespace-pre-wrap break-words ${
                              row.rightKind === 'added'
                                ? 'bg-emerald-50 text-emerald-950'
                                : row.rightKind === 'empty'
                                  ? 'bg-cream-light/50 text-transparent'
                                  : 'bg-cream-light text-ink'
                            }`}
                          >
                            {row.rightKind === 'added' ? `+ ${row.rightText}` : row.rightText || ' '}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {compareResult.diff.contentLines.map((line, idx) => (
                      <li
                        key={idx}
                        className={`px-3 py-2 rounded leading-relaxed break-words ${
                          line.kind === 'added'
                            ? 'bg-emerald-50 text-emerald-950 border-l-2 border-emerald-600'
                            : line.kind === 'removed'
                              ? 'bg-red-50 text-red-950 border-l-2 border-red-600'
                              : 'bg-cream-light text-ink-muted'
                        }`}
                      >
                        <span className="font-mono mr-2">
                          {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
                        </span>
                        {line.text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB: REVIEW & PUBLICATION HISTORY */}
      {tab === 'reviews' && (
        <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h3 className="font-editorial text-xl font-medium text-burgundy">
              Linked Review &amp; Publication History
            </h3>
            <p className="text-xs text-ink-muted">
              Tracks every submission, reviewer assignment, review decision, approval, rejection,
              and publication timestamp linked to its exact article version number.
            </p>
          </div>
          {reviews.length === 0 ? (
            <p className="text-sm text-ink-muted py-6 text-center border border-dashed border-line rounded-xl">
              No review decisions recorded for this article yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {reviews.map((rev) => (
                <li
                  key={rev.id}
                  className="rounded-xl border border-line bg-cream p-4 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-burgundy">
                      {labelize(rev.decision)} · v{rev.articleVersion}
                    </span>
                    <span className="text-ink-muted tabular-nums">{formatDateTime(rev.createdAt)}</span>
                  </div>
                  <p className="text-ink leading-relaxed">{rev.comments}</p>
                  {rev.requestedChanges && (
                    <p className="text-terracotta">
                      <strong>Requested changes:</strong> {rev.requestedChanges}
                    </p>
                  )}
                  {rev.rejectionReason && (
                    <p className="text-red-800">
                      <strong>Rejection reason:</strong> {rev.rejectionReason}
                    </p>
                  )}
                  {rev.internalComments && (
                    <p className="rounded bg-cream-warm px-3 py-1.5 text-ink-muted">
                      <strong>Internal reviewer note:</strong> {rev.internalComments}
                    </p>
                  )}
                  <p className="text-[11px] text-ink-muted">
                    Reviewer/Actor: <strong className="text-ink">{rev.reviewerId}</strong>
                    {rev.previousStatus && rev.newStatus
                      ? ` · Status: ${labelize(rev.previousStatus)} → ${labelize(rev.newStatus)}`
                      : ''}
                    {rev.lastVerifiedDateConfirmed ? ` · Verified date: ${rev.lastVerifiedDateConfirmed}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* TAB: ARTICLE AUDIT TRAIL */}
      {tab === 'audit' && canViewAuditLogs && (
        <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
          <h3 className="font-editorial text-xl font-medium text-burgundy">
            Article Audit Events
          </h3>
          {auditEvents.length === 0 ? (
            <p className="text-sm text-ink-muted py-6 text-center border border-dashed border-line rounded-xl">
              No article-scoped audit events recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-line text-ink-muted">
                    <th className="py-2 pr-3 font-medium">Event</th>
                    <th className="py-2 pr-3 font-medium">Actor</th>
                    <th className="py-2 pr-3 font-medium">Version</th>
                    <th className="py-2 pr-3 font-medium">Outcome</th>
                    <th className="py-2 font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEvents.map((evt) => (
                    <tr key={evt.id} className="border-b border-line/60 last:border-b-0">
                      <td className="py-2.5 pr-3 text-ink">
                        <p className="font-medium">{evt.summary ?? labelize(evt.action)}</p>
                        {evt.reason && <p className="text-[11px] text-ink-muted">Reason: {evt.reason}</p>}
                      </td>
                      <td className="py-2.5 pr-3 text-ink-muted">
                        {evt.actorUid} ({labelize(evt.actorRole)})
                      </td>
                      <td className="py-2.5 pr-3 text-ink tabular-nums">
                        {evt.entityVersion != null ? `v${evt.entityVersion}` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-burgundy">{labelize(evt.outcome)}</td>
                      <td className="py-2.5 text-ink-muted tabular-nums whitespace-nowrap">
                        {formatDateTime(evt.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
