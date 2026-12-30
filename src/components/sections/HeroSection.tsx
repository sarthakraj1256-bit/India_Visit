import { motion } from 'framer-motion';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { HERO_IMAGE } from '@/src/data/content';
import { SafeImage } from '@/src/components/ui/SafeImage';
import { SpatialShowcase } from '@/src/components/three/SpatialShowcase';

interface HeroSectionProps {
  onOpenInquiry: () => void;
}

export function HeroSection({ onOpenInquiry }: HeroSectionProps) {
  return (
    <section
      id="top"
      className="relative min-h-[100svh] flex flex-col justify-between bg-burgundy-deep text-cream on-dark overflow-hidden"
    >
      {/* Full-bleed background photograph with measured contrast scrim */}
      <div className="absolute inset-0">
        <SafeImage
          src={HERO_IMAGE.url}
          alt={HERO_IMAGE.alt}
          loading="eager"
          decoding="sync"
          fetchPriority="high"
          className="w-full h-full"
          fallbackTitle="Udaipur, Rajasthan"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-burgundy-deep/92 via-burgundy-deep/68 to-burgundy-deep/38"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-burgundy-deep/90 via-transparent to-burgundy-deep/45"
        />
      </div>

      {/* Main Hero Content */}
      <div className="relative z-10 max-w-[1280px] w-full mx-auto px-5 sm:px-8 pt-28 md:pt-36 pb-10 flex-1 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center w-full">
          {/* Left Typography Column */}
          <div className="lg:col-span-7 max-w-2xl">
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="text-sm font-medium text-gold-soft tracking-wide mb-5"
            >
              International Travel Concierge · Crafted for First-Time &amp; Returning Travellers
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.75, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="font-editorial font-medium leading-[1.06] tracking-[-0.015em] text-cream text-[clamp(2.5rem,5.2vw,4.65rem)]"
            >
              Experience India with quiet clarity and genuine warmth.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mt-6 text-base sm:text-lg text-cream/85 leading-relaxed max-w-[54ch]"
            >
              From Rajput courtyards and misty Malabar waterways to dawn riverfronts
              and high Himalayan valleys, India Visit helps international guests
              prepare thoughtfully and travel at a human pace.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="mt-9 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5"
            >
              <button
                type="button"
                onClick={onOpenInquiry}
                className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-7 py-3 rounded-lg bg-terracotta text-cream text-sm font-medium hover:bg-terracotta-dark transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Plan Your Journey</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <a
                href="#destinations"
                className="inline-flex items-center justify-center min-h-[48px] px-7 py-3 rounded-lg border border-cream/35 text-cream text-sm font-medium hover:bg-cream/10 transition-colors whitespace-nowrap"
              >
                Explore Regions
              </a>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.7, delay: 0.36 }}
              className="mt-10 pt-6 border-t border-cream/16 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-cream/75"
            >
              <span>Udaipur · Jaipur · Kerala · Varanasi · Ladakh</span>
              <span aria-hidden="true" className="hidden sm:inline text-gold-soft/60">
                |
              </span>
              <span>Independent planning · Cultural briefing included</span>
            </motion.div>
          </div>

          {/* Right Selective 3D Showcase Column */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.9, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 flex flex-col items-center justify-center"
          >
            <div className="relative w-full max-w-[300px] sm:max-w-[360px] lg:max-w-[420px] aspect-square mx-auto">
              <SpatialShowcase variant="hero" />
            </div>
            <p className="mt-2 text-xs text-cream/65 text-center tracking-wide">
              Move pointer to tilt · Celestial compass inspired by Jaipur’s Jantar Mantar
            </p>
          </motion.div>
        </div>
      </div>

      {/* Subtle Scroll Cue */}
      <div className="relative z-10 max-w-[1280px] w-full mx-auto px-5 sm:px-8 pb-7 flex items-center justify-between text-xs text-cream/70">
        <a
          href="#destinations"
          className="inline-flex items-center gap-2 hover:text-cream transition-colors py-1"
        >
          <ArrowDown className="w-3.5 h-3.5 text-gold-soft" aria-hidden="true" />
          <span>Scroll to explore</span>
        </a>
        <span className="hidden sm:inline tabular-nums">
          Lake Pichola · 24.5764° N, 73.6805° E
        </span>
      </div>
    </section>
  );
}
