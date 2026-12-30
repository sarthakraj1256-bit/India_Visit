import { motion } from 'framer-motion';

interface VerifiedStoriesSectionProps {
  onOpenInquiry: () => void;
}

export function VerifiedStoriesSection({ onOpenInquiry }: VerifiedStoriesSectionProps) {
  return (
    <section
      aria-labelledby="verified-stories-heading"
      className="py-16 md:py-24 bg-cream-warm text-ink border-y border-line"
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.3 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-[780px] mx-auto px-5 sm:px-8 text-center"
      >
        <p className="text-sm font-medium text-terracotta tracking-wide mb-3">
          Traveller Reflections
        </p>
        <h2
          id="verified-stories-heading"
          className="font-editorial text-[clamp(1.85rem,3.2vw,2.75rem)] leading-[1.15] font-medium text-burgundy"
        >
          Verified stories will appear here after our first completed journeys.
        </h2>
        <p className="mt-4 text-base text-ink-muted leading-relaxed max-w-[58ch] mx-auto">
          We choose not to display placeholder star ratings, invented quotes, or
          borrowed reviews. As founding international travellers complete trips
          planned through India Visit, consented and verified accounts will be
          published in this space.
        </p>
        <div className="mt-8">
          <button
            type="button"
            onClick={onOpenInquiry}
            className="inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-lg border border-burgundy text-burgundy text-sm font-medium hover:bg-burgundy hover:text-cream transition-colors cursor-pointer"
          >
            Register Founding Traveller Interest
          </button>
        </div>
      </motion.div>
    </section>
  );
}
