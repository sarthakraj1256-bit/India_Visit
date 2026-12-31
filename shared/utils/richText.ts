/**
 * Isomorphic rich-text HTML sanitizer, validator, AST parser, and official-source URL inspector.
 * Used identically on both the Express backend (source of truth) and React frontend (zero dangerouslySetInnerHTML).
 */

export const ALLOWED_RICH_TEXT_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'ol',
  'ul',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'blockquote',
  'code',
]);

export const ALLOWED_CALLOUT_TYPES = new Set([
  'important',
  'warning',
  'info',
  'citation',
]);

export type CalloutKind = 'important' | 'warning' | 'info' | 'citation';

export interface SafeRichTextNode {
  type: 'element' | 'text';
  tag?: string;
  text?: string;
  href?: string;
  callout?: CalloutKind;
  children?: SafeRichTextNode[];
}

const VOID_TAGS = new Set(['br']);
const BLOCKED_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'noscript',
  'template',
  'link',
  'meta',
  'base',
]);

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    });
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeHttpsUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.replace(CONTROL_CHARS_RE, '').trim();
  if (!trimmed || trimmed.length > 512) return null;
  // Reject whitespace/control bypasses inside scheme
  if (/^[\s]*[a-z]+:/i.test(trimmed) && !/^https:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname.includes(' ')) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface SourceUrlInspection {
  valid: boolean;
  normalizedUrl: string | null;
  domain: string | null;
  /**
   * Purely advisory signal for human reviewers — NEVER automatically marks a source
   * as verified or official. Human verification against government portals is required.
   */
  hasGovernmentDomainHint: boolean;
  error?: string;
}

export function inspectSourceUrl(rawUrl: string): SourceUrlInspection {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      hasGovernmentDomainHint: false,
      error: 'An official HTTPS source URL is required.',
    };
  }
  if (!/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      hasGovernmentDomainHint: false,
      error: 'External source URLs must use HTTPS (https://).',
    };
  }
  const normalized = normalizeHttpsUrl(trimmed);
  if (!normalized) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      hasGovernmentDomainHint: false,
      error: 'Enter a valid HTTPS URL without embedded credentials.',
    };
  }
  const parsed = new URL(normalized);
  const host = parsed.hostname.toLowerCase();
  const hasGovHint = host.endsWith('.gov.in') || host.endsWith('.nic.in');
  return {
    valid: true,
    normalizedUrl: normalized,
    domain: host,
    hasGovernmentDomainHint: hasGovHint,
  };
}

function normalizeTagName(tag: string): string {
  const lower = tag.toLowerCase();
  if (lower === 'b') return 'strong';
  if (lower === 'i') return 'em';
  return lower;
}

function extractAttribute(attrString: string, attrName: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`]+))',
    'i'
  );
  const match = re.exec(attrString);
  if (!match) return null;
  const val = match[1] ?? match[2] ?? match[3] ?? '';
  return decodeHtmlEntities(val).trim();
}

/**
 * Parses raw HTML into a strict allowlist AST.
 * Any unsafe tag, event handler, style, iframe, script, SVG, or non-HTTPS link is removed.
 */
export function parseSafeRichTextNodes(rawHtml: string): SafeRichTextNode[] {
  const input = (rawHtml ?? '').replace(CONTROL_CHARS_RE, '');
  const root: SafeRichTextNode = { type: 'element', tag: 'root', children: [] };
  const stack: SafeRichTextNode[] = [root];

  const tokenRe = /<!--[\s\S]*?-->|<\/?\s*([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let lastIndex = 0;
  let blockedDepth = 0;
  let blockedTag: string | null = null;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(input)) !== null) {
    const textChunk = input.slice(lastIndex, match.index);
    if (textChunk && blockedDepth === 0) {
      const decoded = decodeHtmlEntities(textChunk);
      if (decoded) {
        stack[stack.length - 1].children!.push({ type: 'text', text: decoded });
      }
    }
    lastIndex = tokenRe.lastIndex;

    const fullToken = match[0];
    if (fullToken.startsWith('<!--')) continue;

    const rawTag = match[1].toLowerCase();
    const attrStr = match[2] ?? '';
    const isClosing = /^<\s*\//.test(fullToken);
    const isSelfClosing = /\/\s*>$/.test(fullToken);

    if (blockedDepth > 0) {
      if (rawTag === blockedTag) {
        if (isClosing) {
          blockedDepth -= 1;
          if (blockedDepth === 0) blockedTag = null;
        } else if (!isSelfClosing) {
          blockedDepth += 1;
        }
      }
      continue;
    }

    if (!isClosing && BLOCKED_SUBTREE_TAGS.has(rawTag)) {
      if (!isSelfClosing) {
        blockedDepth = 1;
        blockedTag = rawTag;
      }
      continue;
    }

    const tag = normalizeTagName(rawTag);
    if (!ALLOWED_RICH_TEXT_TAGS.has(tag)) {
      // Strip unknown/unsafe tag wrapper while keeping any safe inner text
      continue;
    }

    if (isClosing) {
      // Pop back to matching tag if open on stack (prevents malformed nesting breaking layout)
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (VOID_TAGS.has(tag)) {
      stack[stack.length - 1].children!.push({ type: 'element', tag });
      continue;
    }

    const node: SafeRichTextNode = {
      type: 'element',
      tag,
      children: [],
    };

    if (tag === 'a') {
      const rawHref = extractAttribute(attrStr, 'href');
      const safeHref = rawHref ? normalizeHttpsUrl(rawHref) : null;
      if (safeHref) {
        node.href = safeHref;
      }
    }

    if (tag === 'blockquote') {
      const rawCallout = extractAttribute(attrStr, 'data-callout')?.toLowerCase();
      if (rawCallout && ALLOWED_CALLOUT_TYPES.has(rawCallout)) {
        node.callout = rawCallout as CalloutKind;
      } else {
        node.callout = 'info';
      }
    }

    stack[stack.length - 1].children!.push(node);
    if (!isSelfClosing) {
      stack.push(node);
    }
  }

  const trailing = input.slice(lastIndex);
  if (trailing && blockedDepth === 0) {
    const decoded = decodeHtmlEntities(trailing);
    if (decoded) {
      stack[stack.length - 1].children!.push({ type: 'text', text: decoded });
    }
  }

  return root.children ?? [];
}

function serializeSafeNode(node: SafeRichTextNode): string {
  if (node.type === 'text') {
    return escapeHtml(node.text ?? '');
  }
  const tag = node.tag ?? 'p';
  if (VOID_TAGS.has(tag)) {
    return `<${tag}>`;
  }
  const inner = (node.children ?? []).map(serializeSafeNode).join('');
  if (tag === 'a') {
    if (!node.href) {
      return inner; // Drop unsafe link wrapper while preserving safe label text
    }
    return `<a href="${escapeHtml(node.href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  }
  if (tag === 'blockquote') {
    const callout = node.callout && ALLOWED_CALLOUT_TYPES.has(node.callout) ? node.callout : 'info';
    return `<blockquote data-callout="${callout}">${inner}</blockquote>`;
  }
  return `<${tag}>${inner}</${tag}>`;
}

/**
 * Sanitizes article rich-text HTML strictly via the allowlist AST.
 * Always produces canonical, safe HTML safe to store and re-render.
 */
export function sanitizeRichTextHtml(rawHtml: string): string {
  const nodes = parseSafeRichTextNodes(rawHtml);
  return nodes.map(serializeSafeNode).join('').trim();
}

/**
 * Extracts readable plain text from rich-text HTML (for character counts, search snippets, validation).
 */
export function extractPlainText(rawHtml: string): string {
  const nodes = parseSafeRichTextNodes(rawHtml);
  const parts: string[] = [];
  const walk = (n: SafeRichTextNode) => {
    if (n.type === 'text') {
      if (n.text) parts.push(n.text);
      return;
    }
    for (const c of n.children ?? []) {
      walk(c);
    }
    if (
      n.tag &&
      ['h1', 'h2', 'h3', 'p', 'li', 'tr', 'blockquote', 'br'].includes(n.tag)
    ) {
      parts.push(' ');
    }
  };
  for (const node of nodes) walk(node);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/**
 * Generates a URL-safe lowercase hyphenated slug from an article title.
 */
export function slugifyArticleTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110);
}

/**
 * Checks whether raw HTML contains explicitly forbidden active/embed payloads.
 */
export function containsUnsafeRichTextPayload(rawHtml: string): boolean {
  return /<\s*\/?\s*(script|iframe|object|embed|svg|style|form|math)\b|\bon[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*(text\/html|image\/svg)/i.test(
    rawHtml
  );
}

/**
 * Computes a source's review schedule badge purely from stored dates & flags.
 * Never mutates or upgrades verificationStatus to "verified".
 */
export function computeSourceReviewState(
  source: {
    verificationStatus: string;
    nextVerificationDate?: string;
    requiresManualInvestigation?: boolean;
  },
  todayIso: string = new Date().toISOString().slice(0, 10),
  dueSoonWindowDays = 14
): 'up_to_date' | 'due_soon' | 'overdue' | 'needs_manual_verification' | 'archived' {
  if (source.verificationStatus === 'archived') {
    return 'archived';
  }
  if (
    source.requiresManualInvestigation ||
    source.verificationStatus === 'needs_review' ||
    source.verificationStatus === 'inaccessible' ||
    source.verificationStatus === 'broken'
  ) {
    return 'needs_manual_verification';
  }
  if (source.nextVerificationDate && /^\d{4}-\d{2}-\d{2}$/.test(source.nextVerificationDate)) {
    if (source.nextVerificationDate < todayIso) {
      return 'overdue';
    }
    const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
    const nextMs = Date.parse(`${source.nextVerificationDate}T00:00:00Z`);
    const diffDays = Math.ceil((nextMs - todayMs) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays <= dueSoonWindowDays) {
      return 'due_soon';
    }
  }
  if (source.verificationStatus === 'verified') {
    return 'up_to_date';
  }
  return 'needs_manual_verification';
}
