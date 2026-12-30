import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { FAQ_ITEMS } from '@/src/data/content';

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section id="faq" className="py-20 md:py-28 bg-cream text-ink scroll-mt-16">
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16">
          <div className="lg:col-span-4">
            <p className="text-sm font-medium text-terracotta tracking-wide mb-3">
              Common Questions
            </p>
            <h2 className="font-editorial text-[clamp(2rem,3.6vw,3.15rem)] leading-[1.1] font-medium text-burgundy">
              Straightforward answers before you plan.
            </h2>
            <p className="mt-4 text-sm sm:text-base text-ink-muted leading-relaxed">
              Practical clarity on timing, cultural etiquette, India Trust Pass,
              and what is live in this release.
            </p>
          </div>

          <div className="lg:col-span-8 border-t border-line">
            {FAQ_ITEMS.map((item) => {
              const isOpen = openId === item.id;
              return (
                <div key={item.id} className="border-b border-line">
                  <h3>
                    <button
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${item.id}`}
                      id={`faq-trigger-${item.id}`}
                      className="w-full py-6 flex items-start justify-between gap-6 text-left cursor-pointer group min-h-[56px]"
                    >
                      <span className="font-editorial text-xl sm:text-2xl font-medium text-burgundy group-hover:text-terracotta transition-colors leading-snug">
                        {item.question}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`mt-1 shrink-0 w-7 h-7 flex items-center justify-center rounded-full border border-line text-burgundy transition-transform duration-200 ${
                          isOpen ? 'rotate-45 bg-burgundy text-cream border-burgundy' : ''
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                      </span>
                    </button>
                  </h3>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={`faq-panel-${item.id}`}
                        role="region"
                        aria-labelledby={`faq-trigger-${item.id}`}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="pb-6 pr-8 text-sm sm:text-base text-ink-muted leading-relaxed max-w-[65ch]">
                          {item.answer}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
