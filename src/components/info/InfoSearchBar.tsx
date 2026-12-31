import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Phone, Search, X } from 'lucide-react';
import { searchInfoEntries, type InfoSearchHit } from '@/src/lib/navigation';
import { cmsCategoryLabel, cmsCategoryToInfoSection } from '@/src/lib/infoCmsPublicApi';
import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';
import type { InfoSectionId, TravellerInfoEntry } from '@/src/types/infoCenter';

interface InfoSearchBarProps {
  entries: TravellerInfoEntry[];
  cmsArticles?: PublicInformationArticleProjection[];
  value: string;
  onChange: (next: string) => void;
  onSelectHit: (hit: InfoSearchHit) => void;
  onSelectCmsArticle?: (slug: string) => void;
  onJumpSection: (sectionId: InfoSectionId) => void;
}

const QUICK_TOPICS: Array<{ label: string; query: string }> = [
  { label: 'e-Tourist Visa', query: 'e-Tourist' },
  { label: 'e-Arrival Card', query: 'e-Arrival' },
  { label: 'Duty-Free ₹25,000', query: '25,000' },
  { label: 'Currency / CDF', query: 'CDF' },
  { label: 'Emergency 112', query: '112' },
];

export function InfoSearchBar({
  entries,
  cmsArticles = [],
  value,
  onChange,
  onSelectHit,
  onSelectCmsArticle,
}: InfoSearchBarProps) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(() => {
    const base = searchInfoEntries(entries, value, 6).suggestions;
    const q = value.trim().toLowerCase();
    if (!q || cmsArticles.length === 0) return base;
    const tokens = q.split(/\s+/).filter(Boolean);
    const cmsHits: Array<InfoSearchHit & { cmsSlug?: string }> = cmsArticles
      .filter((a) => a.status === 'published' && a.approvalStatus === 'approved')
      .filter((a) => {
        const hay = [
          a.title,
          a.summary,
          a.officialSourceAuthority,
          cmsCategoryLabel(a.category),
          a.content.replace(/<[^>]+>/g, ' '),
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      })
      .slice(0, 4)
      .map((a) => ({
        id: `cms:${a.id}`,
        section: cmsCategoryToInfoSection(a.category),
        sectionLabel: `${cmsCategoryLabel(a.category)} Guide`,
        title: a.title,
        snippet: a.summary,
        kind: 'entry' as const,
        cmsSlug: a.slug,
      }));
    return [...cmsHits, ...base].slice(0, 8);
  }, [entries, cmsArticles, value]) as Array<InfoSearchHit & { cmsSlug?: string }>;
  const showDropdown = focused && value.trim().length > 0;

  useEffect(() => {
    setActiveIndex(-1);
  }, [value]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setFocused(false);
      setActiveIndex(-1);
      return;
    }
    if (!showDropdown || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      const chosen = suggestions[activeIndex];
      setFocused(false);
      setActiveIndex(-1);
      if (chosen.cmsSlug && onSelectCmsArticle) {
        onSelectCmsArticle(chosen.cmsSlug);
      } else {
        onSelectHit(chosen);
      }
    }
  };

  const handleClear = () => {
    onChange('');
    setActiveIndex(-1);
    inputRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="space-y-2.5 flex-1 max-w-2xl">
      <div className="relative">
        <Search
          className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="info-search-listbox"
          aria-activedescendant={
            showDropdown && activeIndex >= 0 && suggestions[activeIndex]
              ? `info-hit-${activeIndex}`
              : undefined
          }
          aria-autocomplete="list"
          aria-label="Search traveller information"
          value={value}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setFocused(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search visas, official links, ₹25,000 duty-free, CDF, arrival, 112…"
          className="w-full min-h-[46px] pl-10 pr-10 py-2.5 text-sm rounded-xl border border-line bg-cream-light text-ink placeholder:text-ink-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
        />
        {value && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-burgundy hover:bg-cream-warm absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {/* Suggestions Dropdown */}
        {showDropdown && (
          <div
            id="info-search-listbox"
            role="listbox"
            aria-label="Search suggestions"
            className="absolute left-0 right-0 top-full mt-2 z-40 rounded-xl bg-cream-light border border-line shadow-xl overflow-hidden max-h-[360px] overflow-y-auto"
          >
            {suggestions.length === 0 ? (
              <div className="p-4 text-xs text-ink-muted">
                No official reference entries match &ldquo;{value.trim()}&rdquo;. Try searching by
                visa type, customs, currency, arrival, or emergency helpline (112, 1363, 1930).
              </div>
            ) : (
              <ul className="divide-y divide-line/60">
                {suggestions.map((hit, idx) => {
                  const selected = idx === activeIndex;
                  return (
                    <li
                      key={hit.id}
                      id={`info-hit-${idx}`}
                      role="option"
                      aria-selected={selected}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setFocused(false);
                          setActiveIndex(-1);
                          if (hit.cmsSlug && onSelectCmsArticle) {
                            onSelectCmsArticle(hit.cmsSlug);
                          } else {
                            onSelectHit(hit);
                          }
                        }}
                        className={`w-full text-left px-4 py-3 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                          selected ? 'bg-cream-warm text-burgundy' : 'hover:bg-cream-warm/70'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted">
                            <span className="font-semibold uppercase tracking-wide text-terracotta">
                              {hit.kind === 'section' ? 'Section' : hit.sectionLabel}
                            </span>
                            {hit.contactNumber && (
                              <span className="inline-flex items-center gap-1 text-burgundy font-medium tabular-nums">
                                <Phone className="w-3 h-3" aria-hidden="true" />
                                {hit.contactNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-medium text-burgundy truncate">{hit.title}</p>
                          <p className="text-xs text-ink-muted line-clamp-1">{hit.snippet}</p>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-ink-muted shrink-0 mt-1"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Quick topic shortcuts */}
      {!value && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-ink-muted mr-1">Quick topics:</span>
          {QUICK_TOPICS.map((topic) => (
            <button
              key={topic.label}
              type="button"
              onClick={() => {
                onChange(topic.query);
                inputRef.current?.focus();
              }}
              className="px-2.5 py-1 rounded-md border border-line bg-cream-light text-ink-muted hover:text-burgundy hover:border-burgundy/40 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
            >
              {topic.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
