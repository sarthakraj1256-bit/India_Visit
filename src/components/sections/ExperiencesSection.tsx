import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EXPERIENCES } from '@/src/data/content';
import type { ExperienceItem } from '@/src/types/travel';
import { SafeImage } from '@/src/components/ui/SafeImage';

function EditorialPlateVisual({ item }: { item: ExperienceItem }) {
  if (item.visualVariant === 'photo' && item.imageUrl) {
    return (
      <SafeImage
        src={item.imageUrl}
        alt={item.imageAlt ?? item.title}
        fallbackTitle={item.title}
        className="w-full h-full rounded-2xl"
      />
    );
  }

  // Bespoke architectural SVG plates for secondary slots (zero broken image placeholders)
  return (
    <div className="w-full h-full rounded-2xl bg-burgundy-deep text-cream p-8 sm:p-12 flex flex-col justify-between relative overflow-hidden">
      <svg
        viewBox="0 0 400 320"
        className="absolute inset-0 w-full h-full opacity-28 pointer-events-none"
        fill="none"
        aria-hidden="true"
      >
        {item.visualVariant === 'pattern-craft' && (
          <>
            {Array.from({ length: 5 }).map((_, row) =>
              Array.from({ length: 6 }).map((__, col) => {
                const cx = 40 + col * 64;
                const cy = 40 + row * 64;
                return (
                  <g key={`${row}-${col}`}>
                    <path
                      d={`M${cx} ${cy - 18} L${cx + 18} ${cy} L${cx} ${cy + 18} L${cx - 18} ${cy} Z`}
                      stroke="#DFC389"
                      strokeWidth="1"
                    />
                    <circle cx={cx} cy={cy} r="4" stroke="#B65339" strokeWidth="1" />
                  </g>
                );
              })
            )}
          </>
        )}
        {item.visualVariant === 'pattern-spice' && (
          <>
            <circle cx="200" cy="160" r="130" stroke="#DFC389" strokeWidth="1" />
            <circle cx="200" cy="160" r="96" stroke="#B65339" strokeWidth="1" />
            <circle cx="200" cy="160" r="62" stroke="#DFC389" strokeWidth="1" />
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i * 30 * Math.PI) / 180;
              return (
                <line
                  key={i}
                  x1={200 + Math.cos(a) * 28}
                  y1={160 + Math.sin(a) * 28}
                  x2={200 + Math.cos(a) * 130}
                  y2={160 + Math.sin(a) * 130}
                  stroke="#DFC389"
                  strokeWidth="0.75"
                />
              );
            })}
          </>
        )}
        {item.visualVariant === 'pattern-architecture' && (
          <>
            {[0, 1, 2, 3, 4, 5].map((tier) => {
              const inset = tier * 24;
              return (
                <rect
                  key={tier}
                  x={40 + inset}
                  y={30 + inset * 0.72}
                  width={320 - inset * 2}
                  height={260 - inset * 1.44}
                  stroke={tier % 2 === 0 ? '#DFC389' : '#B65339'}
                  strokeWidth="1"
                />
              );
            })}
            <path d="M40 30 L360 290 M360 30 L40 290" stroke="#DFC389" strokeWidth="0.6" />
          </>
        )}
      </svg>

      <div className="relative z-10 text-xs text-gold-soft tracking-wide tabular-nums">
        Chapter {item.index} · {item.settingLabel}
      </div>

      <div className="relative z-10 max-w-sm">
        <p className="font-editorial text-3xl sm:text-4xl leading-tight text-cream">
          {item.subtitle}
        </p>
        <p className="mt-4 text-xs text-cream/70 tabular-nums">
          Typical pacing · {item.durationLabel}
        </p>
      </div>
    </div>
  );
}

export function ExperiencesSection() {
  const [activeId, setActiveId] = useState<string>(EXPERIENCES[0].id);
  const current = EXPERIENCES.find((e) => e.id === activeId) ?? EXPERIENCES[0];

  return (
    <section
      id="experiences"
      className="py-20 md:py-28 bg-cream-warm text-ink scroll-mt-16"
    >
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
        <div className="max-w-2xl mb-12">
          <p className="text-sm font-medium text-terracotta tracking-wide mb-3">
            Travel Experiences
          </p>
          <h2 className="font-editorial text-[clamp(2rem,3.8vw,3.35rem)] leading-[1.1] font-medium text-burgundy">
            Crafted around attention, not checklists.
          </h2>
          <p className="mt-4 text-base text-ink-muted leading-relaxed">
            Select a chapter below to see how India Visit approaches hospitality,
            local craft, kitchens, and heritage architecture.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Interactive Chapter Selector */}
          <div className="lg:col-span-5 flex flex-col justify-between">
            <div role="tablist" aria-label="Travel experience chapters" className="divide-y divide-line border-y border-line">
              {EXPERIENCES.map((exp) => {
                const isActive = exp.id === activeId;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveId(exp.id)}
                    className={`w-full text-left py-5 px-2 transition-colors cursor-pointer group ${
                      isActive ? 'text-burgundy' : 'text-ink-muted hover:text-burgundy'
                    }`}
                  >
                    <div className="flex items-baseline gap-4">
                      <span
                        className={`text-xs font-semibold tabular-nums transition-colors ${
                          isActive ? 'text-terracotta' : 'text-ink-muted/70'
                        }`}
                      >
                        {exp.index}
                      </span>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-editorial text-2xl font-medium leading-snug">
                          {exp.title}
                        </h3>
                        {isActive && (
                          <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                            {exp.settingLabel} · {exp.durationLabel}
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Animated Detail Showcase */}
          <div className="lg:col-span-7 flex flex-col">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col h-full"
              >
                <div className="aspect-[4/3] w-full max-h-[380px] rounded-2xl overflow-hidden shadow-[var(--shadow-card)]">
                  <EditorialPlateVisual item={current} />
                </div>

                <div className="mt-7">
                  <p className="text-base text-ink leading-relaxed max-w-[62ch]">
                    {current.description}
                  </p>
                  <ul className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5 border-t border-line">
                    {current.includedDetails.map((detail) => (
                      <li key={detail} className="text-sm text-ink-muted leading-relaxed">
                        {detail}
                      </li>
                    ))}
                  </ul>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
