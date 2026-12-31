import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  BookOpen,
  Columns2,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  Info,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pilcrow,
  Redo2,
  ShieldAlert,
  Table2,
  Undo2,
  X,
} from 'lucide-react';
import { SafeRichTextRenderer } from '@/src/components/admin/SafeRichTextRenderer';
import {
  containsUnsafeRichTextPayload,
  extractPlainText,
  normalizeHttpsUrl,
  sanitizeRichTextHtml,
} from '@/shared/utils/richText';

interface RichTextEditorProps {
  id?: string;
  value: string;
  onChange: (nextHtml: string) => void;
  disabled?: boolean;
  maxLength?: number;
}

type EditorMode = 'write' | 'split' | 'preview';

const MAX_HISTORY = 50;

export function RichTextEditor({
  id = 'cms-article-body',
  value,
  onChange,
  disabled = false,
  maxLength = 20000,
}: RichTextEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<EditorMode>('split');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const plainTextLength = useMemo(() => extractPlainText(value).length, [value]);
  const hasUnsafeWarning = useMemo(() => containsUnsafeRichTextPayload(value), [value]);

  const commitChange = useCallback(
    (next: string) => {
      if (next === value) return;
      setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), value]);
      setRedoStack([]);
      onChange(next);
    },
    [value, onChange]
  );

  const handleUndo = useCallback(() => {
    if (disabled || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, value]);
    onChange(previous);
  }, [disabled, undoStack, value, onChange]);

  const handleRedo = useCallback(() => {
    if (disabled || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, value]);
    onChange(next);
  }, [disabled, redoStack, value, onChange]);

  const applyWrapOrInsert = useCallback(
    (
      prefix: string,
      suffix: string,
      fallbackText: string,
      addNewlineBefore = false
    ) => {
      if (disabled) return;
      const el = textareaRef.current;
      if (!el) {
        commitChange(`${value}${addNewlineBefore && value ? '\n\n' : ''}${prefix}${fallbackText}${suffix}`);
        return;
      }
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? value.length;
      const selected = value.slice(start, end) || fallbackText;
      const lead = addNewlineBefore && start > 0 && !value.slice(0, start).endsWith('\n') ? '\n\n' : '';
      const insertion = `${lead}${prefix}${selected}${suffix}`;
      const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
      commitChange(next);
      requestAnimationFrame(() => {
        el.focus();
        const cursorStart = start + lead.length + prefix.length;
        el.setSelectionRange(cursorStart, cursorStart + selected.length);
      });
    },
    [disabled, value, commitChange]
  );

  const handleInsertTable = () => {
    const snippet =
      '<table>\n  <thead>\n    <tr><th>Item</th><th>Requirement</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>Document</td><td>Verify on official portal</td></tr>\n  </tbody>\n</table>';
    applyWrapOrInsert(snippet, '', '', true);
  };

  const handleInsertLink = () => {
    setLinkError(null);
    const safeHref = normalizeHttpsUrl(linkUrl);
    if (!safeHref) {
      setLinkError('Enter a valid HTTPS link (must start with https://).');
      return;
    }
    const label = (linkText.trim() || safeHref).replace(/[<>]/g, '');
    const anchor = `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    applyWrapOrInsert(anchor, '', '', false);
    setLinkText('');
    setLinkUrl('');
    setLinkOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyWrapOrInsert('<strong>', '</strong>', 'important text');
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyWrapOrInsert('<em>', '</em>', 'emphasized text');
    }
  };

  const toolbarBtnClass =
    'min-h-[38px] min-w-[38px] px-2 rounded-lg border border-transparent text-ink hover:bg-cream-warm hover:border-line hover:text-burgundy inline-flex items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta';

  return (
    <div className="rounded-xl border border-line bg-cream-light overflow-hidden">
      {/* Toolbar */}
      <div
        role="toolbar"
        aria-label="Rich text formatting toolbar"
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-line bg-cream"
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<h1>', '</h1>', 'Main Heading', true)}
            title="Heading 1"
            aria-label="Insert Heading 1"
            className={toolbarBtnClass}
          >
            <Heading1 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<h2>', '</h2>', 'Section Heading', true)}
            title="Heading 2"
            aria-label="Insert Heading 2"
            className={toolbarBtnClass}
          >
            <Heading2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<h3>', '</h3>', 'Subsection Heading', true)}
            title="Heading 3"
            aria-label="Insert Heading 3"
            className={toolbarBtnClass}
          >
            <Heading3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<p>', '</p>', 'Write guidance paragraph here.', true)}
            title="Paragraph"
            aria-label="Insert Paragraph"
            className={toolbarBtnClass}
          >
            <Pilcrow className="w-4 h-4" aria-hidden="true" />
          </button>

          <span className="h-5 w-px bg-line mx-1" aria-hidden="true" />

          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<strong>', '</strong>', 'bold text')}
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            className={toolbarBtnClass}
          >
            <Bold className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyWrapOrInsert('<em>', '</em>', 'italic text')}
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            className={toolbarBtnClass}
          >
            <Italic className="w-4 h-4" aria-hidden="true" />
          </button>

          <span className="h-5 w-px bg-line mx-1" aria-hidden="true" />

          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert('<ul>\n  <li>', '</li>\n  <li>Second item</li>\n</ul>', 'First item', true)
            }
            title="Bullet List"
            aria-label="Insert unordered list"
            className={toolbarBtnClass}
          >
            <List className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert('<ol>\n  <li>', '</li>\n  <li>Second step</li>\n</ol>', 'First step', true)
            }
            title="Numbered List"
            aria-label="Insert ordered list"
            className={toolbarBtnClass}
          >
            <ListOrdered className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={handleInsertTable}
            title="Table"
            aria-label="Insert table"
            className={toolbarBtnClass}
          >
            <Table2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setLinkError(null);
              const el = textareaRef.current;
              if (el) {
                const selected = value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
                if (selected) setLinkText(selected);
              }
              setLinkOpen((o) => !o);
            }}
            title="HTTPS Link"
            aria-label="Insert HTTPS link"
            className={toolbarBtnClass}
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
          </button>

          <span className="h-5 w-px bg-line mx-1" aria-hidden="true" />

          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert(
                '<blockquote data-callout="important"><p>',
                '</p></blockquote>',
                'Important requirement to verify before travel.',
                true
              )
            }
            title="Important Callout"
            aria-label="Insert important information callout"
            className={toolbarBtnClass}
          >
            <ShieldAlert className="w-4 h-4 text-burgundy" aria-hidden="true" />
            <span className="hidden xl:inline">Important</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert(
                '<blockquote data-callout="warning"><p>',
                '</p></blockquote>',
                'Warning: do not rely on unofficial third-party intermediaries.',
                true
              )
            }
            title="Warning Callout"
            aria-label="Insert warning callout"
            className={toolbarBtnClass}
          >
            <AlertTriangle className="w-4 h-4 text-red-700" aria-hidden="true" />
            <span className="hidden xl:inline">Warning</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert(
                '<blockquote data-callout="info"><p>',
                '</p></blockquote>',
                'Helpful background note for international visitors.',
                true
              )
            }
            title="Info Box"
            aria-label="Insert information box"
            className={toolbarBtnClass}
          >
            <Info className="w-4 h-4 text-terracotta" aria-hidden="true" />
            <span className="hidden xl:inline">Info</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              applyWrapOrInsert(
                '<blockquote data-callout="citation"><p>Source: ',
                '</p></blockquote>',
                'Official Ministry / Portal Title (reviewed date)',
                true
              )
            }
            title="Source Citation"
            aria-label="Insert source citation"
            className={toolbarBtnClass}
          >
            <BookOpen className="w-4 h-4 text-burgundy" aria-hidden="true" />
            <span className="hidden xl:inline">Cite</span>
          </button>

          <span className="h-5 w-px bg-line mx-1" aria-hidden="true" />

          <button
            type="button"
            disabled={disabled || undoStack.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className={toolbarBtnClass}
          >
            <Undo2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled || redoStack.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className={toolbarBtnClass}
          >
            <Redo2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* View Mode Switcher */}
        <div className="inline-flex rounded-lg border border-line bg-cream-light p-0.5 shrink-0">
          {([
            { id: 'write' as const, label: 'Write', Icon: Pilcrow },
            { id: 'split' as const, label: 'Split', Icon: Columns2 },
            { id: 'preview' as const, label: 'Preview', Icon: Eye },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              aria-pressed={mode === opt.id}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                mode === opt.id
                  ? 'bg-burgundy text-cream'
                  : 'text-ink-muted hover:text-burgundy'
              }`}
            >
              <opt.Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Inline HTTPS Link Helper */}
      {linkOpen && !disabled && (
        <div className="px-4 py-3 bg-cream-warm border-b border-line flex flex-col sm:flex-row gap-2.5 items-start sm:items-end">
          <label className="text-xs text-ink-muted flex-1 w-full">
            Link Label
            <input
              type="text"
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              placeholder="e.g., Official Indian e-Visa Portal"
              className="mt-1 w-full min-h-[38px] px-3 rounded-lg border border-line bg-cream-light text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </label>
          <label className="text-xs text-ink-muted flex-1 w-full">
            HTTPS URL (required)
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                setLinkError(null);
              }}
              placeholder="https://indianvisaonline.gov.in/"
              className="mt-1 w-full min-h-[38px] px-3 rounded-lg border border-line bg-cream-light text-xs text-ink focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleInsertLink}
              className="min-h-[38px] px-3.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
            >
              Insert
            </button>
            <button
              type="button"
              onClick={() => setLinkOpen(false)}
              aria-label="Close link inserter"
              className="min-h-[38px] px-2 rounded-lg border border-line text-ink-muted hover:text-burgundy cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          {linkError && (
            <p className="w-full text-xs text-red-700 font-medium">{linkError}</p>
          )}
        </div>
      )}

      {/* Unsafe payload warning */}
      {hasUnsafeWarning && (
        <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex flex-wrap items-center justify-between gap-2 text-xs text-red-800">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Unsafe markup detected (scripts, iframes, SVGs, event handlers, or non-HTTPS links will be blocked on save).
          </span>
          {!disabled && (
            <button
              type="button"
              onClick={() => commitChange(sanitizeRichTextHtml(value))}
              className="underline font-semibold cursor-pointer hover:text-red-950"
            >
              Clean now
            </button>
          )}
        </div>
      )}

      {/* Body Area */}
      <div
        className={`grid ${
          mode === 'split' ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-line' : 'grid-cols-1'
        }`}
      >
        {(mode === 'write' || mode === 'split') && (
          <div className="flex flex-col">
            <label htmlFor={id} className="sr-only">
              Article body content
            </label>
            <textarea
              ref={textareaRef}
              id={id}
              value={value}
              disabled={disabled}
              maxLength={maxLength}
              onKeyDown={handleKeyDown}
              onChange={(e) => commitChange(e.target.value)}
              placeholder={`<h2>Overview</h2>\n<p>Write verified guidance using headings, lists, tables, and official source citations...</p>`}
              className="w-full min-h-[340px] p-4 bg-cream-light text-sm text-ink leading-relaxed font-mono resize-y focus:outline-none focus:ring-2 focus:ring-inset focus:ring-terracotta/50 disabled:opacity-60"
            />
          </div>
        )}

        {(mode === 'preview' || mode === 'split') && (
          <div className="p-4 sm:p-5 bg-white/70 min-h-[340px] max-h-[560px] overflow-y-auto">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-3">
              Safe Live Preview (Sanitized)
            </p>
            <SafeRichTextRenderer html={value} />
          </div>
        )}
      </div>

      {/* Footer Status Bar */}
      <div className="px-4 py-2 border-t border-line bg-cream flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted tabular-nums">
        <span>
          Allowed: H1–H3, paragraphs, bold, italic, lists, tables, HTTPS links, callouts, citations.
        </span>
        <span>
          {plainTextLength.toLocaleString()} readable chars · {value.length.toLocaleString()} /{' '}
          {maxLength.toLocaleString()} markup chars
        </span>
      </div>
    </div>
  );
}
