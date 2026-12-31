import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileEdit,
  History,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { RichTextEditor } from '@/src/components/admin/RichTextEditor';
import { ArticlePreviewModal } from '@/src/components/admin/ArticlePreviewModal';
import {
  clearLocalArticleDraft,
  createCmsArticle,
  getCmsArticle,
  getCmsArticleVersions,
  listCmsArticles,
  listCmsSources,
  loadLocalArticleDraft,
  saveLocalArticleDraft,
  submitCmsArticleForReview,
  updateCmsArticle,
  type ArticleCreateInput,
  type CmsAccessState,
} from '@/src/lib/infoCmsApi';
import { CMS_LANGUAGE_CODES, ARTICLE_SLUG_PATTERN } from '@/shared/schemas/infoCms';
import {
  CMS_CATEGORIES_TAXONOMY,
  CMS_CONTENT_STATUSES,
  CMS_PRIORITY_AUTHORITIES,
  CMS_REVIEW_FREQUENCIES,
  type CmsArticleStatus,
  type CmsCategorySlug,
  type CmsReviewFrequency,
  type InformationArticleRecord,
  type InformationVersionRecord,
  type OfficialSourceListItem,
} from '@/shared/types/infoCms';
import {
  containsUnsafeRichTextPayload,
  extractPlainText,
  inspectSourceUrl,
  sanitizeRichTextHtml,
  slugifyArticleTitle,
} from '@/shared/utils/richText';

interface InfoCmsArticlesPageProps {
  access: CmsAccessState;
  currentUid: string;
  initialArticleId?: string | null; // 'new' or record id
  onRouteChange: (articleId?: string | null) => void;
  onOpenHistory?: (articleId: string) => void;
  onDataChanged?: () => void;
}

interface ArticleFormState {
  title: string;
  slug: string;
  slugTouched: boolean;
  summary: string;
  content: string;
  category: CmsCategorySlug;
  featuredImageUrl: string;
  language: string;
  travellerGroup: string;
  nationalityText: string;
  residenceText: string;
  travelPurposeText: string;
  officialSourceAuthority: string;
  officialSourceTitle: string;
  officialSourceUrl: string;
  additionalUrlsText: string;
  sourceId: string | null;
  linkedSourceIds: string[];
  sourcePublicationDate: string;
  lastVerifiedDate: string;
  nextReviewDate: string;
  reviewFrequency: CmsReviewFrequency;
  reviewerId: string;
  internalNotes: string;
  changeExplanation: string;
  disclaimer: string;
}

const EMPTY_FORM: ArticleFormState = {
  title: '',
  slug: '',
  slugTouched: false,
  summary: '',
  content: '',
  category: 'visa_overview',
  featuredImageUrl: '',
  language: 'en',
  travellerGroup: '',
  nationalityText: '',
  residenceText: '',
  travelPurposeText: '',
  officialSourceAuthority: '',
  officialSourceTitle: '',
  officialSourceUrl: '',
  additionalUrlsText: '',
  sourceId: null,
  linkedSourceIds: [],
  sourcePublicationDate: '',
  lastVerifiedDate: '',
  nextReviewDate: '',
  reviewFrequency: 'quarterly',
  reviewerId: '',
  internalNotes: '',
  changeExplanation: '',
  disclaimer: '',
};

const STATUS_BADGE_CLASSES: Record<CmsArticleStatus, string> = {
  draft: 'bg-cream-warm text-ink border-line',
  submitted: 'bg-amber-50 text-amber-900 border-amber-300',
  under_review: 'bg-amber-100 text-amber-950 border-amber-400',
  approved: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  published: 'bg-burgundy text-cream border-burgundy',
  rejected: 'bg-red-50 text-red-900 border-red-300',
  archived: 'bg-stone-200 text-stone-700 border-stone-300',
};

const SOURCE_BADGE_CLASSES: Record<string, string> = {
  verified: 'text-emerald-800',
  unverified: 'text-terracotta',
  pending_verification: 'text-amber-800',
  needs_review: 'text-amber-800',
  inaccessible: 'text-red-700',
  broken: 'text-red-700',
  archived: 'text-stone-600',
};

function labelize(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function categoryName(slug: string): string {
  return CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === slug)?.name ?? labelize(slug);
}

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function articleToForm(article: InformationArticleRecord): ArticleFormState {
  return {
    title: article.title,
    slug: article.slug,
    slugTouched: true,
    summary: article.summary,
    content: article.content,
    category: article.category,
    featuredImageUrl: article.featuredImageUrl ?? '',
    language: article.language ?? 'en',
    travellerGroup: article.travellerGroup ?? '',
    nationalityText: (article.nationalityApplicability ?? []).join(', '),
    residenceText: (article.residenceApplicability ?? []).join(', '),
    travelPurposeText: (article.travelPurposeApplicability ?? []).join(', '),
    officialSourceAuthority: article.officialSourceAuthority,
    officialSourceTitle: article.officialSourceTitle ?? '',
    officialSourceUrl: article.officialSourceUrl,
    additionalUrlsText: (article.additionalReferenceUrls ?? []).join('\n'),
    sourceId: article.sourceId ?? null,
    linkedSourceIds: article.linkedSourceIds ?? (article.sourceId ? [article.sourceId] : []),
    sourcePublicationDate: article.sourcePublicationDate ?? '',
    lastVerifiedDate: article.lastVerifiedDate ?? '',
    nextReviewDate: article.nextReviewDate ?? '',
    reviewFrequency: article.reviewFrequency ?? 'quarterly',
    reviewerId: article.reviewerId ?? '',
    internalNotes: article.internalNotes ?? '',
    changeExplanation: '',
    disclaimer: article.disclaimer ?? '',
  };
}

function buildPayload(form: ArticleFormState): ArticleCreateInput {
  const additionalUrls = splitLines(form.additionalUrlsText);
  const nationalities = splitCsv(form.nationalityText);
  const residences = splitCsv(form.residenceText);
  const purposes = splitCsv(form.travelPurposeText);

  return {
    title: form.title.trim(),
    slug: form.slug.trim(),
    summary: form.summary.trim(),
    content: sanitizeRichTextHtml(form.content),
    category: form.category,
    featuredImageUrl: form.featuredImageUrl.trim() || null,
    language: form.language || 'en',
    travellerGroup: form.travellerGroup.trim() || undefined,
    nationalityApplicability: nationalities.length > 0 ? nationalities : undefined,
    residenceApplicability: residences.length > 0 ? residences : undefined,
    travelPurposeApplicability: purposes.length > 0 ? purposes : undefined,
    officialSourceAuthority: form.officialSourceAuthority.trim(),
    officialSourceTitle: form.officialSourceTitle.trim() || undefined,
    officialSourceUrl: form.officialSourceUrl.trim(),
    additionalReferenceUrls: additionalUrls.length > 0 ? additionalUrls : undefined,
    sourceId: form.sourceId,
    linkedSourceIds: form.linkedSourceIds,
    sourcePublicationDate: form.sourcePublicationDate || undefined,
    lastVerifiedDate: form.lastVerifiedDate || undefined,
    nextReviewDate: form.nextReviewDate || undefined,
    reviewFrequency: form.reviewFrequency,
    reviewerId: form.reviewerId.trim() || null,
    internalNotes: form.internalNotes.trim() || undefined,
    changeExplanation: form.changeExplanation.trim() || undefined,
    disclaimer: form.disclaimer.trim() || undefined,
  };
}

function validateArticleForm(
  form: ArticleFormState,
  opts: { requireChangeExplanation?: boolean; isSubmission?: boolean } = {}
): string[] {
  const errors: string[] = [];
  if (form.title.trim().length < 3) {
    errors.push('Title must be at least 3 characters.');
  }
  if (!ARTICLE_SLUG_PATTERN.test(form.slug.trim())) {
    errors.push('URL slug must contain only lowercase letters, numbers, and hyphens.');
  }
  if (form.summary.trim().length < 10) {
    errors.push('Short description must be at least 10 characters.');
  }
  if (containsUnsafeRichTextPayload(form.content)) {
    errors.push(
      'Article body contains disallowed active HTML (scripts, iframes, SVGs, or event handlers). Use "Clean now" or remove unsafe tags.'
    );
  }
  const plainLen = extractPlainText(form.content).length;
  if (plainLen < 15) {
    errors.push('Article body must contain at least 15 readable characters.');
  }
  if (form.officialSourceAuthority.trim().length < 2) {
    errors.push('Official authority name is required.');
  }
  if (opts.isSubmission && form.officialSourceTitle.trim().length < 2) {
    errors.push('Official source title is required before submitting for review.');
  }
  const sourceCheck = inspectSourceUrl(form.officialSourceUrl);
  if (!sourceCheck.valid) {
    errors.push(sourceCheck.error ?? 'A valid HTTPS official source URL is required.');
  }
  if (form.featuredImageUrl.trim()) {
    const imgCheck = inspectSourceUrl(form.featuredImageUrl);
    if (!imgCheck.valid) {
      errors.push('Featured image URL must be a valid HTTPS URL.');
    }
  }
  const extras = splitLines(form.additionalUrlsText);
  if (extras.length > 10) {
    errors.push('You can include at most 10 additional reference URLs.');
  }
  for (const url of extras) {
    if (!inspectSourceUrl(url).valid) {
      errors.push(`Additional reference URL must use valid HTTPS: ${url}`);
    }
  }
  if (opts.requireChangeExplanation && form.changeExplanation.trim().length < 5) {
    errors.push(
      'A change explanation (at least 5 characters) is required when editing a published article.'
    );
  }
  return errors;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

const PAGE_SIZE = 10;

export function InfoCmsArticlesPage({
  access,
  currentUid,
  initialArticleId,
  onRouteChange,
  onOpenHistory,
  onDataChanged,
}: InfoCmsArticlesPageProps) {
  const role = access.role ?? 'traveller';
  const caps = access.capabilities;

  // List filters & pagination
  const [articles, setArticles] = useState<InformationArticleRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listRulesStatus, setListRulesStatus] = useState<'ready' | 'pending_deployment'>('ready');
  const [listDataSource, setListDataSource] = useState<'backend_api' | 'firestore_client'>('backend_api');
  const [searchInput, setSearchInput] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterAuthor, setFilterAuthor] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'title' | 'lastVerifiedDate' | 'createdAt'>('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [cursorStack, setCursorStack] = useState<Array<string | undefined>>([undefined]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(initialArticleId ?? null);
  const [loadedArticle, setLoadedArticle] = useState<InformationArticleRecord | null>(null);
  const [loadingArticle, setLoadingArticle] = useState(false);
  const [form, setForm] = useState<ArticleFormState>(EMPTY_FORM);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [conflictBanner, setConflictBanner] = useState(false);
  const [recoveredDraftInfo, setRecoveredDraftInfo] = useState<string | null>(null);
  const [versions, setVersions] = useState<InformationVersionRecord[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [listPreviewArticle, setListPreviewArticle] = useState<InformationArticleRecord | null>(null);
  const [busyListSubmitId, setBusyListSubmitId] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [registrySources, setRegistrySources] = useState<OfficialSourceListItem[]>([]);
  const [sourcePickerQuery, setSourcePickerQuery] = useState('');

  const autosaveTimerRef = useRef<number | null>(null);
  const localDraftKey = editingId ?? 'new';

  useEffect(() => {
    setEditingId(initialArticleId ?? null);
  }, [initialArticleId]);

  useEffect(() => {
    if (!editingId) return;
    let active = true;
    void listCmsSources({ limit: 50, sortBy: 'authorityName', sortOrder: 'asc' }).then((res) => {
      if (active) setRegistrySources(res.items.filter((s) => s.verificationStatus !== 'archived'));
    });
    return () => {
      active = false;
    };
  }, [editingId]);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const fetchList = useCallback(
    async (cursorOverride?: string) => {
      setLoadingList(true);
      try {
        const res = await listCmsArticles(
          {
            q: searchInput.trim() || undefined,
            category: (filterCategory || undefined) as CmsCategorySlug | undefined,
            status: (filterStatus || undefined) as CmsArticleStatus | undefined,
            authorId: filterAuthor.trim() || undefined,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
            sortBy,
            sortOrder,
            limit: PAGE_SIZE,
            cursor: cursorOverride,
          },
          role
        );
        setArticles(res.items);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        setListRulesStatus(res.rulesStatus);
        setListDataSource(res.dataSource);
      } finally {
        setLoadingList(false);
      }
    },
    [searchInput, filterCategory, filterStatus, filterAuthor, dateFrom, dateTo, sortBy, sortOrder, role]
  );

  useEffect(() => {
    if (!editingId) {
      void fetchList(currentCursor);
    }
  }, [editingId, currentCursor, fetchList]);

  // Warn browser tab close/reload if unsaved changes exist
  useEffect(() => {
    if (!editingId || !dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editingId, dirty]);

  // Load article for editing or initialize new draft (with local recovery check)
  const openEditor = useCallback(
    async (articleId: string) => {
      setValidationErrors([]);
      setSaveMessage(null);
      setConflictBanner(false);
      setRecoveredDraftInfo(null);
      setSaveState('idle');
      setDirty(false);
      setVersions([]);

      if (articleId === 'new') {
        setLoadedArticle(null);
        const recovered = loadLocalArticleDraft<ArticleFormState>(currentUid, 'new');
        if (recovered) {
          setForm({ ...EMPTY_FORM, ...recovered.form });
          setRecoveredDraftInfo(recovered.savedAt);
          setDirty(true);
          setSaveState('dirty');
        } else {
          setForm(EMPTY_FORM);
        }
        return;
      }

      setLoadingArticle(true);
      try {
        const res = await getCmsArticle(articleId);
        if (!res.ok) {
          setSaveMessage(res.message);
          setSaveState('error');
          setLoadedArticle(null);
          return;
        }
        const art = res.data;
        setLoadedArticle(art);
        const recovered = loadLocalArticleDraft<ArticleFormState>(currentUid, art.id);
        if (recovered) {
          setForm({ ...articleToForm(art), ...recovered.form });
          setRecoveredDraftInfo(recovered.savedAt);
          setDirty(true);
          setSaveState('dirty');
        } else {
          setForm(articleToForm(art));
        }
        const verList = await getCmsArticleVersions(art.id);
        setVersions(verList);
      } finally {
        setLoadingArticle(false);
      }
    },
    [currentUid]
  );

  useEffect(() => {
    if (editingId) {
      void openEditor(editingId);
    }
  }, [editingId, openEditor]);

  const canEditLoadedArticle = useMemo(() => {
    if (!editingId) return false;
    if (editingId === 'new') return caps.canCreateDraft;
    if (!loadedArticle) return false;
    if (caps.canEditAny) return true;
    return (
      caps.canEditOwnDraft &&
      loadedArticle.authorId === currentUid &&
      (loadedArticle.status === 'draft' || loadedArticle.status === 'rejected')
    );
  }, [editingId, loadedArticle, caps, currentUid]);

  const canSubmitLoadedArticle = useMemo(() => {
    if (!loadedArticle || !caps.canSubmitReview) return false;
    if (loadedArticle.status !== 'draft' && loadedArticle.status !== 'rejected') return false;
    return caps.canEditAny || loadedArticle.authorId === currentUid;
  }, [loadedArticle, caps, currentUid]);

  const updateField = <K extends keyof ArticleFormState>(key: K, value: ArticleFormState[K]) => {
    setForm((prev) => {
      const next: ArticleFormState = { ...prev, [key]: value };
      if (key === 'title' && !prev.slugTouched && editingId === 'new') {
        next.slug = slugifyArticleTitle(String(value));
      }
      if (key === 'slug') {
        next.slugTouched = true;
      }
      return next;
    });
    setDirty(true);
    setSaveState('dirty');
    setSaveMessage(null);
  };

  // Persist local draft recovery on change & debounce server autosave for editable drafts
  useEffect(() => {
    if (!editingId || !dirty || !canEditLoadedArticle) return;

    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = window.setTimeout(() => {
      // Always save recovery copy locally in browser storage
      saveLocalArticleDraft(
        currentUid,
        localDraftKey,
        form,
        loadedArticle?.lockVersion ?? loadedArticle?.version ?? null
      );

      // Server autosave only runs on existing saved draft/rejected articles (never published)
      if (
        loadedArticle &&
        (loadedArticle.status === 'draft' || loadedArticle.status === 'rejected')
      ) {
        const errs = validateArticleForm(form);
        if (errs.length > 0) return;

        setSaveState('saving');
        void updateCmsArticle(loadedArticle.id, {
          ...buildPayload(form),
          expectedLockVersion: loadedArticle.lockVersion ?? loadedArticle.version ?? 1,
          isAutosave: true,
        }).then((res) => {
          if (res.ok) {
            setLoadedArticle(res.data);
            setDirty(false);
            setConflictBanner(false);
            setSaveState('saved');
            setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
            setSaveMessage('Draft auto-saved.');
            clearLocalArticleDraft(currentUid, loadedArticle.id);
          } else if (res.isConflict) {
            setConflictBanner(true);
            setSaveState('conflict');
            setSaveMessage(res.message);
          } else if (res.backendUnavailable) {
            setSaveState('saved');
            setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
            setSaveMessage('Saved locally in browser recovery storage (server API unavailable in preview).');
          } else {
            setSaveState('error');
            setSaveMessage(res.message);
          }
        });
      }
    }, 2500);

    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [editingId, dirty, canEditLoadedArticle, currentUid, localDraftKey, form, loadedArticle]);

  const handleManualSave = async (): Promise<InformationArticleRecord | null> => {
    const isPublishedEdit = loadedArticle?.status === 'published';
    const errs = validateArticleForm(form, { requireChangeExplanation: isPublishedEdit });
    setValidationErrors(errs);
    if (errs.length > 0) {
      setSaveState('error');
      setSaveMessage('Please resolve the validation items below before saving.');
      return null;
    }

    setSaveState('saving');
    setSaveMessage(null);
    setConflictBanner(false);
    const payload = buildPayload(form);

    if (!loadedArticle) {
      const res = await createCmsArticle(payload);
      if (!res.ok) {
        saveLocalArticleDraft(currentUid, 'new', form, null);
        setSaveState('error');
        setSaveMessage(res.message);
        return null;
      }
      clearLocalArticleDraft(currentUid, 'new');
      setLoadedArticle(res.data);
      setForm(articleToForm(res.data));
      setDirty(false);
      setSaveState('saved');
      setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setSaveMessage('Draft created and saved securely.');
      onRouteChange(res.data.id);
      onDataChanged?.();
      const verList = await getCmsArticleVersions(res.data.id);
      setVersions(verList);
      return res.data;
    }

    const res = await updateCmsArticle(loadedArticle.id, {
      ...payload,
      expectedLockVersion: loadedArticle.lockVersion ?? loadedArticle.version ?? 1,
      isAutosave: false,
    });

    if (!res.ok) {
      if (res.isConflict) {
        setConflictBanner(true);
        setSaveState('conflict');
      } else {
        setSaveState('error');
      }
      saveLocalArticleDraft(
        currentUid,
        loadedArticle.id,
        form,
        loadedArticle.lockVersion ?? loadedArticle.version ?? null
      );
      setSaveMessage(res.message);
      return null;
    }

    clearLocalArticleDraft(currentUid, loadedArticle.id);
    setLoadedArticle(res.data);
    setForm(articleToForm(res.data));
    setDirty(false);
    setSaveState('saved');
    setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    setSaveMessage(
      isPublishedEdit
        ? `Published article revision v${res.data.version} recorded with audit history.`
        : 'Draft saved.'
    );
    onDataChanged?.();
    const verList = await getCmsArticleVersions(res.data.id);
    setVersions(verList);
    return res.data;
  };

  const handleSubmitForReview = async () => {
    const errs = validateArticleForm(form, { isSubmission: true });
    setValidationErrors(errs);
    if (errs.length > 0) {
      setSaveState('error');
      setSaveMessage('Complete all required source & content fields before submitting for review.');
      return;
    }

    setSubmitting(true);
    try {
      let target = loadedArticle;
      if (!target || dirty) {
        const saved = await handleManualSave();
        if (!saved) return;
        target = saved;
      }

      const res = await submitCmsArticleForReview(
        target.id,
        target.lockVersion ?? target.version ?? 1,
        form.changeExplanation
      );
      if (!res.ok) {
        if (res.isConflict) setConflictBanner(true);
        setSaveState(res.isConflict ? 'conflict' : 'error');
        setSaveMessage(res.message);
        return;
      }
      clearLocalArticleDraft(currentUid, target.id);
      setLoadedArticle(res.data);
      setDirty(false);
      setSaveState('saved');
      setSaveMessage('Article submitted for independent review.');
      onDataChanged?.();
      const verList = await getCmsArticleVersions(res.data.id);
      setVersions(verList);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToList = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave the editor anyway? (A local recovery copy is kept in this browser.)')) {
      return;
    }
    setEditingId(null);
    onRouteChange(null);
    void fetchList(undefined);
    setCursorStack([undefined]);
  };

  const handleQuickListSubmit = async (article: InformationArticleRecord) => {
    setBusyListSubmitId(article.id);
    setListNotice(null);
    try {
      const res = await submitCmsArticleForReview(
        article.id,
        article.lockVersion ?? article.version ?? 1
      );
      if (!res.ok) {
        setListNotice(res.message);
        return;
      }
      setListNotice(`Submitted "${article.title}" for independent review.`);
      await fetchList(currentCursor);
      onDataChanged?.();
    } finally {
      setBusyListSubmitId(null);
    }
  };

  const sourceInspection = useMemo(
    () => inspectSourceUrl(form.officialSourceUrl),
    [form.officialSourceUrl]
  );

  // =========================================================================
  // EDITOR VIEW
  // =========================================================================
  if (editingId) {
    return (
      <div className="space-y-5">
        {/* Top Action Bar */}
        <div className="rounded-2xl bg-cream-light border border-line p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackToList}
              className="min-h-[40px] px-3 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Articles</span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-editorial text-xl sm:text-2xl font-medium text-burgundy truncate">
                  {editingId === 'new' ? 'Create New Article' : form.title || 'Edit Article'}
                </h2>
                {loadedArticle && (
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                      STATUS_BADGE_CLASSES[loadedArticle.status]
                    }`}
                  >
                    {labelize(loadedArticle.status)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-ink-muted flex flex-wrap items-center gap-2 mt-0.5">
                {saveState === 'saving' && (
                  <span className="inline-flex items-center gap-1 text-burgundy font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    Saving…
                  </span>
                )}
                {saveState === 'saved' && (
                  <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                    <Check className="w-3 h-3" aria-hidden="true" />
                    Saved{lastSavedAt ? ` at ${lastSavedAt}` : ''}
                  </span>
                )}
                {saveState === 'dirty' && (
                  <span className="text-terracotta font-medium">Unsaved changes</span>
                )}
                {saveState === 'error' && (
                  <span className="text-red-700 font-medium">Save failed</span>
                )}
                {saveState === 'conflict' && (
                  <span className="text-red-800 font-semibold">Conflict detected</span>
                )}
                {loadedArticle && (
                  <span className="tabular-nums">
                    v{loadedArticle.version} · lock #{loadedArticle.lockVersion ?? loadedArticle.version ?? 1}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="min-h-[40px] px-3.5 rounded-lg border border-line bg-cream text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Preview</span>
            </button>
            {canEditLoadedArticle && (
              <button
                type="button"
                disabled={saveState === 'saving' || submitting}
                onClick={() => void handleManualSave()}
                className="min-h-[40px] px-4 rounded-lg border border-burgundy/40 bg-cream-warm text-xs font-medium text-burgundy hover:bg-burgundy/10 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{loadedArticle?.status === 'published' ? 'Save Revision' : 'Save Draft'}</span>
              </button>
            )}
            {(editingId === 'new' ? caps.canSubmitReview : canSubmitLoadedArticle) && (
              <button
                type="button"
                disabled={submitting || saveState === 'saving'}
                onClick={() => void handleSubmitForReview()}
                className="min-h-[40px] px-4 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Submit for Review</span>
              </button>
            )}
          </div>
        </div>

        {/* Notices */}
        {recoveredDraftInfo && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Recovered local draft</strong> saved at {formatDate(recoveredDraftInfo)}. Review
              your edits and save to commit them to the server.
            </span>
            <button
              type="button"
              onClick={() => {
                clearLocalArticleDraft(currentUid, localDraftKey);
                setRecoveredDraftInfo(null);
                if (loadedArticle) setForm(articleToForm(loadedArticle));
                else setForm(EMPTY_FORM);
                setDirty(false);
                setSaveState('idle');
              }}
              className="underline font-semibold cursor-pointer"
            >
              Discard local recovery
            </button>
          </div>
        )}

        {conflictBanner && loadedArticle && (
          <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-3 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              Another session modified this article. Your edits are kept in browser recovery storage.
            </span>
            <button
              type="button"
              onClick={() => {
                clearLocalArticleDraft(currentUid, loadedArticle.id);
                void openEditor(loadedArticle.id);
              }}
              className="underline font-semibold cursor-pointer"
            >
              Reload latest version
            </button>
          </div>
        )}

        {loadedArticle?.status === 'rejected' && loadedArticle.rejectionReason && (
          <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-3.5 text-xs text-red-900 space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              Reviewer Feedback (Preserved)
            </p>
            <p className="leading-relaxed">{loadedArticle.rejectionReason}</p>
          </div>
        )}

        {saveMessage && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
              saveState === 'error' || saveState === 'conflict'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-cream-warm border-burgundy/25 text-burgundy'
            }`}
          >
            <span>{saveMessage}</span>
            <button
              type="button"
              onClick={() => setSaveMessage(null)}
              aria-label="Dismiss message"
              className="cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {validationErrors.length > 0 && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-900 space-y-1">
            <p className="font-semibold">Please fix these items before saving or submitting:</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {validationErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {!canEditLoadedArticle && !loadingArticle && (
          <div className="rounded-xl bg-cream-warm border border-line px-4 py-3 text-xs text-ink-muted flex items-center gap-2">
            <Lock className="w-4 h-4 text-burgundy shrink-0" aria-hidden="true" />
            <span>
              Read-only view. Your role or the current lifecycle status does not allow direct editing
              of this article.
            </span>
          </div>
        )}

        {loadingArticle ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-ink-muted">
            <Loader2 className="w-5 h-5 animate-spin text-burgundy" aria-hidden="true" />
            Loading article…
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Primary Editorial Column */}
            <div className="xl:col-span-8 space-y-5">
              {/* Basic Information */}
              <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                <h3 className="font-editorial text-xl font-medium text-burgundy">
                  Basic Information
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="block text-xs text-ink-muted md:col-span-2">
                    Article Title *
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.title}
                      onChange={(e) => updateField('title', e.target.value)}
                      placeholder="e.g., e-Tourist Visa Overview for International Visitors"
                      maxLength={160}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    URL Slug * (lowercase, digits, hyphens)
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.slug}
                      onChange={(e) => updateField('slug', e.target.value.toLowerCase())}
                      placeholder="e-tourist-visa-overview"
                      maxLength={120}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Category *
                    <select
                      disabled={!canEditLoadedArticle}
                      value={form.category}
                      onChange={(e) => updateField('category', e.target.value as CmsCategorySlug)}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    >
                      {CMS_CATEGORIES_TAXONOMY.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs text-ink-muted md:col-span-2">
                    Short Description * ({form.summary.length}/600)
                    <textarea
                      disabled={!canEditLoadedArticle}
                      value={form.summary}
                      onChange={(e) => updateField('summary', e.target.value)}
                      rows={2}
                      maxLength={600}
                      placeholder="Concise summary shown in search results and at the top of the public guide."
                      className="mt-1 w-full p-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Publication Language
                    <select
                      disabled={!canEditLoadedArticle}
                      value={form.language}
                      onChange={(e) => updateField('language', e.target.value)}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    >
                      {CMS_LANGUAGE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Featured Image URL (optional, HTTPS only)
                    <input
                      type="url"
                      disabled={!canEditLoadedArticle}
                      value={form.featuredImageUrl}
                      onChange={(e) => updateField('featuredImageUrl', e.target.value)}
                      placeholder="https://..."
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-60"
                    />
                  </label>
                </div>
              </section>

              {/* Rich-Text Body Editor */}
              <section className="space-y-2">
                <h3 className="font-editorial text-xl font-medium text-burgundy">
                  Article Content Body *
                </h3>
                <RichTextEditor
                  value={form.content}
                  onChange={(next) => updateField('content', next)}
                  disabled={!canEditLoadedArticle}
                />
              </section>

              {/* Applicability */}
              <section className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="font-editorial text-xl font-medium text-burgundy">
                    Traveller Applicability
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Never infer nationality-based legal eligibility without verified official source
                    evidence.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="block text-xs text-ink-muted">
                    General Traveller Guidance / Group
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.travellerGroup}
                      onChange={(e) => updateField('travellerGroup', e.target.value)}
                      placeholder="e.g., All international air arrivals"
                      maxLength={120}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Relevant Nationalities (comma-separated)
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.nationalityText}
                      onChange={(e) => updateField('nationalityText', e.target.value)}
                      placeholder="Leave blank if general"
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Country of Residence (if applicable, comma-separated)
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.residenceText}
                      onChange={(e) => updateField('residenceText', e.target.value)}
                      placeholder="Leave blank if general"
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink disabled:opacity-60"
                    />
                  </label>

                  <label className="block text-xs text-ink-muted">
                    Travel Purpose (comma-separated)
                    <input
                      type="text"
                      disabled={!canEditLoadedArticle}
                      value={form.travelPurposeText}
                      onChange={(e) => updateField('travelPurposeText', e.target.value)}
                      placeholder="e.g., Tourism, Business, Medical"
                      className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-line bg-cream text-sm text-ink disabled:opacity-60"
                    />
                  </label>
                </div>
              </section>
            </div>

            {/* Right Metadata Sidebar */}
            <div className="xl:col-span-4 space-y-5">
              {/* Official Source Validation */}
              <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-editorial text-xl font-medium text-burgundy">
                    Official Source
                  </h3>
                  <span
                    className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                      SOURCE_BADGE_CLASSES[loadedArticle?.sourceVerificationStatus ?? 'unverified']
                    }`}
                  >
                    {loadedArticle?.sourceVerificationStatus === 'verified' ? (
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {labelize(loadedArticle?.sourceVerificationStatus ?? 'unverified')}
                  </span>
                </div>

                <label className="block text-xs text-ink-muted">
                  Official Authority *
                  <input
                    type="text"
                    list="cms-priority-authorities"
                    disabled={!canEditLoadedArticle}
                    value={form.officialSourceAuthority}
                    onChange={(e) => updateField('officialSourceAuthority', e.target.value)}
                    placeholder="e.g., Bureau of Immigration"
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                  <datalist id="cms-priority-authorities">
                    {CMS_PRIORITY_AUTHORITIES.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </label>

                <label className="block text-xs text-ink-muted">
                  Official Source Title * (for submission)
                  <input
                    type="text"
                    disabled={!canEditLoadedArticle}
                    value={form.officialSourceTitle}
                    onChange={(e) => updateField('officialSourceTitle', e.target.value)}
                    placeholder="e.g., e-Visa Instructions Portal"
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                </label>

                <label className="block text-xs text-ink-muted">
                  Official Source URL * (HTTPS required)
                  <input
                    type="url"
                    disabled={!canEditLoadedArticle}
                    value={form.officialSourceUrl}
                    onChange={(e) => updateField('officialSourceUrl', e.target.value)}
                    placeholder="https://indianvisaonline.gov.in/"
                    className="mt-1 w-full min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                </label>

                {form.officialSourceUrl.trim() && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                      sourceInspection.valid
                        ? 'bg-cream-warm border-line text-ink-muted'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    {sourceInspection.valid ? (
                      <>
                        <p className="font-medium text-ink">Domain: {sourceInspection.domain}</p>
                        <p>
                          Human verification required — domain extensions alone do not verify an
                          official government source.
                        </p>
                      </>
                    ) : (
                      <p className="font-medium">{sourceInspection.error}</p>
                    )}
                  </div>
                )}

                <label className="block text-xs text-ink-muted">
                  Additional Reference URLs (one HTTPS URL per line)
                  <textarea
                    disabled={!canEditLoadedArticle}
                    value={form.additionalUrlsText}
                    onChange={(e) => updateField('additionalUrlsText', e.target.value)}
                    rows={3}
                    placeholder="https://www.cbic.gov.in/..."
                    className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream text-xs font-mono text-ink disabled:opacity-60"
                  />
                </label>

                {/* Phase 3.3 Registered Official Sources Multi-Linker */}
                <div className="pt-3 border-t border-line space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-burgundy">
                      Linked Official Sources ({form.linkedSourceIds.length})
                    </p>
                    <span className="text-[10px] text-ink-muted">From Source Registry</span>
                  </div>

                  {form.linkedSourceIds.length > 0 && (
                    <div className="space-y-1.5">
                      {form.linkedSourceIds.map((sid) => {
                        const matched = registrySources.find((s) => s.id === sid);
                        const isPrimary = form.sourceId === sid;
                        return (
                          <div
                            key={sid}
                            className="rounded-lg border border-line bg-cream p-2.5 text-[11px] space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-medium text-ink truncate">
                                  {matched ? matched.resourceTitle : `Source ID: ${sid}`}
                                </p>
                                {matched && (
                                  <p className="text-ink-muted truncate">
                                    {matched.authorityName} ·{' '}
                                    <span className={SOURCE_BADGE_CLASSES[matched.verificationStatus] ?? ''}>
                                      {labelize(matched.verificationStatus)}
                                    </span>
                                    {matched.lastVerifiedDate
                                      ? ` · Verified ${matched.lastVerifiedDate}`
                                      : ''}
                                  </p>
                                )}
                              </div>
                              {canEditLoadedArticle && (
                                <button
                                  type="button"
                                  aria-label="Unlink source"
                                  onClick={() => {
                                    updateField(
                                      'linkedSourceIds',
                                      form.linkedSourceIds.filter((id) => id !== sid)
                                    );
                                    if (isPrimary) {
                                      updateField('sourceId', null);
                                    }
                                  }}
                                  className="text-ink-muted hover:text-red-700 shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                            {matched && (
                              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                                <a
                                  href={matched.officialUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-burgundy hover:underline inline-flex items-center gap-1"
                                >
                                  Open portal
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                                {matched.reviewState !== 'up_to_date' && (
                                  <span className="text-amber-800 font-medium">
                                    {labelize(matched.reviewState)}
                                  </span>
                                )}
                                {canEditLoadedArticle && !isPrimary && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateField('sourceId', matched.id);
                                      updateField('officialSourceAuthority', matched.authorityName);
                                      updateField('officialSourceTitle', matched.resourceTitle);
                                      updateField('officialSourceUrl', matched.officialUrl);
                                    }}
                                    className="text-burgundy hover:underline"
                                  >
                                    Set as primary
                                  </button>
                                )}
                                {isPrimary && (
                                  <span className="font-semibold text-burgundy">Primary</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {canEditLoadedArticle && (
                    <div className="space-y-2">
                      <input
                        type="search"
                        value={sourcePickerQuery}
                        onChange={(e) => setSourcePickerQuery(e.target.value)}
                        placeholder="Search registered sources to attach..."
                        className="w-full min-h-[36px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
                      />
                      {registrySources.length === 0 ? (
                        <p className="text-[11px] text-ink-muted">
                          No registered sources available yet. You can still enter HTTPS source
                          details above or register sources in Official Sources.
                        </p>
                      ) : (
                        <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                          {registrySources
                            .filter((s) => {
                              if (form.linkedSourceIds.includes(s.id)) return false;
                              const term = sourcePickerQuery.trim().toLowerCase();
                              if (!term) return true;
                              return (
                                s.resourceTitle.toLowerCase().includes(term) ||
                                s.authorityName.toLowerCase().includes(term) ||
                                s.sourceDomain.toLowerCase().includes(term)
                              );
                            })
                            .slice(0, 8)
                            .map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  const nextIds = [...form.linkedSourceIds, s.id].slice(0, 15);
                                  updateField('linkedSourceIds', nextIds);
                                  if (!form.sourceId) {
                                    updateField('sourceId', s.id);
                                    if (!form.officialSourceAuthority.trim()) {
                                      updateField('officialSourceAuthority', s.authorityName);
                                    }
                                    if (!form.officialSourceTitle.trim()) {
                                      updateField('officialSourceTitle', s.resourceTitle);
                                    }
                                    if (!form.officialSourceUrl.trim()) {
                                      updateField('officialSourceUrl', s.officialUrl);
                                    }
                                  }
                                }}
                                className="w-full text-left rounded-lg border border-line bg-cream hover:border-burgundy/40 px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                              >
                                <span className="min-w-0 truncate">
                                  <strong className="text-ink">{s.resourceTitle}</strong>
                                  <span className="block text-ink-muted truncate">
                                    {s.authorityName} · {labelize(s.verificationStatus)}
                                  </span>
                                </span>
                                <Plus className="w-3.5 h-3.5 text-burgundy shrink-0" aria-hidden="true" />
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs text-ink-muted">
                    Source Pub Date
                    <input
                      type="date"
                      disabled={!canEditLoadedArticle}
                      value={form.sourcePublicationDate}
                      onChange={(e) => updateField('sourcePublicationDate', e.target.value)}
                      className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                    />
                  </label>
                  <label className="block text-xs text-ink-muted">
                    Last Verified
                    <input
                      type="date"
                      disabled={!canEditLoadedArticle}
                      value={form.lastVerifiedDate}
                      onChange={(e) => updateField('lastVerifiedDate', e.target.value)}
                      className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                    />
                  </label>
                  <label className="block text-xs text-ink-muted">
                    Next Review Date
                    <input
                      type="date"
                      disabled={!canEditLoadedArticle}
                      value={form.nextReviewDate}
                      onChange={(e) => updateField('nextReviewDate', e.target.value)}
                      className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                    />
                  </label>
                  <label className="block text-xs text-ink-muted">
                    Frequency
                    <select
                      disabled={!canEditLoadedArticle}
                      value={form.reviewFrequency}
                      onChange={(e) =>
                        updateField('reviewFrequency', e.target.value as CmsReviewFrequency)
                      }
                      className="mt-1 w-full min-h-[38px] px-2 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                    >
                      {CMS_REVIEW_FREQUENCIES.map((freq) => (
                        <option key={freq} value={freq}>
                          {labelize(freq)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>

              {/* Administrative Info */}
              <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3.5">
                <h3 className="font-editorial text-xl font-medium text-burgundy">
                  Administrative Details
                </h3>

                <div className="text-xs text-ink-muted space-y-1 bg-cream rounded-lg border border-line p-3">
                  <p>
                    Author:{' '}
                    <span className="font-mono text-ink">
                      {loadedArticle?.authorId ?? currentUid}
                    </span>
                  </p>
                  <p>
                    Status:{' '}
                    <span className="font-semibold text-burgundy">
                      {labelize(loadedArticle?.status ?? 'draft')}
                    </span>
                  </p>
                  <p>
                    Approval:{' '}
                    <span className="font-medium text-ink">
                      {labelize(loadedArticle?.approvalStatus ?? 'pending')}
                    </span>
                  </p>
                </div>

                <label className="block text-xs text-ink-muted">
                  Assigned Reviewer UID (optional)
                  <input
                    type="text"
                    disabled={!canEditLoadedArticle}
                    value={form.reviewerId}
                    onChange={(e) => updateField('reviewerId', e.target.value)}
                    placeholder="Reviewer account ID"
                    className="mt-1 w-full min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs font-mono text-ink disabled:opacity-60"
                  />
                </label>

                <label className="block text-xs text-ink-muted">
                  Change Explanation{' '}
                  {loadedArticle?.status === 'published' ? '(required for published edits)' : '(optional)'}
                  <textarea
                    disabled={!canEditLoadedArticle}
                    value={form.changeExplanation}
                    onChange={(e) => updateField('changeExplanation', e.target.value)}
                    rows={2}
                    maxLength={600}
                    placeholder="Summarize what changed and why."
                    className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                </label>

                <label className="block text-xs text-ink-muted">
                  Internal Editorial Notes (Private — never shown publicly)
                  <textarea
                    disabled={!canEditLoadedArticle}
                    value={form.internalNotes}
                    onChange={(e) => updateField('internalNotes', e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Verification notes or reviewer questions..."
                    className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                </label>

                <label className="block text-xs text-ink-muted">
                  Public Disclaimer Override (optional)
                  <textarea
                    disabled={!canEditLoadedArticle}
                    value={form.disclaimer}
                    onChange={(e) => updateField('disclaimer', e.target.value)}
                    rows={2}
                    maxLength={400}
                    placeholder="Leave blank to use the standard India Visit disclaimer."
                    className="mt-1 w-full p-2.5 rounded-lg border border-line bg-cream text-xs text-ink disabled:opacity-60"
                  />
                </label>
              </section>

              {/* Version History */}
              {loadedArticle && (
                <section className="rounded-2xl bg-cream-light border border-line p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-burgundy">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4" aria-hidden="true" />
                      <h3 className="font-editorial text-lg font-medium">Version History</h3>
                    </div>
                    {onOpenHistory && (
                      <button
                        type="button"
                        onClick={() => onOpenHistory(loadedArticle.id)}
                        className="text-[11px] font-medium text-burgundy underline underline-offset-4 hover:text-terracotta cursor-pointer"
                      >
                        View Full History
                      </button>
                    )}
                  </div>
                  {versions.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      Version snapshots appear automatically after server saves.
                    </p>
                  ) : (
                    <ul className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                      {versions.map((ver) => (
                        <li
                          key={ver.id}
                          className="rounded-lg border border-line bg-cream p-2.5 text-[11px] space-y-0.5"
                        >
                          <p className="font-semibold text-burgundy">
                            v{ver.versionNumber} · {labelize(ver.approvalStatus)}
                          </p>
                          <p className="text-ink">{ver.changeExplanation}</p>
                          <p className="text-ink-muted">
                            {formatDate(ver.createdAt)} · {ver.changedFields.join(', ')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          </div>
        )}

        <ArticlePreviewModal
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          article={{
            title: form.title,
            summary: form.summary,
            content: form.content,
            category: form.category,
            language: form.language,
            featuredImageUrl: form.featuredImageUrl || null,
            travellerGroup: form.travellerGroup || undefined,
            nationalityApplicability: splitCsv(form.nationalityText),
            residenceApplicability: splitCsv(form.residenceText),
            travelPurposeApplicability: splitCsv(form.travelPurposeText),
            officialSourceAuthority: form.officialSourceAuthority,
            officialSourceTitle: form.officialSourceTitle || undefined,
            officialSourceUrl: form.officialSourceUrl,
            additionalReferenceUrls: splitLines(form.additionalUrlsText),
            sourceVerificationStatus: loadedArticle?.sourceVerificationStatus ?? 'unverified',
            sourcePublicationDate: form.sourcePublicationDate || undefined,
            lastVerifiedDate: form.lastVerifiedDate || undefined,
            disclaimer: form.disclaimer || undefined,
            status: loadedArticle?.status ?? 'draft',
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // ARTICLE MANAGEMENT LIST VIEW
  // =========================================================================
  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta">
            /admin/information-centre/articles
          </p>
          <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
            Article Management
          </h2>
          <p className="text-xs text-ink-muted mt-1">
            Create, edit, preview, validate official sources, and submit traveller guidance for
            independent review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void fetchList(currentCursor)}
            className="min-h-[42px] px-3.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {caps.canCreateDraft && (
            <button
              type="button"
              onClick={() => {
                setEditingId('new');
                onRouteChange('new');
              }}
              className="min-h-[42px] px-4 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Create Article</span>
            </button>
          )}
        </div>
      </div>

      {listRulesStatus === 'pending_deployment' && (
        <div className="rounded-xl bg-cream-warm border border-terracotta/40 px-4 py-3 text-xs text-ink leading-relaxed">
          <strong className="text-burgundy">Backend Article Store Pending Deployment:</strong>{' '}
          No articles are fabricated. Once Phase 3 rules are deployed or Admin Firestore is enabled,
          stored articles will appear here. You can still open{' '}
          {caps.canCreateDraft ? (
            <button
              type="button"
              onClick={() => {
                setEditingId('new');
                onRouteChange('new');
              }}
              className="underline font-semibold text-burgundy cursor-pointer"
            >
              Create Article
            </button>
          ) : (
            <strong>Create Article</strong>
          )}{' '}
          to draft locally, preview, and verify source formatting.
        </div>
      )}

      {listNotice && (
        <div className="rounded-xl bg-cream-warm border border-burgundy/25 px-4 py-2.5 text-xs text-burgundy flex items-center justify-between gap-2">
          <span>{listNotice}</span>
          <button
            type="button"
            onClick={() => setListNotice(null)}
            aria-label="Dismiss notice"
            className="cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search & Filter Controls */}
      <section
        aria-label="Filter and search articles"
        className="rounded-2xl bg-cream-light border border-line p-4 sm:p-5 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setCursorStack([undefined]);
              }}
              placeholder="Search title, slug, summary, or authority…"
              aria-label="Search articles"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-line bg-cream text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={filterCategory}
            onChange={(e) => {
              setFilterCategory(e.target.value);
              setCursorStack([undefined]);
            }}
            className="md:col-span-3 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
          >
            <option value="">All Categories (12)</option>
            {CMS_CATEGORIES_TAXONOMY.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setCursorStack([undefined]);
            }}
            className="md:col-span-2 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
          >
            <option value="">All Statuses</option>
            {CMS_CONTENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {labelize(st)}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort articles"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':') as [typeof sortBy, 'asc' | 'desc'];
              setSortBy(field);
              setSortOrder(dir);
              setCursorStack([undefined]);
            }}
            className="md:col-span-3 min-h-[40px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
          >
            <option value="updatedAt:desc">Last Modified (Newest)</option>
            <option value="updatedAt:asc">Last Modified (Oldest)</option>
            <option value="title:asc">Title (A → Z)</option>
            <option value="title:desc">Title (Z → A)</option>
            <option value="lastVerifiedDate:desc">Last Verified (Newest)</option>
            <option value="createdAt:desc">Created Date (Newest)</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {role !== 'content_editor' && (
            <input
              type="text"
              value={filterAuthor}
              onChange={(e) => {
                setFilterAuthor(e.target.value);
                setCursorStack([undefined]);
              }}
              placeholder="Filter by Author UID"
              aria-label="Filter by author ID"
              className="min-h-[38px] px-3 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          )}
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <span className="shrink-0">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setCursorStack([undefined]);
              }}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <span className="shrink-0">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setCursorStack([undefined]);
              }}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-line bg-cream text-xs text-ink"
            />
          </label>
        </div>
      </section>

      {/* Results Table (Desktop) & Cards (Mobile) */}
      <section className="rounded-2xl bg-cream-light border border-line overflow-hidden">
        {loadingList ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin text-burgundy" aria-hidden="true" />
            Loading stored articles…
          </div>
        ) : articles.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileEdit className="w-8 h-8 text-ink-muted/60 mx-auto" aria-hidden="true" />
            <p className="font-editorial text-xl text-burgundy">No articles found</p>
            <p className="text-xs text-ink-muted max-w-md mx-auto">
              No stored articles match your current filters. Source:{" "}
              <strong>{listDataSource === 'backend_api' ? 'Backend API' : 'Firestore Client'}</strong>.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-cream border-b border-line text-ink-muted">
                    <th className="py-3 px-4 font-medium">Article Title</th>
                    <th className="py-3 px-3 font-medium">Category</th>
                    <th className="py-3 px-3 font-medium">Author</th>
                    <th className="py-3 px-3 font-medium">Modified</th>
                    <th className="py-3 px-3 font-medium">Last Verified</th>
                    <th className="py-3 px-3 font-medium">Reviewer</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium">Source</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {articles.map((art) => {
                    const editable =
                      caps.canEditAny ||
                      (caps.canEditOwnDraft &&
                        art.authorId === currentUid &&
                        (art.status === 'draft' || art.status === 'rejected'));
                    const submittable =
                      caps.canSubmitReview &&
                      (art.status === 'draft' || art.status === 'rejected') &&
                      (caps.canEditAny || art.authorId === currentUid);

                    return (
                      <tr key={art.id} className="border-b border-line/60 last:border-b-0 hover:bg-cream-warm/40">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(art.id);
                              onRouteChange(art.id);
                            }}
                            className="font-semibold text-burgundy hover:underline text-left cursor-pointer"
                          >
                            {art.title}
                          </button>
                          <p className="text-[11px] text-ink-muted font-mono">/{art.slug}</p>
                        </td>
                        <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                          {categoryName(art.category)}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-ink-muted">
                          {art.authorId || '—'}
                        </td>
                        <td className="py-3 px-3 text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDate(art.updatedAt)}
                        </td>
                        <td className="py-3 px-3 text-ink-muted tabular-nums whitespace-nowrap">
                          {art.lastVerifiedDate ?? '—'}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-ink-muted">
                          {art.reviewerId || '—'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                              STATUS_BADGE_CLASSES[art.status]
                            }`}
                          >
                            {labelize(art.status)}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                              SOURCE_BADGE_CLASSES[art.sourceVerificationStatus ?? 'unverified']
                            }`}
                          >
                            {art.sourceVerificationStatus === 'verified' ? (
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {labelize(art.sourceVerificationStatus ?? 'unverified')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setListPreviewArticle(art)}
                              title="Preview"
                              aria-label={`Preview ${art.title}`}
                              className="min-h-[32px] px-2 rounded-md border border-line text-ink-muted hover:text-burgundy hover:bg-cream cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(art.id);
                                onRouteChange(art.id);
                              }}
                              className="min-h-[32px] px-2.5 rounded-md border border-line text-burgundy hover:bg-cream cursor-pointer font-medium"
                            >
                              {editable ? 'Edit' : 'View'}
                            </button>
                            {submittable && (
                              <button
                                type="button"
                                disabled={busyListSubmitId === art.id}
                                onClick={() => void handleQuickListSubmit(art)}
                                className="min-h-[32px] px-2.5 rounded-md bg-burgundy text-cream hover:bg-burgundy-deep cursor-pointer font-medium disabled:opacity-50"
                              >
                                {busyListSubmitId === art.id ? 'Sending…' : 'Submit'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="lg:hidden divide-y divide-line">
              {articles.map((art) => {
                const editable =
                  caps.canEditAny ||
                  (caps.canEditOwnDraft &&
                    art.authorId === currentUid &&
                    (art.status === 'draft' || art.status === 'rejected'));
                const submittable =
                  caps.canSubmitReview &&
                  (art.status === 'draft' || art.status === 'rejected') &&
                  (caps.canEditAny || art.authorId === currentUid);

                return (
                  <div key={art.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-sm text-burgundy truncate">{art.title}</h3>
                        <p className="text-[11px] text-ink-muted">
                          {categoryName(art.category)} · Modified {formatDate(art.updatedAt)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                          STATUS_BADGE_CLASSES[art.status]
                        }`}
                      >
                        {labelize(art.status)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-muted">
                      <span>Author: {art.authorId || '—'}</span>
                      <span>Verified: {art.lastVerifiedDate ?? '—'}</span>
                      <span className={SOURCE_BADGE_CLASSES[art.sourceVerificationStatus ?? 'unverified']}>
                        Source: {labelize(art.sourceVerificationStatus ?? 'unverified')}
                      </span>
                      {art.reviewerId && <span>Reviewer: {art.reviewerId}</span>}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setListPreviewArticle(art)}
                        className="min-h-[38px] px-3 rounded-lg border border-line text-xs font-medium text-burgundy inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(art.id);
                          onRouteChange(art.id);
                        }}
                        className="min-h-[38px] px-3 rounded-lg border border-line text-xs font-medium text-burgundy cursor-pointer"
                      >
                        {editable ? 'Edit' : 'View'}
                      </button>
                      {submittable && (
                        <button
                          type="button"
                          disabled={busyListSubmitId === art.id}
                          onClick={() => void handleQuickListSubmit(art)}
                          className="min-h-[38px] px-3 rounded-lg bg-burgundy text-cream text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          Submit for Review
                        </button>
                      )}
                      {inspectSourceUrl(art.officialSourceUrl).valid && (
                        <a
                          href={art.officialSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-lg border border-line text-xs text-ink-muted inline-flex items-center gap-1"
                        >
                          Source
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-line bg-cream flex items-center justify-between gap-3 text-xs text-ink-muted">
              <span className="tabular-nums">
                Page {cursorStack.length} · Showing {articles.length} record
                {articles.length === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cursorStack.length <= 1 || loadingList}
                  onClick={() => setCursorStack((prev) => prev.slice(0, -1))}
                  className="min-h-[36px] px-3 rounded-lg border border-line text-burgundy inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={!hasMore || !nextCursor || loadingList}
                  onClick={() => {
                    if (nextCursor) {
                      setCursorStack((prev) => [...prev, nextCursor]);
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-lg border border-line text-burgundy inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {listPreviewArticle && (
        <ArticlePreviewModal
          open={Boolean(listPreviewArticle)}
          onClose={() => setListPreviewArticle(null)}
          article={listPreviewArticle}
        />
      )}
    </div>
  );
}
