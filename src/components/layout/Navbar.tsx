import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, User, X } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { AuthModal } from '@/src/components/auth/AuthModal';

interface NavbarProps {
  onOpenInquiry: () => void;
  onOpenPortal?: () => void;
  onOpenPlanner?: () => void;
}

const NAV_LINKS = [
  { label: 'Destinations', href: '#destinations' },
  { label: 'Experiences', href: '#experiences' },
  { label: 'Trust Pass', href: '#trust-pass' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'FAQ', href: '#faq' },
];

export function Navbar({ onOpenInquiry, onOpenPortal, onOpenPlanner }: NavbarProps) {
  const { user, authReady, signingIn } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-40 transition-colors duration-300 ${
          scrolled
            ? 'bg-cream/96 border-b border-line text-ink'
            : 'bg-burgundy-deep/55 border-b border-cream/10 text-cream'
        }`}
      >
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 h-16 md:h-[72px] flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="#top"
            className="font-editorial text-2xl font-semibold tracking-tight whitespace-nowrap shrink-0"
          >
            India Visit
          </a>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-6"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors relative py-1 after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1px] after:w-0 hover:after:w-full after:transition-all after:duration-200 ${
                  scrolled
                    ? 'text-ink-muted hover:text-burgundy after:bg-burgundy'
                    : 'text-cream/85 hover:text-cream after:bg-gold-soft'
                }`}
              >
                {link.label}
              </a>
            ))}
            {onOpenPlanner && (
              <button
                type="button"
                onClick={onOpenPlanner}
                className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors relative py-1 cursor-pointer after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1px] after:w-0 hover:after:w-full after:transition-all after:duration-200 ${
                  scrolled
                    ? 'text-burgundy hover:text-terracotta after:bg-terracotta'
                    : 'text-gold-soft hover:text-cream after:bg-gold-soft'
                }`}
              >
                Trip Planner
              </button>
            )}
          </nav>

          {/* Zone 3: Auth + 1 primary CTA (+ mobile menu button on small viewports) */}
          <div className="flex items-center gap-3 shrink-0">
            {authReady &&
              (user ? (
                <button
                  type="button"
                  onClick={() => (onOpenPortal ? onOpenPortal() : setAuthModalOpen(true))}
                  aria-label="Open Traveller Portal"
                  className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scrolled
                      ? 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                      : 'text-cream/90 hover:text-cream hover:bg-cream/10'
                  }`}
                >
                  <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="max-w-[110px] truncate">
                    {user.displayName?.split(' ')[0] ?? 'Portal'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  disabled={signingIn}
                  className={`hidden md:inline-flex items-center justify-center px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                    scrolled
                      ? 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                      : 'text-cream/90 hover:text-cream hover:bg-cream/10'
                  }`}
                >
                  {signingIn ? 'Signing in…' : 'Sign In'}
                </button>
              ))}

            <button
              type="button"
              onClick={onOpenInquiry}
              className={`hidden sm:inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scrolled
                  ? 'bg-burgundy text-cream hover:bg-burgundy-deep'
                  : 'bg-cream text-burgundy hover:bg-cream-warm'
              }`}
            >
              Plan Journey
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className={`lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg transition-colors cursor-pointer ${
                scrolled ? 'text-ink hover:bg-cream-warm' : 'text-cream hover:bg-cream/10'
              }`}
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMobileMenuOpen(false)}
              className="absolute inset-0 bg-ink/55"
              aria-hidden="true"
            />
            <motion.aside
              id="mobile-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="absolute top-0 right-0 bottom-0 w-[min(86vw,340px)] bg-cream text-ink p-6 flex flex-col justify-between shadow-2xl"
            >
              <div>
                <div className="flex items-center justify-between pb-6 border-b border-line">
                  <span className="font-editorial text-2xl font-semibold text-burgundy">
                    India Visit
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="inline-flex items-center justify-center w-11 h-11 rounded-lg text-ink hover:bg-cream-warm cursor-pointer"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <nav aria-label="Mobile menu links" className="mt-6 flex flex-col gap-1">
                  {NAV_LINKS.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="min-h-[48px] flex items-center text-base font-medium text-ink hover:text-burgundy border-b border-line/60 transition-colors"
                    >
                      {link.label}
                    </a>
                  ))}
                  {onOpenPlanner && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenPlanner();
                      }}
                      className="min-h-[48px] w-full flex items-center justify-between text-base font-medium text-burgundy hover:text-terracotta border-b border-line/60 transition-colors text-left cursor-pointer"
                    >
                      <span>Trip Planner</span>
                    </button>
                  )}
                  {onOpenPortal && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenPortal();
                      }}
                      className="min-h-[48px] w-full flex items-center justify-between text-base font-medium text-burgundy hover:text-terracotta border-b border-line/60 transition-colors text-left cursor-pointer"
                    >
                      <span>Traveller Portal</span>
                      <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}
                </nav>
              </div>

              <div className="pt-6 space-y-3">
                {authReady &&
                  (user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setAuthModalOpen(true);
                      }}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-line text-ink text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer"
                    >
                      <User className="w-4 h-4" aria-hidden="true" />
                      Account ({user.displayName?.split(' ')[0] ?? 'Profile'})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setAuthModalOpen(true);
                      }}
                      disabled={signingIn}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-burgundy/30 text-burgundy text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {signingIn ? 'Signing in…' : 'Sign In / Register'}
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInquiry();
                  }}
                  className="w-full min-h-[48px] px-6 py-3 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
                >
                  Plan Your Journey
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onOpenPortal={onOpenPortal}
      />
    </>
  );
}
