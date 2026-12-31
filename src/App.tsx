/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Navbar } from '@/src/components/layout/Navbar';
import { NavigationDrawer } from '@/src/components/layout/NavigationDrawer';
import { Footer } from '@/src/components/layout/Footer';
import { HeroSection } from '@/src/components/sections/HeroSection';
import { DestinationsSection } from '@/src/components/sections/DestinationsSection';
import { ExperiencesSection } from '@/src/components/sections/ExperiencesSection';
import { TrustPassSection } from '@/src/components/sections/TrustPassSection';
import { PlanningStepsSection } from '@/src/components/sections/PlanningStepsSection';
import { VerifiedStoriesSection } from '@/src/components/sections/VerifiedStoriesSection';
import { FaqSection } from '@/src/components/sections/FaqSection';
import { JourneyInquiryModal } from '@/src/components/modals/JourneyInquiryModal';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { AuthProvider } from '@/src/context/AuthContext';
import { NavigationProvider, useNavigation } from '@/src/context/NavigationContext';

const TravellerPortal = lazy(() =>
  import('@/src/components/portal/TravellerPortal').then((m) => ({
    default: m.TravellerPortal,
  }))
);
const TripPlanner = lazy(() =>
  import('@/src/components/planner/TripPlanner').then((m) => ({
    default: m.TripPlanner,
  }))
);
const SharedItineraryView = lazy(() =>
  import('@/src/components/planner/SharedItineraryView').then((m) => ({
    default: m.SharedItineraryView,
  }))
);
const TravellerInfoCenter = lazy(() =>
  import('@/src/components/info/TravellerInfoCenter').then((m) => ({
    default: m.TravellerInfoCenter,
  }))
);
const InfoCmsDashboard = lazy(() =>
  import('@/src/components/admin/InfoCmsDashboard').then((m) => ({
    default: m.InfoCmsDashboard,
  }))
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen bg-cream text-burgundy flex flex-col items-center justify-center p-8 text-center"
    >
      <div className="h-8 w-8 rounded-full border-2 border-burgundy/20 border-t-burgundy animate-spin" />
      <p className="mt-4 text-sm text-ink-muted">Loading section…</p>
    </div>
  );
}

interface AppContentProps {
  inquiryOpen: boolean;
  preselectedDestination: string | null;
  onCloseInquiry: () => void;
  onOpenInquiry: (destination?: string) => void;
}

function AppContent({
  inquiryOpen,
  preselectedDestination,
  onCloseInquiry,
  onOpenInquiry,
}: AppContentProps) {
  const { route, navigateHash } = useNavigation();

  const openPortal = () => navigateHash('#portal');
  const openPlanner = () => navigateHash('#planner');
  const openInfoCenter = () => navigateHash('#info-center');
  const closeToHome = () => navigateHash('#top');

  return (
    <>
      <NavigationDrawer />

      {route.view === 'portal' ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <TravellerPortal
            initialSection={route.section}
            onExitPortal={closeToHome}
            onOpenPlanner={openPlanner}
            onOpenInfoCenter={openInfoCenter}
          />
        </Suspense>
      ) : route.view === 'planner' ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <TripPlanner onExit={closeToHome} onOpenPortal={openPortal} />
        </Suspense>
      ) : route.view === 'shared' ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <SharedItineraryView
            shareId={route.shareId}
            onExit={closeToHome}
            onOpenPlanner={openPlanner}
          />
        </Suspense>
      ) : route.view === 'cms_admin' ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <InfoCmsDashboard
            initialSection={route.cmsSection ?? 'overview'}
            initialArticleId={route.cmsArticleId ?? null}
            initialHistoryArticleId={route.cmsHistoryArticleId ?? null}
            initialSourceId={route.cmsSourceId ?? null}
            initialReviewArticleId={route.cmsReviewArticleId ?? null}
            onExitToInfoCenter={openInfoCenter}
          />
        </Suspense>
      ) : route.view === 'info' ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <TravellerInfoCenter
            initialView={route.mode}
            initialSection={route.section}
            initialPrepTab={route.prepTab}
            initialArticleSlug={route.articleSlug}
            onExit={closeToHome}
            onOpenPlanner={openPlanner}
            onOpenPortal={openPortal}
          />
        </Suspense>
      ) : (
        <div className="min-h-screen flex flex-col bg-cream text-ink">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:px-4 focus:py-2 focus:bg-burgundy focus:text-cream focus:rounded-lg"
          >
            Skip to main content
          </a>

          <Navbar
            onOpenInquiry={() => onOpenInquiry()}
            onOpenPortal={openPortal}
            onOpenPlanner={openPlanner}
            onOpenInfoCenter={openInfoCenter}
          />

          <main id="main-content" className="flex-1">
            <HeroSection onOpenInquiry={() => onOpenInquiry()} />
            <DestinationsSection onSelectForInquiry={(name) => onOpenInquiry(name)} />
            <ExperiencesSection />
            <TrustPassSection />
            <PlanningStepsSection
              onOpenInquiry={() => onOpenInquiry()}
              onOpenPlanner={openPlanner}
            />
            <VerifiedStoriesSection onOpenInquiry={() => onOpenInquiry()} />
            <FaqSection />
          </main>

          <Footer
            onOpenInquiry={() => onOpenInquiry()}
            onOpenPlanner={openPlanner}
            onOpenInfoCenter={openInfoCenter}
          />
        </div>
      )}

      <JourneyInquiryModal
        isOpen={inquiryOpen}
        preselectedDestination={preselectedDestination}
        onClose={onCloseInquiry}
      />
    </>
  );
}

export default function App() {
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [preselectedDestination, setPreselectedDestination] = useState<string | null>(null);

  const openInquiry = (destination?: string) => {
    setPreselectedDestination(destination ?? null);
    setInquiryOpen(true);
  };

  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <NavigationProvider onOpenInquiry={openInquiry}>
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
            <AppContent
              inquiryOpen={inquiryOpen}
              preselectedDestination={preselectedDestination}
              onCloseInquiry={() => setInquiryOpen(false)}
              onOpenInquiry={openInquiry}
            />
          </ErrorBoundary>
        </NavigationProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
