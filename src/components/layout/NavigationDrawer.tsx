import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  Compass,
  Download,
  ExternalLink,
  FileCheck2,
  Home,
  Info,
  Landmark,
  LogIn,
  LogOut,
  MapPin,
  Phone,
  PlaneLanding,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigation } from '@/src/context/NavigationContext';
import { infoSectionHash } from '@/src/lib/navigation';

const INFO_DRAWER_ITEMS = [
  { label: 'Indian Visa Overview', href: infoSectionHash('visa_overview'), section: 'visa_overview' as const, icon: BookOpen },
  { label: 'Visa Categories', href: infoSectionHash('visa_categories'), section: 'visa_categories' as const, icon: Info },
  { label: 'Official Application Links', href: infoSectionHash('official_links'), section: 'official_links' as const, icon: ExternalLink },
  { label: 'Document Checklist', href: infoSectionHash('documents'), section: 'documents' as const, icon: FileCheck2 },
  { label: 'Entry & Exit Information', href: infoSectionHash('entry_exit'), section: 'entry_exit' as const, icon: ShieldCheck },
  { label: 'Customs & Currency', href: infoSectionHash('customs'), section: 'customs' as const, icon: Landmark },
  { label: 'Currency Declaration', href: infoSectionHash('currency'), section: 'currency' as const, icon: Landmark },
  { label: 'Travel Preparation', href: infoSectionHash('preparation'), section: 'preparation' as const, icon: ClipboardCheck },
  { label: 'Airport Arrival Guide', href: infoSectionHash('airport_arrival'), section: 'airport_arrival' as const, icon: PlaneLanding },
  { label: 'Emergency Contacts', href: infoSectionHash('emergency'), section: 'emergency' as const, icon: Phone },
];

export function NavigationDrawer() {
  const { user, authReady, signingIn, signOut } = useAuth();
  const {
    route,
    drawerOpen,
    setDrawerOpen,
    hamburgerButtonRef,
    navigateHash,
    openAuthModal,
    openInquiryModal,
    downloadTravelPack,
  } = useNavigation();

  const [infoExpanded, setInfoExpanded] = useState(true);
  const [journeyExpanded, setJourneyExpanded] = useState(false);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Sync collapsible default when opened while inside Info Centre
  useEffect(() => {
    if (drawerOpen) {
      if (route.view === 'info') {
        setInfoExpanded(true);
      }
      wasOpenRef.current = true;
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      hamburgerButtonRef.current?.focus();
    }
  }, [drawerOpen, route.view, hamburgerButtonRef]);

  // Body scroll lock, Escape close, and Tab focus trap
  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const rafId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen, setDrawerOpen]);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, hash: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      setDrawerOpen(false);
      return;
    }
    e.preventDefault();
    navigateHash(hash);
  };

  const isMainActive = (key: string) => {
    if (key === 'home') return route.view === 'home' && (!route.anchor || route.anchor === 'top');
    if (key === 'about') return route.view === 'home' && route.anchor === 'trust-pass';
    if (key === 'destinations') return route.view === 'home' && route.anchor === 'destinations';
    if (key === 'experiences') return route.view === 'home' && route.anchor === 'experiences';
    if (key === 'planner') return route.view === 'planner' || route.view === 'shared';
    if (key === 'info') return route.view === 'info' && route.mode === 'guide';
    if (key === 'portal') return route.view === 'portal';
    return false;
  };

  const navLinkClass = (active: boolean) =>
    `min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
      active
        ? 'bg-burgundy text-cream'
        : 'text-ink hover:text-burgundy hover:bg-cream-warm'
    }`;

  return (
    <AnimatePresence>
      {drawerOpen && (
        <div className="fixed inset-0 z-50">
          {/* Subtle backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/55 backdrop-blur-[1px]"
            aria-hidden="true"
          />

          {/* Slide-in Drawer */}
          <motion.aside
            ref={drawerRef}
            id="india-visit-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Site navigation menu"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-0 right-0 bottom-0 w-[min(90vw,360px)] bg-cream text-ink shadow-2xl border-l border-line flex flex-col"
          >
            {/* Header */}
            <div className="shrink-0 h-16 px-5 border-b border-line bg-cream-light flex items-center justify-between gap-3">
              <a
                href="#top"
                onClick={(e) => handleLinkClick(e, '#top')}
                className="font-editorial text-2xl font-semibold text-burgundy tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
              >
                India Visit
              </a>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-burgundy hover:bg-cream-warm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable Body */}
            <nav
              aria-label="Navigation sections"
              className="flex-1 overflow-y-auto px-4 py-5 space-y-6"
            >
              {/* MAIN NAVIGATION */}
              <div className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-terracotta">
                  Main Navigation
                </p>
                <a
                  href="#top"
                  aria-current={isMainActive('home') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#top')}
                  className={navLinkClass(isMainActive('home'))}
                >
                  <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Home</span>
                </a>
                <a
                  href="#trust-pass"
                  aria-current={isMainActive('about') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#trust-pass')}
                  className={navLinkClass(isMainActive('about'))}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>About India Visit</span>
                </a>
                <a
                  href="#destinations"
                  aria-current={isMainActive('destinations') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#destinations')}
                  className={navLinkClass(isMainActive('destinations'))}
                >
                  <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Explore Destinations</span>
                </a>
                <a
                  href="#experiences"
                  aria-current={isMainActive('experiences') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#experiences')}
                  className={navLinkClass(isMainActive('experiences'))}
                >
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Experiences</span>
                </a>
                <a
                  href="#planner"
                  aria-current={isMainActive('planner') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#planner')}
                  className={navLinkClass(isMainActive('planner'))}
                >
                  <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Trip Planner</span>
                </a>
                <a
                  href="#info-center"
                  aria-current={isMainActive('info') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#info-center')}
                  className={navLinkClass(isMainActive('info'))}
                >
                  <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Traveller Information Centre</span>
                </a>
                <a
                  href="#portal"
                  aria-current={isMainActive('portal') ? 'page' : undefined}
                  onClick={(e) => handleLinkClick(e, '#portal')}
                  className={navLinkClass(isMainActive('portal'))}
                >
                  <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Traveller Portal</span>
                </a>
              </div>

              {/* TRAVELLER INFORMATION (collapsible) */}
              <div className="pt-4 border-t border-line">
                <button
                  type="button"
                  aria-expanded={infoExpanded}
                  aria-controls="drawer-info-group"
                  onClick={() => setInfoExpanded((v) => !v)}
                  className="w-full min-h-[40px] px-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-terracotta hover:text-burgundy rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                >
                  <span>Traveller Information</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      infoExpanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <AnimatePresence initial={false}>
                  {infoExpanded && (
                    <motion.div
                      id="drawer-info-group"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden mt-1 space-y-0.5"
                    >
                      {INFO_DRAWER_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const active =
                          route.view === 'info' &&
                          route.mode === 'guide' &&
                          (route.section ?? 'visa_overview') === item.section;
                        return (
                          <a
                            key={item.section}
                            href={item.href}
                            aria-current={active ? 'page' : undefined}
                            onClick={(e) => handleLinkClick(e, item.href)}
                            className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                              active
                                ? 'bg-burgundy/10 text-burgundy font-semibold'
                                : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                          </a>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* MY JOURNEY (collapsible) */}
              <div className="pt-4 border-t border-line">
                <button
                  type="button"
                  aria-expanded={journeyExpanded}
                  aria-controls="drawer-journey-group"
                  onClick={() => setJourneyExpanded((v) => !v)}
                  className="w-full min-h-[40px] px-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-terracotta hover:text-burgundy rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                >
                  <span>My Journey</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      journeyExpanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <AnimatePresence initial={false}>
                  {journeyExpanded && (
                    <motion.div
                      id="drawer-journey-group"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden mt-1 space-y-0.5"
                    >
                      <a
                        href="#portal/profile"
                        aria-current={route.view === 'portal' && route.section === 'profile' ? 'page' : undefined}
                        onClick={(e) => handleLinkClick(e, '#portal/profile')}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          route.view === 'portal' && route.section === 'profile'
                            ? 'bg-burgundy/10 text-burgundy font-semibold'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                        }`}
                      >
                        <User className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>My Travel Profile</span>
                      </a>
                      <a
                        href="#info-center/prepare"
                        aria-current={
                          route.view === 'info' &&
                          route.mode === 'prepare' &&
                          (!route.prepTab || route.prepTab === 'overview')
                            ? 'page'
                            : undefined
                        }
                        onClick={(e) => handleLinkClick(e, '#info-center/prepare')}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          route.view === 'info' &&
                          route.mode === 'prepare' &&
                          (!route.prepTab || route.prepTab === 'overview')
                            ? 'bg-burgundy/10 text-burgundy font-semibold'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                        }`}
                      >
                        <ClipboardCheck className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>My Preparation Checklist</span>
                      </a>
                      <a
                        href="#portal/saved"
                        aria-current={route.view === 'portal' && route.section === 'saved' ? 'page' : undefined}
                        onClick={(e) => handleLinkClick(e, '#portal/saved')}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          route.view === 'portal' && route.section === 'saved'
                            ? 'bg-burgundy/10 text-burgundy font-semibold'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                        }`}
                      >
                        <Bookmark className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>My Saved Information</span>
                      </a>
                      <a
                        href="#info-center/prepare/timeline"
                        onClick={(e) => handleLinkClick(e, '#info-center/prepare/timeline')}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                          route.view === 'info' &&
                          route.mode === 'prepare' &&
                          route.prepTab === 'timeline'
                            ? 'bg-burgundy/10 text-burgundy font-semibold'
                            : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                        }`}
                      >
                        <CalendarClock className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>My Travel Timeline</span>
                      </a>
                      <button
                        type="button"
                        onClick={downloadTravelPack}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-lg flex items-center gap-2.5 text-sm text-ink-muted hover:text-burgundy hover:bg-cream-warm text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                      >
                        <Download className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>Download Travel Pack</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* ACCOUNT (state-aware) */}
              <div className="pt-4 border-t border-line space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-terracotta">
                  Account
                </p>
                {!authReady ? (
                  <p className="px-3 py-2 text-xs text-ink-muted">Checking account status…</p>
                ) : user ? (
                  <>
                    <button
                      type="button"
                      onClick={() => openAuthModal('account')}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2.5 text-sm font-medium text-ink hover:text-burgundy hover:bg-cream-warm text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                    >
                      <User className="w-4 h-4 shrink-0 text-burgundy" aria-hidden="true" />
                      <span className="truncate">
                        My Account ({user.displayName?.split(' ')[0] ?? 'Profile'})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        void signOut();
                      }}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2.5 text-sm font-medium text-ink-muted hover:text-red-700 hover:bg-red-50/70 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                    >
                      <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => openAuthModal('signin')}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2.5 text-sm font-medium text-burgundy hover:bg-cream-warm text-left cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                    >
                      <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{signingIn ? 'Signing in…' : 'Sign In'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => openAuthModal('register')}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2.5 text-sm font-medium text-ink hover:text-burgundy hover:bg-cream-warm text-left cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Create Account</span>
                    </button>
                  </>
                )}
              </div>
            </nav>

            {/* Primary Inquiry Footer Action */}
            <div className="shrink-0 p-4 border-t border-line bg-cream-light">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  openInquiryModal();
                }}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2"
              >
                Plan Your Journey
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
