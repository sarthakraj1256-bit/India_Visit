import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ClipboardCheck, User } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigation } from '@/src/context/NavigationContext';
import { infoSectionHash } from '@/src/lib/navigation';
import { INFO_SECTIONS } from '@/src/types/infoCenter';

interface SiteHeaderProps {
  /** 'hero' overlays transparently over the homepage hero until scrolled; 'solid' sits cleanly above interior views */
  variant?: 'hero' | 'solid';
  /** Optional compact page-specific action buttons rendered before the hamburger menu (e.g., Planner Save/Share/PDF) */
  rightSlot?: ReactNode;
  /** Optional primary CTA button on homepage */
  showInquiryCta?: boolean;
  /** Subtle section label beside the brand on sub-pages */
  subtitle?: string;
}

export function SiteHeader({
  variant = 'solid',
  rightSlot,
  showInquiryCta = false,
  subtitle,
}: SiteHeaderProps) {
  const { user, authReady, signingIn } = useAuth();
  const {
    route,
    drawerOpen,
    toggleDrawer,
    hamburgerButtonRef,
    navigateHash,
    openAuthModal,
    openInquiryModal,
  } = useNavigation();

  const [scrolled, setScrolled] = useState(false);
  const [infoDropdownOpen, setInfoDropdownOpen] = useState(false);
  const dropdownContainerRef = useRef<HTMLDivElement | null>(null);
  const infoTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (variant !== 'hero') return;
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [variant]);

  // Close Info Centre dropdown on outside click or Escape
  useEffect(() => {
    if (!infoDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(e.target as Node)
      ) {
        setInfoDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInfoDropdownOpen(false);
        infoTriggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [infoDropdownOpen]);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  const isTransparentHero = variant === 'hero' && !scrolled;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, hash: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      setInfoDropdownOpen(false);
      return;
    }
    e.preventDefault();
    setInfoDropdownOpen(false);
    navigateHash(hash);
  };

  const linkClass = (active: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors relative py-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
      isTransparentHero
        ? active
          ? 'text-gold-soft'
          : 'text-cream/90 hover:text-cream'
        : active
          ? 'text-burgundy underline decoration-terracotta decoration-2 underline-offset-8'
          : 'text-ink-muted hover:text-burgundy'
    }`;

  const hamburgerBarColor = isTransparentHero ? 'bg-cream' : 'bg-burgundy';

  return (
    <header
      className={`${
        variant === 'hero' ? 'fixed top-0 inset-x-0 z-40' : 'sticky top-0 z-30'
      } transition-colors duration-300 ${
        isTransparentHero
          ? 'bg-burgundy-deep/55 border-b border-cream/10 text-cream'
          : 'bg-cream-light/95 backdrop-blur-md border-b border-line text-ink'
      }`}
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand Wordmark */}
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="#top"
            onClick={(e) => handleLinkClick(e, '#top')}
            className={`font-editorial text-2xl font-semibold tracking-tight whitespace-nowrap shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
              isTransparentHero ? 'text-cream' : 'text-burgundy'
            }`}
          >
            India Visit
          </a>
          {subtitle && (
            <>
              <span
                className={`hidden sm:inline-block h-4 w-px ${
                  isTransparentHero ? 'bg-cream/25' : 'bg-line'
                }`}
                aria-hidden="true"
              />
              <span
                className={`hidden sm:inline text-xs font-medium truncate max-w-[180px] ${
                  isTransparentHero ? 'text-cream/80' : 'text-ink-muted'
                }`}
              >
                {subtitle}
              </span>
            </>
          )}
        </div>

        {/* Desktop Primary Navigation */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-5 xl:gap-6">
          <a
            href="#destinations"
            onClick={(e) => handleLinkClick(e, '#destinations')}
            className={linkClass(route.view === 'home' && route.anchor === 'destinations')}
          >
            Destinations
          </a>
          <a
            href="#experiences"
            onClick={(e) => handleLinkClick(e, '#experiences')}
            className={linkClass(route.view === 'home' && route.anchor === 'experiences')}
          >
            Experiences
          </a>

          {/* Info Centre Compact Mega-Menu Dropdown */}
          <div
            ref={dropdownContainerRef}
            className="relative"
            onMouseEnter={() => {
              if (closeTimeoutRef.current !== null) {
                window.clearTimeout(closeTimeoutRef.current);
                closeTimeoutRef.current = null;
              }
              setInfoDropdownOpen(true);
            }}
            onMouseLeave={() => {
              closeTimeoutRef.current = window.setTimeout(() => {
                setInfoDropdownOpen(false);
              }, 160);
            }}
          >
            <button
              ref={infoTriggerRef}
              type="button"
              aria-expanded={infoDropdownOpen}
              aria-haspopup="menu"
              onClick={() => setInfoDropdownOpen((v) => !v)}
              className={`${linkClass(route.view === 'info')} inline-flex items-center gap-1 cursor-pointer`}
            >
              <span>Info Centre</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  infoDropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence>
              {infoDropdownOpen && (
                <motion.div
                  role="menu"
                  aria-label="Traveller Information Centre sections"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.16 }}
                  className="absolute left-1/2 -translate-x-1/2 top-full pt-3 w-[520px] z-50"
                >
                  <div className="rounded-2xl bg-cream-light border border-line shadow-2xl p-4 text-ink space-y-3">
                    <div className="flex items-center justify-between px-2 pb-2 border-b border-line">
                      <a
                        role="menuitem"
                        href="#info-center"
                        onClick={(e) => handleLinkClick(e, '#info-center')}
                        className="font-editorial text-lg font-medium text-burgundy hover:text-terracotta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                      >
                        Traveller Information Centre
                      </a>
                      <a
                        role="menuitem"
                        href="#info-center/prepare"
                        onClick={(e) => handleLinkClick(e, '#info-center/prepare')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy px-2.5 py-1.5 rounded-lg bg-cream-warm hover:bg-burgundy hover:text-cream transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        My Preparation
                      </a>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {INFO_SECTIONS.map((sec) => {
                        const active =
                          route.view === 'info' &&
                          route.mode === 'guide' &&
                          (route.section ?? 'visa_overview') === sec.id;
                        return (
                          <a
                            key={sec.id}
                            role="menuitem"
                            href={infoSectionHash(sec.id)}
                            onClick={(e) => handleLinkClick(e, infoSectionHash(sec.id))}
                            className={`px-2.5 py-2 rounded-lg text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                              active
                                ? 'bg-burgundy text-cream font-medium'
                                : 'text-ink hover:bg-cream-warm hover:text-burgundy'
                            }`}
                          >
                            <span className="block font-medium">{sec.label}</span>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <a
            href="#planner"
            onClick={(e) => handleLinkClick(e, '#planner')}
            className={linkClass(route.view === 'planner' || route.view === 'shared')}
          >
            Trip Planner
          </a>
        </nav>

        {/* Right Actions + Animated Hamburger */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {rightSlot}

          {authReady && (
            user ? (
              <a
                href="#portal"
                onClick={(e) => handleLinkClick(e, '#portal')}
                aria-label="Open Traveller Portal"
                className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                  isTransparentHero
                    ? 'text-cream/90 hover:text-cream hover:bg-cream/10'
                    : route.view === 'portal'
                      ? 'bg-burgundy/10 text-burgundy'
                      : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                }`}
              >
                <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="max-w-[110px] truncate">
                  {user.displayName?.split(' ')[0] ?? 'Portal'}
                </span>
              </a>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => openAuthModal('signin')}
                className={`hidden md:inline-flex items-center justify-center px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                  isTransparentHero
                    ? 'text-cream/90 hover:text-cream hover:bg-cream/10'
                    : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                }`}
              >
                {signingIn ? 'Signing in…' : 'Sign In'}
              </button>
            )
          )}

          {showInquiryCta && (
            <button
              type="button"
              onClick={() => openInquiryModal()}
              className={`hidden sm:inline-flex items-center justify-center px-4 xl:px-5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
                isTransparentHero
                  ? 'bg-cream text-burgundy hover:bg-cream-warm'
                  : 'bg-burgundy text-cream hover:bg-burgundy-deep'
              }`}
            >
              Plan Journey
            </button>
          )}

          {/* Animated 3-line Hamburger Button -> X */}
          <button
            ref={hamburgerButtonRef}
            type="button"
            onClick={toggleDrawer}
            aria-label={drawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={drawerOpen}
            aria-controls="india-visit-nav-drawer"
            className={`inline-flex shrink-0 items-center justify-center w-11 h-11 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta ${
              isTransparentHero
                ? 'border-cream/30 hover:bg-cream/10'
                : 'border-line hover:bg-cream-warm'
            }`}
          >
            <span className="relative w-5 h-4 block" aria-hidden="true">
              <span
                className={`absolute left-0 right-0 h-[2px] rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${hamburgerBarColor} ${
                  drawerOpen ? 'top-[7px] rotate-45' : 'top-0 rotate-0'
                }`}
              />
              <span
                className={`absolute left-0 right-0 top-[7px] h-[2px] rounded-full transition-all duration-200 motion-reduce:transition-none ${hamburgerBarColor} ${
                  drawerOpen ? 'opacity-0 scale-x-0' : 'opacity-100 scale-x-100'
                }`}
              />
              <span
                className={`absolute left-0 right-0 h-[2px] rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${hamburgerBarColor} ${
                  drawerOpen ? 'top-[7px] -rotate-45' : 'top-[14px] rotate-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
