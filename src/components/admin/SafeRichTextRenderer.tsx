import React from 'react';
import { AlertTriangle, BookOpen, Info, ShieldAlert } from 'lucide-react';
import {
  parseSafeRichTextNodes,
  type CalloutKind,
  type SafeRichTextNode,
} from '@/shared/utils/richText';

interface SafeRichTextRendererProps {
  html: string;
  className?: string;
}

const CALLOUT_META: Record<
  CalloutKind,
  {
    label: string;
    wrapperClass: string;
    labelClass: string;
    Icon: typeof Info;
  }
> = {
  important: {
    label: 'Important Information',
    wrapperClass: 'border-burgundy/40 bg-burgundy/5 text-ink',
    labelClass: 'text-burgundy',
    Icon: ShieldAlert,
  },
  warning: {
    label: 'Warning',
    wrapperClass: 'border-red-300 bg-red-50/70 text-red-950',
    labelClass: 'text-red-800',
    Icon: AlertTriangle,
  },
  info: {
    label: 'Information',
    wrapperClass: 'border-terracotta/40 bg-cream-warm text-ink',
    labelClass: 'text-terracotta',
    Icon: Info,
  },
  citation: {
    label: 'Source Citation',
    wrapperClass: 'border-line bg-cream-light text-ink-muted',
    labelClass: 'text-burgundy',
    Icon: BookOpen,
  },
};

function renderNode(node: SafeRichTextNode, key: string): React.ReactNode {
  if (node.type === 'text') {
    return node.text ?? null;
  }

  const children = (node.children ?? []).map((child, idx) =>
    renderNode(child, `${key}-${idx}`)
  );

  switch (node.tag) {
    case 'h1':
      return (
        <h1
          key={key}
          className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy leading-tight mt-6 mb-2.5 first:mt-0"
        >
          {children}
        </h1>
      );
    case 'h2':
      return (
        <h2
          key={key}
          className="font-editorial text-xl sm:text-2xl font-medium text-burgundy leading-snug mt-5 mb-2 first:mt-0"
        >
          {children}
        </h2>
      );
    case 'h3':
      return (
        <h3
          key={key}
          className="font-editorial text-lg font-medium text-burgundy leading-snug mt-4 mb-1.5 first:mt-0"
        >
          {children}
        </h3>
      );
    case 'p':
      return (
        <p key={key} className="text-sm text-ink leading-relaxed my-2.5 first:mt-0">
          {children}
        </p>
      );
    case 'br':
      return <br key={key} />;
    case 'strong':
      return (
        <strong key={key} className="font-semibold text-ink">
          {children}
        </strong>
      );
    case 'em':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'code':
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-cream-warm text-burgundy text-[12px] font-mono"
        >
          {children}
        </code>
      );
    case 'ul':
      return (
        <ul key={key} className="list-disc pl-5 my-2.5 space-y-1 text-sm text-ink leading-relaxed">
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} className="list-decimal pl-5 my-2.5 space-y-1 text-sm text-ink leading-relaxed">
          {children}
        </ol>
      );
    case 'li':
      return <li key={key}>{children}</li>;
    case 'a':
      if (!node.href) {
        return <React.Fragment key={key}>{children}</React.Fragment>;
      }
      return (
        <a
          key={key}
          href={node.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-burgundy font-medium underline decoration-gold/70 underline-offset-4 hover:text-terracotta break-words"
        >
          {children}
        </a>
      );
    case 'blockquote': {
      const meta = CALLOUT_META[node.callout ?? 'info'] ?? CALLOUT_META.info;
      const Icon = meta.Icon;
      return (
        <aside
          key={key}
          className={`my-4 rounded-xl border-l-4 border px-4 py-3 text-sm space-y-1 ${meta.wrapperClass}`}
        >
          <p className={`text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5 ${meta.labelClass}`}>
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{meta.label}</span>
          </p>
          <div className="leading-relaxed">{children}</div>
        </aside>
      );
    }
    case 'table':
      return (
        <div key={key} className="my-4 overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left text-xs border-collapse">{children}</table>
        </div>
      );
    case 'thead':
      return (
        <thead key={key} className="bg-cream-warm text-burgundy border-b border-line">
          {children}
        </thead>
      );
    case 'tbody':
      return <tbody key={key}>{children}</tbody>;
    case 'tr':
      return (
        <tr key={key} className="border-b border-line/60 last:border-b-0">
          {children}
        </tr>
      );
    case 'th':
      return (
        <th key={key} className="px-3 py-2 font-semibold whitespace-nowrap">
          {children}
        </th>
      );
    case 'td':
      return (
        <td key={key} className="px-3 py-2 text-ink align-top">
          {children}
        </td>
      );
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

/**
 * Pure React renderer for sanitized CMS rich-text HTML.
 * Uses strict allowlist AST parsing and renders real React elements (zero dangerouslySetInnerHTML).
 */
export function SafeRichTextRenderer({ html, className = '' }: SafeRichTextRendererProps) {
  const nodes = React.useMemo(() => parseSafeRichTextNodes(html), [html]);

  if (!nodes.length) {
    return (
      <p className={`text-sm text-ink-muted italic ${className}`}>
        No article body content provided yet.
      </p>
    );
  }

  return (
    <div className={`space-y-1 break-words ${className}`}>
      {nodes.map((node, idx) => renderNode(node, `rt-${idx}`))}
    </div>
  );
}
