import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { PLANNING_STEPS } from '@/src/data/content';
import { useDeviceCapabilities } from '@/src/hooks/useDeviceCapabilities';

gsap.registerPlugin(ScrollTrigger);

interface PlanningStepsSectionProps {
  onOpenInquiry: () => void;
  onOpenPlanner?: () => void;
}

export function PlanningStepsSection({ onOpenInquiry, onOpenPlanner }: PlanningStepsSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const { prefersReducedMotion } = useDeviceCapabilities();

  useEffect(() => {
    if (prefersReducedMotion || !sectionRef.current) return;

    const ctx = gsap.context(() => {
      if (progressRef.current) {
        gsap.fromTo(
          progressRef.current,
          { scaleX: 0 },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: sectionRef.current,
              start: 'top 72%',
              end: 'bottom 70%',
              scrub: 0.4,
            },
          }
        );
      }

      gsap.fromTo(
        '.planning-step-card',
        { y: 24, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.65,
          stagger: 0.1,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 75%',
            once: true,
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, [prefersReducedMotion]);

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      className="py-20 md:py-28 bg-cream text-ink scroll-mt-16"
    >
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-terracotta tracking-wide mb-3">
              Travel Planning Steps
            </p>
            <h2 className="font-editorial text-[clamp(2rem,3.8vw,3.35rem)] leading-[1.1] font-medium text-burgundy">
              A calm path from first curiosity to arrival.
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
            {onOpenPlanner && (
              <button
                type="button"
                onClick={onOpenPlanner}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-lg border border-burgundy/35 text-burgundy text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer whitespace-nowrap"
              >
                Open Trip Planner
              </button>
            )}
            <button
              type="button"
              onClick={onOpenInquiry}
              className="inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer whitespace-nowrap"
            >
              Begin Step 01
            </button>
          </div>
        </div>

        {/* GSAP-controlled subtle progress rail */}
        <div
          aria-hidden="true"
          className="hidden lg:block relative h-[1px] bg-line mb-10 overflow-hidden"
        >
          <div
            ref={progressRef}
            className="absolute inset-0 bg-terracotta origin-left"
          />
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-7">
          {PLANNING_STEPS.map((step) => (
            <li
              key={step.number}
              className="planning-step-card flex flex-col pt-6 border-t border-line lg:border-t-0 lg:pt-0"
            >
              <div className="flex items-baseline justify-between gap-4 mb-4">
                <span className="font-editorial text-4xl font-medium text-terracotta tabular-nums">
                  {step.number}
                </span>
                <span className="text-xs text-ink-muted tabular-nums">
                  {step.duration}
                </span>
              </div>
              <h3 className="font-editorial text-2xl font-medium text-burgundy leading-snug">
                {step.title}
              </h3>
              <p className="mt-3 text-sm text-ink-muted leading-relaxed flex-1">
                {step.description}
              </p>
              <p className="mt-5 pt-4 border-t border-line/70 text-xs font-medium text-ink">
                Outcome: {step.deliverable}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
