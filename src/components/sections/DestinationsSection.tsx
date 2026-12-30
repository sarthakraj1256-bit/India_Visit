import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, MapPin, X } from 'lucide-react';
import { DESTINATIONS } from '@/src/data/content';
import type { DestinationItem, DestinationRegionCategory } from '@/src/types/travel';
import { SafeImage } from '@/src/components/ui/SafeImage';

interface DestinationsSectionProps {
  onSelectForInquiry: (destinationName: string) => void;
}

const FILTERS: Array<{ id: DestinationRegionCategory; label: string }> = [
  { id: 'all', label: 'All Regions' },
  { id: 'heritage', label: 'Royal Heritage' },
  { id: 'waterways', label: 'Water & Coast' },
  { id: 'cultural', label: 'Sacred & Cultural' },
  { id: 'himalayas', label: 'Himalayan' },
];

export function DestinationsSection({ onSelectForInquiry }: DestinationsSectionProps) {
  const [activeFilter, setActiveFilter] = useState<DestinationRegionCategory>('all');
  const [selected, setSelected] = useState<DestinationItem | null>(null);

  const visibleDestinations = useMemo(() => {
    if (activeFilter === 'all') return DESTINATIONS;
    return DESTINATIONS.filter((item) => item.category === activeFilter);
  }, [activeFilter]);

  return (
    <section
      id="destinations"
      className="py-20 md:py-28 bg-cream text-ink scroll-mt-16"
    >
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
        {/* Section Heading & Filter Tabs */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 pb-10 border-b border-line">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-terracotta tracking-wide mb-3">
              Curated Regions
            </p>
            <h2 className="font-editorial text-[clamp(2rem,3.8vw,3.35rem)] leading-[1.1] font-medium text-burgundy">
              Four distinct rhythms of the subcontinent.
            </h2>
            <p className="mt-4 text-base text-ink-muted leading-relaxed max-w-[58ch]">
              Rather than rushing across a dozen airports, each region below is
              shaped around realistic travel times, seasonal weather, and calm
              local discovery.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter destinations by region type"
            className="flex items-center gap-1.5 p-1 bg-cream-warm rounded-lg overflow-x-auto max-w-full"
          >
            {FILTERS.map((filter) => {
              const isActive = activeFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveFilter(filter.id)}
                  className={`relative px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[40px] ${
                    isActive
                      ? 'text-cream'
                      : 'text-ink-muted hover:text-burgundy'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="destination-filter-bg"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 bg-burgundy rounded-md"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{filter.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Asymmetric Responsive Card Grid */}
        <motion.div
          layout
          className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-10"
        >
          <AnimatePresence mode="popLayout">
            {visibleDestinations.map((dest, idx) => (
              <motion.article
                key={dest.id}
                layout
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{
                  duration: 0.5,
                  delay: idx * 0.06,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="group flex flex-col bg-cream-light rounded-2xl overflow-hidden shadow-[var(--shadow-card)] hover:-translate-y-1 transition-transform duration-300"
              >
                <button
                  type="button"
                  onClick={() => setSelected(dest)}
                  className="text-left flex flex-col h-full cursor-pointer focus-visible:outline-offset-[-3px]"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden">
                    <SafeImage
                      src={dest.imageUrl}
                      alt={dest.imageAlt}
                      fallbackTitle={dest.name}
                      className="w-full h-full transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                    />
                  </div>

                  <div className="p-6 sm:p-8 flex flex-col flex-1">
                    {/* Clean unboxed metadata row */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted tabular-nums mb-3">
                      <span className="font-medium text-terracotta">
                        {dest.categoryLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{dest.state}</span>
                      <span aria-hidden="true">·</span>
                      <span>Best {dest.seasonWindow}</span>
                    </div>

                    <h3 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy leading-tight">
                      {dest.name}
                    </h3>

                    <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed flex-1">
                      {dest.summary}
                    </p>

                    <div className="mt-6 pt-5 border-t border-line flex items-center justify-between gap-4 text-sm">
                      <span className="text-ink-muted tabular-nums">
                        {dest.suggestedDays} · {dest.pace} pace
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-medium text-burgundy group-hover:text-terracotta transition-colors whitespace-nowrap">
                        <span>Read briefing</span>
                        <ArrowUpRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </button>
              </motion.article>
            ))}
          </AnimatePresence>
        </motion.div>
      </div>

      {/* Destination Detail Drawer */}
      <AnimatePresence>
        {selected && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelected(null)}
              className="absolute inset-0 bg-ink/55"
              aria-hidden="true"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="dest-drawer-title"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full max-w-xl bg-cream text-ink h-full overflow-y-auto shadow-[var(--shadow-drawer)] flex flex-col"
            >
              <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-cream/95 border-b border-line">
                <span className="text-xs font-medium text-ink-muted tabular-nums flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
                  {selected.coordinatesLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close destination briefing"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-ink hover:bg-cream-warm cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <div className="aspect-[16/10] w-full shrink-0">
                <SafeImage
                  src={selected.imageUrl}
                  alt={selected.imageAlt}
                  fallbackTitle={selected.name}
                  className="w-full h-full"
                />
              </div>

              <div className="p-6 sm:p-8 flex-1 flex flex-col">
                <div className="text-xs text-ink-muted tabular-nums mb-2">
                  <span className="text-terracotta font-medium">{selected.categoryLabel}</span>
                  {' · '}
                  {selected.state}
                  {' · '}
                  {selected.suggestedDays}
                  {' · '}
                  Best {selected.seasonWindow}
                </div>

                <h3
                  id="dest-drawer-title"
                  className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy leading-tight"
                >
                  {selected.name}
                </h3>

                <p className="mt-4 text-base text-ink-muted leading-relaxed">
                  {selected.editorialNote}
                </p>

                <div className="mt-8">
                  <h4 className="text-sm font-semibold text-burgundy mb-4">
                    What thoughtful time here includes
                  </h4>
                  <ul className="space-y-3 border-t border-line pt-4">
                    {selected.highlights.map((item) => (
                      <li
                        key={item}
                        className="text-sm text-ink leading-relaxed pb-3 border-b border-line/60"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 p-5 rounded-xl bg-cream-warm text-sm text-ink-muted leading-relaxed">
                  <span className="block font-semibold text-burgundy mb-1">
                    Practical note
                  </span>
                  {selected.practicalNote}
                </div>

                <div className="mt-8 pt-6 border-t border-line flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const name = selected.name;
                      setSelected(null);
                      onSelectForInquiry(name);
                    }}
                    className="flex-1 min-h-[48px] px-6 py-3 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
                  >
                    Include in Journey Inquiry
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="min-h-[48px] px-5 py-3 rounded-lg border border-line text-ink text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
}
