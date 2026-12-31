import { extractPlainText } from './richText';

export interface ContentDiffLine {
  kind: 'added' | 'removed' | 'unchanged';
  text: string;
}

export interface ArticleFieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

function splitMeaningfulBlocks(raw: string): string[] {
  const withBreaks = (raw ?? '')
    .replace(/<\/(p|h1|h2|h3|li|tr|blockquote|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');
  const plain = extractPlainText(withBreaks);
  // Preserve sentence/paragraph boundaries cleanly for human review
  const chunks = plain
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return chunks.length > 0 ? chunks : plain ? [plain] : [];
}

/**
 * Deterministic LCS-based block diff for Phase 3.4 reviewer content comparison.
 * Operates strictly on extracted plain text (zero raw HTML injection).
 */
export function computeContentDiff(previousHtml: string, currentHtml: string): ContentDiffLine[] {
  const a = splitMeaningfulBlocks(previousHtml);
  const b = splitMeaningfulBlocks(currentHtml);

  const m = a.length;
  const n = b.length;

  // Guard against extreme pathological sizes on very large inputs
  if (m * n > 250000) {
    const out: ContentDiffLine[] = [];
    for (const line of a) out.push({ kind: 'removed', text: line });
    for (const line of b) out.push({ kind: 'added', text: line });
    return out;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: ContentDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'unchanged', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'removed', text: a[i] });
      i += 1;
    } else {
      lines.push({ kind: 'added', text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ kind: 'removed', text: a[i] });
    i += 1;
  }
  while (j < n) {
    lines.push({ kind: 'added', text: b[j] });
    j += 1;
  }
  return lines;
}

export function summarizeDiffCounts(lines: ContentDiffLine[]): {
  added: number;
  removed: number;
  unchanged: number;
} {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const line of lines) {
    if (line.kind === 'added') added += 1;
    else if (line.kind === 'removed') removed += 1;
    else unchanged += 1;
  }
  return { added, removed, unchanged };
}

export interface SideBySideDiffRow {
  leftKind: 'removed' | 'unchanged' | 'empty';
  leftText: string;
  rightKind: 'added' | 'unchanged' | 'empty';
  rightText: string;
}

export interface VersionComparableSnapshot {
  versionNumber?: number;
  title?: string;
  slug?: string;
  summary?: string;
  category?: string;
  language?: string;
  content: string;
  travellerGroup?: string;
  nationalityApplicability?: string[];
  residenceApplicability?: string[];
  travelPurposeApplicability?: string[];
  officialSourceAuthority?: string;
  officialSourceTitle?: string;
  officialSourceUrl?: string;
  additionalReferenceUrls?: string[];
  linkedSourceIds?: string[];
  sourceVerificationStatus?: string;
  lastVerifiedDate?: string;
  nextReviewDate?: string;
  reviewFrequency?: string;
  disclaimer?: string;
}

export interface StructuredVersionDiff {
  contentLines: ContentDiffLine[];
  sideBySideRows: SideBySideDiffRow[];
  counts: { added: number; removed: number; unchanged: number };
  headingChanges: { added: string[]; removed: string[] };
  metadataChanges: ArticleFieldDiff[];
  sourceChanges: ArticleFieldDiff[];
  applicabilityChanges: ArticleFieldDiff[];
  hasAnyChange: boolean;
}

function extractHeadings(html: string): string[] {
  const out: string[] = [];
  const regex = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html ?? '')) !== null) {
    const clean = extractPlainText(match[1]).trim();
    if (clean) out.push(clean);
  }
  return out;
}

function formatList(val?: string[]): string {
  return Array.isArray(val) && val.length > 0 ? val.join(', ') : '—';
}

function diffFieldList(
  fromSnap: VersionComparableSnapshot,
  toSnap: VersionComparableSnapshot,
  specs: Array<{
    field: string;
    label: string;
    read: (s: VersionComparableSnapshot) => string;
  }>
): ArticleFieldDiff[] {
  const changes: ArticleFieldDiff[] = [];
  for (const spec of specs) {
    const before = spec.read(fromSnap);
    const after = spec.read(toSnap);
    if (before !== after) {
      changes.push({ field: spec.field, label: spec.label, before, after });
    }
  }
  return changes;
}

/**
 * Aligns unified diff lines into side-by-side comparison rows so removed & added
 * paragraphs appear adjacent to each other.
 */
export function buildSideBySideRows(lines: ContentDiffLine[]): SideBySideDiffRow[] {
  const rows: SideBySideDiffRow[] = [];
  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];
    if (line.kind === 'unchanged') {
      rows.push({
        leftKind: 'unchanged',
        leftText: line.text,
        rightKind: 'unchanged',
        rightText: line.text,
      });
      idx += 1;
      continue;
    }
    const removed: string[] = [];
    const added: string[] = [];
    while (idx < lines.length && lines[idx].kind === 'removed') {
      removed.push(lines[idx].text);
      idx += 1;
    }
    while (idx < lines.length && lines[idx].kind === 'added') {
      added.push(lines[idx].text);
      idx += 1;
    }
    const maxLen = Math.max(removed.length, added.length);
    for (let k = 0; k < maxLen; k += 1) {
      rows.push({
        leftKind: k < removed.length ? 'removed' : 'empty',
        leftText: k < removed.length ? removed[k] : '',
        rightKind: k < added.length ? 'added' : 'empty',
        rightText: k < added.length ? added[k] : '',
      });
    }
  }
  return rows;
}

/**
 * Compares any two article version snapshots across content, headings, metadata,
 * official source references, and traveller applicability with zero HTML injection.
 */
export function compareArticleSnapshots(
  fromSnap: VersionComparableSnapshot,
  toSnap: VersionComparableSnapshot
): StructuredVersionDiff {
  const contentLines = computeContentDiff(fromSnap.content ?? '', toSnap.content ?? '');
  const sideBySideRows = buildSideBySideRows(contentLines);
  const counts = summarizeDiffCounts(contentLines);

  const fromHeadings = extractHeadings(fromSnap.content ?? '');
  const toHeadings = extractHeadings(toSnap.content ?? '');
  const headingChanges = {
    added: toHeadings.filter((h) => !fromHeadings.includes(h)),
    removed: fromHeadings.filter((h) => !toHeadings.includes(h)),
  };

  const metadataChanges = diffFieldList(fromSnap, toSnap, [
    { field: 'title', label: 'Title', read: (s) => s.title || '—' },
    { field: 'slug', label: 'URL Slug', read: (s) => s.slug || '—' },
    { field: 'summary', label: 'Summary', read: (s) => s.summary || '—' },
    { field: 'category', label: 'Category', read: (s) => s.category || '—' },
    { field: 'language', label: 'Language', read: (s) => s.language || '—' },
    { field: 'reviewFrequency', label: 'Review Frequency', read: (s) => s.reviewFrequency || '—' },
    { field: 'lastVerifiedDate', label: 'Last Verified Date', read: (s) => s.lastVerifiedDate || '—' },
    { field: 'nextReviewDate', label: 'Next Review Date', read: (s) => s.nextReviewDate || '—' },
    { field: 'disclaimer', label: 'Disclaimer', read: (s) => s.disclaimer || '—' },
  ]);

  const sourceChanges = diffFieldList(fromSnap, toSnap, [
    { field: 'officialSourceAuthority', label: 'Source Authority', read: (s) => s.officialSourceAuthority || '—' },
    { field: 'officialSourceTitle', label: 'Source Title', read: (s) => s.officialSourceTitle || '—' },
    { field: 'officialSourceUrl', label: 'Primary Official URL', read: (s) => s.officialSourceUrl || '—' },
    { field: 'additionalReferenceUrls', label: 'Additional URLs', read: (s) => formatList(s.additionalReferenceUrls) },
    { field: 'linkedSourceIds', label: 'Linked Registry Sources', read: (s) => formatList(s.linkedSourceIds) },
    { field: 'sourceVerificationStatus', label: 'Source Verification', read: (s) => s.sourceVerificationStatus || '—' },
  ]);

  const applicabilityChanges = diffFieldList(fromSnap, toSnap, [
    { field: 'travellerGroup', label: 'Traveller Group', read: (s) => s.travellerGroup || '—' },
    { field: 'nationalityApplicability', label: 'Nationalities', read: (s) => formatList(s.nationalityApplicability) },
    { field: 'residenceApplicability', label: 'Residence Countries', read: (s) => formatList(s.residenceApplicability) },
    { field: 'travelPurposeApplicability', label: 'Travel Purposes', read: (s) => formatList(s.travelPurposeApplicability) },
  ]);

  const hasAnyChange =
    counts.added > 0 ||
    counts.removed > 0 ||
    headingChanges.added.length > 0 ||
    headingChanges.removed.length > 0 ||
    metadataChanges.length > 0 ||
    sourceChanges.length > 0 ||
    applicabilityChanges.length > 0;

  return {
    contentLines,
    sideBySideRows,
    counts,
    headingChanges,
    metadataChanges,
    sourceChanges,
    applicabilityChanges,
    hasAnyChange,
  };
}

