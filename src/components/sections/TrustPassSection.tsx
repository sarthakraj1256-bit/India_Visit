import { motion } from 'framer-motion';
import { TRUST_PASS_PILLARS } from '@/src/data/content';
import { SpatialFallback } from '@/src/components/three/SpatialFallback';

export function TrustPassSection() {
  return (
    <section
      id="trust-pass"
      className="py-20 md:py-28 bg-burgundy text-cream on-dark scroll-mt-16 overflow-hidden"
    >
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          {/* Left Editorial Definition */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5"
          >
            <p className="text-sm font-medium text-gold-soft tracking-wide mb-3">
              India Visit &amp; India Trust Pass
            </p>
            <h2 className="font-editorial text-[clamp(2.1rem,3.8vw,3.4rem)] leading-[1.08] font-medium text-cream">
              Clarity before you board. Calm once you arrive.
            </h2>
            <p className="mt-5 text-base text-cream/82 leading-relaxed">
              <strong className="font-medium text-cream">India Visit</strong> is our
              independent international concierge platform connecting regional
              research, practical preparation, and human-paced itineraries.
            </p>
            <p className="mt-4 text-base text-cream/82 leading-relaxed">
              The <strong className="font-medium text-cream">India Trust Pass</strong>{' '}
              is its planned companion layer: a private digital brief gathering your
              orientation notes, regional context, cultural etiquette, and concierge
              checklists into one calm reference.
            </p>

            {/* Honest Scope Disclosure */}
            <div className="mt-8 pt-6 border-t border-line-dark">
              <p className="text-xs text-cream/70 leading-relaxed">
                Transparency note: India Trust Pass is a private preparation
                framework in development—not a government visa, official tourism
                accreditation, insurance policy, or guaranteed security service.
                Official visas are issued exclusively by the Government of India.
              </p>
            </div>
          </motion.div>

          {/* Right Four Pillars Grid with Quiet Emblem */}
          <div className="lg:col-span-7">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-10">
              {TRUST_PASS_PILLARS.map((pillar, idx) => (
                <motion.div
                  key={pillar.index}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{
                    duration: 0.55,
                    delay: idx * 0.08,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="pt-5 border-t border-gold-soft/35"
                >
                  <span className="text-xs font-medium text-gold-soft tabular-nums">
                    {pillar.index}
                  </span>
                  <h3 className="mt-2 font-editorial text-2xl font-medium text-cream leading-snug">
                    {pillar.title}
                  </h3>
                  <p className="mt-2.5 text-sm text-cream/78 leading-relaxed">
                    {pillar.description}
                  </p>
                </motion.div>
              ))}
            </div>

            {/* Subtle Pass Preview Frame (Zero fake barcode or fake verification stamp) */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.65, delay: 0.25 }}
              className="mt-10 p-6 sm:p-7 rounded-2xl bg-burgundy-deep border border-gold-soft/25 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6"
            >
              <div>
                <p className="text-xs text-gold-soft tracking-wide">
                  Planned Companion Format · Phase 2–3
                </p>
                <p className="mt-1.5 font-editorial text-2xl text-cream">
                  India Trust Pass Dossier
                </p>
                <p className="mt-1 text-sm text-cream/70">
                  Private itinerary · Cultural guide · Regional safety references
                </p>
              </div>
              <div className="w-20 h-20 shrink-0 opacity-90" aria-hidden="true">
                <SpatialFallback
                  variant="hero"
                  label="India Trust Pass geometric emblem"
                />
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
