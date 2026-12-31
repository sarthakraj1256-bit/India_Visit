/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Navbar } from '@/src/components/layout/Navbar';
import { Footer } from '@/src/components/layout/Footer';
import { HeroSection } from '@/src/components/sections/HeroSection';
import { DestinationsSection } from '@/src/components/sections/DestinationsSection';
import { ExperiencesSection } from '@/src/components/sections/ExperiencesSection';
import { TrustPassSection } from '@/src/components/sections/TrustPassSection';
import { PlanningStepsSection } from '@/src/components/sections/PlanningStepsSection';
import { VerifiedStoriesSection } from '@/src/components/sections/VerifiedStoriesSection';
import { FaqSection } from '@/src/components/sections/FaqSection';
import { JourneyInquiryModal } from '@/src/components/modals/JourneyInquiryModal';
import { TravellerPortal } from '@/src/components/portal/TravellerPortal';
import { TripPlanner } from '@/src/components/planner/TripPlanner';
import { SharedItineraryView } from '@/src/components/planner/SharedItineraryView';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { AuthProvider } from '@/src/context/AuthContext';

type AppRoute =
  | { view: 'home' }
  | { view: 'portal' }
  | { view: 'planner' }
  | { view: 'shared'; shareId: string };

function parseHashRoute(): AppRoute {
  if (typeof window === 'undefined') return { view: 'home' };
  const hash = window.location.hash;
  if (hash === '#portal') return { view: 'portal' };
  if (hash === '#planner') return { view: 'planner' };
  const shareMatch = /^#planner\/share\/([a-zA-Z0-9_-]{8,128})$/.exec(hash);
  if (shareMatch) return { view: 'shared', shareId: shareMatch[1] };
  return { view: 'home' };
}

export default function App() {
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [preselectedDestination, setPreselectedDestination] = useState<string | null>(null);
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());

  useEffect(() => {
    const syncHash = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const navigateHash = (hash: string | null) => {
    if (hash) {
      if (window.location.hash !== hash) {
        window.location.hash = hash;
      }
    } else if (window.location.hash) {
      history.pushState(null, '', window.location.pathname + window.location.search);
    }
    setRoute(parseHashRoute());
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openPortal = () => navigateHash('#portal');
  const openPlanner = () => navigateHash('#planner');
  const closeToHome = () => navigateHash(null);

  const openInquiry = (destination?: string) => {
    setPreselectedDestination(destination ?? null);
    setInquiryOpen(true);
  };

  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <ErrorBoundary
          fallback={
            <div className="min-h-screen bg-cream text-burgundy flex flex-col items-center justify-center p-8 text-center">
              <h1 className="font-editorial text-4xl font-medium">India Visit</h1>
              <p className="mt-3 text-sm text-ink-muted max-w-md">
                Something unexpected interrupted the page. Please refresh your browser
                to continue exploring.
              </p>
            </div>
          }
        >
          {route.view === 'portal' ? (
            <TravellerPortal onExitPortal={closeToHome} onOpenPlanner={openPlanner} />
          ) : route.view === 'planner' ? (
            <TripPlanner onExit={closeToHome} onOpenPortal={openPortal} />
          ) : route.view === 'shared' ? (
            <SharedItineraryView
              shareId={route.shareId}
              onExit={closeToHome}
              onOpenPlanner={openPlanner}
            />
          ) : (
            <div className="min-h-screen flex flex-col bg-cream text-ink">
              <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:px-4 focus:py-2 focus:bg-burgundy focus:text-cream focus:rounded-lg"
              >
                Skip to main content
              </a>

              <Navbar
                onOpenInquiry={() => openInquiry()}
                onOpenPortal={openPortal}
                onOpenPlanner={openPlanner}
              />

              <main id="main-content" className="flex-1">
                <HeroSection onOpenInquiry={() => openInquiry()} />
                <DestinationsSection onSelectForInquiry={(name) => openInquiry(name)} />
                <ExperiencesSection />
                <TrustPassSection />
                <PlanningStepsSection
                  onOpenInquiry={() => openInquiry()}
                  onOpenPlanner={openPlanner}
                />
                <VerifiedStoriesSection onOpenInquiry={() => openInquiry()} />
                <FaqSection />
              </main>

              <Footer onOpenInquiry={() => openInquiry()} onOpenPlanner={openPlanner} />

              <JourneyInquiryModal
                isOpen={inquiryOpen}
                preselectedDestination={preselectedDestination}
                onClose={() => setInquiryOpen(false)}
              />
            </div>
          )}
        </ErrorBoundary>
      </AuthProvider>
    </MotionConfig>
  );
}
