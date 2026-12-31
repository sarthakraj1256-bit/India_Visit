import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Database,
  ExternalLink,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigation } from '@/src/context/NavigationContext';
import { AuthModal } from '@/src/components/auth/AuthModal';
import {
  checkEditorAccess,
  deleteInfoEntry,
  listAllInfoEntriesForAdmin,
  saveInfoEntry,
  seedBaselineInfoEntries,
  type EditorRoleState,
} from '@/src/lib/infoCenterApi';
import {
  FIELD_LIMITS,
  INFO_SECTION_BY_ID,
  INFO_SECTIONS,
  type InfoCollectionName,
  type InfoPublishStatus,
  type InfoSectionId,
  type TravellerInfoEntry,
} from '@/src/types/infoCenter';

interface InfoCenterAdminPanelProps {
  onDataChanged: () => void;
  showDashboardLink?: boolean;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function InfoCenterAdminPanel({
  onDataChanged,
  showDashboardLink = true,
}: InfoCenterAdminPanelProps) {
  const { user, authReady } = useAuth();
  const { setUnsavedPrompt, navigateHash } = useNavigation();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [access, setAccess] = useState<EditorRoleState>({
    canEdit: false,
    canDelete: false,
    role: null,
    status: null,
    emailVerified: false,
  });
  const [checkingRole, setCheckingRole] = useState(true);
  const [entries, setEntries] = useState<TravellerInfoEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filterSection, setFilterSection] = useState<InfoSectionId | 'all'>('all');

  // Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [section, setSection] = useState<InfoSectionId>('visa_overview');
  const [collection, setCollection] = useState<InfoCollectionName>('visaContent');
  const [keyValue, setKeyValue] = useState('ALL-general');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [officialSourceUrl, setOfficialSourceUrl] = useState('https://indianvisaonline.gov.in/');
  const [sourceName, setSourceName] = useState('');
  const [lastReviewedDate, setLastReviewedDate] = useState(todayIso());
  const [contactNumber, setContactNumber] = useState('');
  const [checklistRaw, setChecklistRaw] = useState('');
  const [disclaimer, setDisclaimer] = useState('');
  const [sortOrder, setSortOrder] = useState(100);
  const [status, setStatus] = useState<InfoPublishStatus>('draft');

  const loadAdminRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAllInfoEntriesForAdmin();
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setAccess({
        canEdit: false,
        canDelete: false,
        role: null,
        status: null,
        emailVerified: false,
      });
      setCheckingRole(false);
      return;
    }
    let cancelled = false;
    setCheckingRole(true);
    void checkEditorAccess()
      .then((res) => {
        if (cancelled) return;
        setAccess(res);
        if (res.canEdit) {
          void loadAdminRecords();
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingRole(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, loadAdminRecords]);

  useEffect(() => {
    setUnsavedPrompt(
      formOpen
        ? 'You have an open entry editor in Content Management. Leaving now will discard unsaved edits.'
        : null
    );
    return () => setUnsavedPrompt(null);
  }, [formOpen, setUnsavedPrompt]);

  const resetForm = (nextSection: InfoSectionId = 'visa_overview') => {
    const meta = INFO_SECTION_BY_ID[nextSection];
    setEditingId(undefined);
    setSection(nextSection);
    setCollection(meta.collection);
    setKeyValue(meta.collection === 'visaContent' ? 'ALL-general' : nextSection);
    setTitle('');
    setSummary('');
    setDetails('');
    setOfficialSourceUrl(
      meta.collection === 'visaContent'
        ? 'https://indianvisaonline.gov.in/evisa/'
        : 'https://www.cbic.gov.in/'
    );
    setSourceName('');
    setLastReviewedDate(todayIso());
    setContactNumber('');
    setChecklistRaw('');
    setDisclaimer('');
    setSortOrder(100);
    setStatus('draft');
  };

  const openEdit = (entry: TravellerInfoEntry) => {
    setError(null);
    setNotice(null);
    setEditingId(entry.id);
    setSection(entry.section);
    setCollection(entry.collection);
    setKeyValue(entry.keyValue);
    setTitle(entry.title);
    setSummary(entry.summary);
    setDetails(entry.details ?? '');
    setOfficialSourceUrl(entry.officialSourceUrl);
    setSourceName(entry.sourceName ?? '');
    setLastReviewedDate(entry.lastReviewedDate ?? todayIso());
    setContactNumber(entry.contactNumber ?? '');
    setChecklistRaw((entry.checklistItems ?? []).join('\n'));
    setDisclaimer(entry.disclaimer ?? '');
    setSortOrder(entry.sortOrder);
    setStatus(entry.status);
    setFormOpen(true);
  };

  const handleSectionSelect = (next: InfoSectionId) => {
    setSection(next);
    const meta = INFO_SECTION_BY_ID[next];
    setCollection(meta.collection);
    if (!editingId) {
      setKeyValue(meta.collection === 'visaContent' ? `ALL-${next}` : next);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const checklistItems = checklistRaw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await saveInfoEntry({
        id: editingId,
        collection,
        keyValue,
        section,
        title,
        summary,
        details: details.trim() || undefined,
        officialSourceUrl,
        sourceName: sourceName.trim() || undefined,
        lastReviewedDate: lastReviewedDate.trim() || undefined,
        checklistItems: checklistItems.length > 0 ? checklistItems : undefined,
        contactNumber: contactNumber.trim() || undefined,
        disclaimer: disclaimer.trim() || undefined,
        sortOrder,
        status,
      });

      setNotice(editingId ? 'Entry updated successfully.' : 'New entry saved.');
      setFormOpen(false);
      await loadAdminRecords();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entry: TravellerInfoEntry) => {
    if (!access.canDelete) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await deleteInfoEntry(entry.collection, entry.id);
      setNotice(`Deleted "${entry.title}".`);
      await loadAdminRecords();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedBaseline = async () => {
    setError(null);
    setNotice(null);
    setSeeding(true);
    try {
      const count = await seedBaselineInfoEntries();
      setNotice(
        count === 0
          ? 'All official baseline entries are already stored in Firestore.'
          : `Published ${count} official baseline guidance entries to Firestore.`
      );
      await loadAdminRecords();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to seed baseline entries.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || checkingRole) {
    return (
      <div className="rounded-2xl bg-cream-light border border-line p-10 flex flex-col items-center justify-center text-burgundy">
        <Loader2 className="w-6 h-6 animate-spin mb-2" aria-hidden="true" />
        <p className="text-sm text-ink-muted">Checking editor authorization…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 max-w-2xl">
        <p className="text-xs font-medium text-terracotta tracking-wide">Restricted Access</p>
        <h2 className="mt-1 font-editorial text-3xl font-medium text-burgundy">
          Admin Content Management
        </h2>
        <p className="mt-3 text-sm text-ink-muted leading-relaxed">
          Sign in with an authorized, verified <strong>content_editor</strong>,{' '}
          <strong>admin</strong>, or <strong>super_admin</strong> account to create,
          review, publish, or archive official visa, customs, and emergency guidance.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-5 min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep cursor-pointer"
        >
          Sign In
        </button>
        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  if (!access.canEdit) {
    return (
      <div className="rounded-2xl bg-cream-light border border-line p-8 max-w-2xl space-y-3">
        <div className="flex items-center gap-2 text-burgundy">
          <ShieldAlert className="w-5 h-5 text-terracotta shrink-0" aria-hidden="true" />
          <h2 className="font-editorial text-2xl font-medium">Editor Authorization Required</h2>
        </div>
        <p className="text-sm text-ink-muted leading-relaxed">
          Your account does not currently have permission to modify public Traveller
          Information Centre content. Database security rules enforce write access strictly
          for verified <strong>content_editor</strong>, <strong>admin</strong>, and{' '}
          <strong>super_admin</strong> accounts.
        </p>
        <p className="text-xs text-ink-muted">
          Current role: <span className="font-medium text-ink">{access.role ?? 'none'}</span> ·
          Email verified:{' '}
          <span className="font-medium text-ink">{access.emailVerified ? 'yes' : 'no'}</span>
        </p>
      </div>
    );
  }

  const visibleEntries =
    filterSection === 'all'
      ? entries
      : entries.filter((e) => e.section === filterSection);

  return (
    <div className="space-y-6">
      {/* Editorial guardrail banner */}
      <div className="rounded-xl bg-cream-warm border border-gold/50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-burgundy uppercase tracking-wide">
            Editorial Compliance Standards
          </p>
          <p className="text-xs text-ink-muted leading-relaxed max-w-[70ch]">
            Cite only official HTTPS government sources (e.g., <code>.gov.in</code> or{' '}
            <code>rbi.org.in</code>) and keep <strong>last-reviewed dates</strong> current.
            Never claim visa issuance, guarantee approval, make eligibility decisions, or
            request passport numbers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {showDashboardLink && (
            <button
              type="button"
              onClick={() => navigateHash('#admin/information-centre')}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-line bg-cream text-burgundy text-xs font-medium hover:bg-cream-light cursor-pointer"
            >
              Open CMS Dashboard
            </button>
          )}
          <button
            type="button"
            disabled={seeding || busy}
            onClick={() => void handleSeedBaseline()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-burgundy/35 text-burgundy text-xs font-medium hover:bg-cream cursor-pointer disabled:opacity-50"
          >
            {seeding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Seed Official Baseline
          </button>
          <button
            type="button"
            onClick={() => {
              resetForm();
              setFormOpen(true);
              setError(null);
              setNotice(null);
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            New Entry
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-cream-light border border-line p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-line">
            <h3 className="font-editorial text-2xl font-medium text-burgundy">
              {editingId ? 'Edit Information Entry' : 'Create Information Entry'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              aria-label="Close editor form"
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ic-section" className="block text-xs font-medium text-ink-muted mb-1">
                Section *
              </label>
              <select
                id="ic-section"
                disabled={Boolean(editingId)}
                value={section}
                onChange={(e) => handleSectionSelect(e.target.value as InfoSectionId)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink disabled:opacity-60"
              >
                {INFO_SECTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.collection})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ic-key" className="block text-xs font-medium text-ink-muted mb-1">
                {collection === 'visaContent' ? 'Topic / Country Key *' : 'Category Key *'}
              </label>
              <input
                id="ic-key"
                type="text"
                required
                minLength={FIELD_LIMITS.keyMin}
                maxLength={FIELD_LIMITS.keyMax}
                value={keyValue}
                onChange={(e) => setKeyValue(e.target.value)}
                placeholder={collection === 'visaContent' ? 'ALL-etourist' : 'customs_baggage'}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div>
              <label htmlFor="ic-status" className="block text-xs font-medium text-ink-muted mb-1">
                Publication Status *
              </label>
              <select
                id="ic-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as InfoPublishStatus)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="draft">Draft (Editors Only)</option>
                <option value="published">Published (Public)</option>
                <option value="archived">Archived (Hidden)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ic-title" className="block text-xs font-medium text-ink-muted mb-1">
                Title *
              </label>
              <input
                id="ic-title"
                type="text"
                required
                minLength={FIELD_LIMITS.titleMin}
                maxLength={FIELD_LIMITS.titleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div>
              <label htmlFor="ic-reviewed" className="block text-xs font-medium text-ink-muted mb-1">
                Last Reviewed Date
              </label>
              <input
                id="ic-reviewed"
                type="date"
                value={lastReviewedDate}
                onChange={(e) => setLastReviewedDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ic-url" className="block text-xs font-medium text-ink-muted mb-1">
                Official Source URL (HTTPS required) *
              </label>
              <input
                id="ic-url"
                type="url"
                required
                pattern="https://.*"
                maxLength={FIELD_LIMITS.urlMax}
                value={officialSourceUrl}
                onChange={(e) => setOfficialSourceUrl(e.target.value)}
                placeholder="https://indianvisaonline.gov.in/evisa/"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div>
              <label htmlFor="ic-source-name" className="block text-xs font-medium text-ink-muted mb-1">
                Source Agency Name
              </label>
              <input
                id="ic-source-name"
                type="text"
                maxLength={FIELD_LIMITS.sourceNameMax}
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="Bureau of Immigration (GoI)"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="ic-summary" className="block text-xs font-medium text-ink-muted mb-1">
                Summary * (10–600 chars)
              </label>
              <textarea
                id="ic-summary"
                required
                minLength={FIELD_LIMITS.summaryMin}
                maxLength={FIELD_LIMITS.summaryMax}
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="ic-details" className="block text-xs font-medium text-ink-muted mb-1">
                Full Guidance Details (optional, up to 4000 chars)
              </label>
              <textarea
                id="ic-details"
                maxLength={FIELD_LIMITS.detailsMax}
                rows={4}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ic-checklist" className="block text-xs font-medium text-ink-muted mb-1">
                Checklist Items (one per line, max 25 items)
              </label>
              <textarea
                id="ic-checklist"
                rows={4}
                value={checklistRaw}
                onChange={(e) => setChecklistRaw(e.target.value)}
                placeholder="Carry a printed ETA copy&#10;Complete digital e-Arrival Card within 72 hours"
                className="w-full px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="ic-contact" className="block text-xs font-medium text-ink-muted mb-1">
                  Helpline Number (for Emergency items)
                </label>
                <input
                  id="ic-contact"
                  type="text"
                  maxLength={FIELD_LIMITS.contactNumberMax}
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder="112 or 1800-11-1363"
                  className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
              <div>
                <label htmlFor="ic-sort" className="block text-xs font-medium text-ink-muted mb-1">
                  Sort Order (0–999)
                </label>
                <input
                  id="ic-sort"
                  type="number"
                  min={FIELD_LIMITS.sortOrderMin}
                  max={FIELD_LIMITS.sortOrderMax}
                  value={sortOrder}
                  onChange={(e) =>
                    setSortOrder(Math.min(999, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="ic-disclaimer" className="block text-xs font-medium text-ink-muted mb-1">
                Entry-Specific Disclaimer (optional, max 400 chars)
              </label>
              <input
                id="ic-disclaimer"
                type="text"
                maxLength={FIELD_LIMITS.disclaimerMax}
                value={disclaimer}
                onChange={(e) => setDisclaimer(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Saving…' : editingId ? 'Save Changes' : 'Create Entry'}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-line text-sm text-ink hover:bg-cream-warm cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filter & List */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="ic-filter" className="text-xs font-medium text-ink-muted">
            Filter section:
          </label>
          <select
            id="ic-filter"
            value={filterSection}
            onChange={(e) => setFilterSection(e.target.value as InfoSectionId | 'all')}
            className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-line bg-cream-light text-ink"
          >
            <option value="all">All sections ({entries.length})</option>
            {INFO_SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-ink-muted">
          Role: <span className="font-medium text-burgundy">{access.role}</span>
          {!access.canDelete && ' · Deletion restricted to super_admin'}
        </p>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-ink-muted">Loading Firestore records…</div>
      ) : visibleEntries.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-8 text-center space-y-2">
          <p className="font-editorial text-xl text-burgundy">No Firestore records found</p>
          <p className="text-xs text-ink-muted">
            Use &ldquo;Seed Official Baseline&rdquo; above to populate official Government of
            India guidance, or click &ldquo;New Entry&rdquo; to author a record.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-cream-light border border-line divide-y divide-line overflow-hidden">
          {visibleEntries.map((entry) => (
            <div
              key={`${entry.collection}-${entry.id}`}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted">
                  <span className="font-semibold uppercase tracking-wide text-terracotta">
                    {INFO_SECTION_BY_ID[entry.section]?.shortLabel ?? entry.section}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize font-medium text-burgundy">{entry.status}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Reviewed {entry.lastReviewedDate ?? '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[10px]">{entry.collection}</span>
                </div>
                <p className="font-editorial text-lg font-medium text-ink truncate">{entry.title}</p>
                <a
                  href={entry.officialSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-burgundy underline decoration-gold/50 hover:text-terracotta"
                >
                  {entry.sourceName || entry.officialSourceUrl}
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(entry)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-burgundy/35 text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer"
                >
                  Edit
                </button>
                {access.canDelete && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete ${entry.title}`}
                    onClick={() => void handleDelete(entry)}
                    className="min-h-[38px] w-9 inline-flex items-center justify-center rounded-lg border border-red-200 text-red-800 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
