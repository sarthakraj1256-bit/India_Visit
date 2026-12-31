import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AuthModal } from '@/src/components/auth/AuthModal';
import {
  buildAppHash,
  parseAppHash,
  type AppRoute,
} from '@/src/lib/navigation';
import { downloadTravelPackPdf } from '@/src/lib/travelPackPdf';

export type AuthModalInitialTab = 'signin' | 'register' | 'account';

interface PendingNavigation {
  hash: string;
  replace: boolean;
}

interface NavigationContextValue {
  route: AppRoute;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  hamburgerButtonRef: React.RefObject<HTMLButtonElement | null>;
  navigateHash: (hash: string, options?: { replace?: boolean; force?: boolean }) => void;
  navigateRoute: (route: AppRoute, options?: { replace?: boolean; force?: boolean }) => void;
  setUnsavedPrompt: (message: string | null) => void;
  openAuthModal: (tab?: AuthModalInitialTab) => void;
  closeAuthModal: () => void;
  openInquiryModal: (destination?: string) => void;
  downloadTravelPack: () => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

interface NavigationProviderProps {
  children: ReactNode;
  onOpenInquiry: (destination?: string) => void;
}

function scrollForRoute(route: AppRoute) {
  if (typeof window === 'undefined') return;
  if (route.view === 'home' && route.anchor && route.anchor !== 'top') {
    window.requestAnimationFrame(() => {
      const target = document.getElementById(route.anchor!);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return;
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

export function NavigationProvider({ children, onOpenInquiry }: NavigationProviderProps) {
  const [route, setRoute] = useState<AppRoute>(() => {
    if (typeof window === 'undefined') return { view: 'home', anchor: 'top' };
    if (window.location.hash) return parseAppHash(window.location.hash);
    if (window.location.pathname.startsWith('/admin/information-centre')) {
      return parseAppHash(window.location.pathname);
    }
    return { view: 'home', anchor: 'top' };
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalInitialTab>('signin');
  const [unsavedPrompt, setUnsavedPromptState] = useState<string | null>(null);
  const [pendingNav, setPendingNav] = useState<PendingNavigation | null>(null);

  const unsavedRef = useRef<string | null>(null);
  const lastCommittedHashRef = useRef<string>(
    typeof window === 'undefined' ? '' : window.location.hash
  );
  const ignoreNextHashRef = useRef(false);
  const hamburgerButtonRef = useRef<HTMLButtonElement | null>(null);

  const setUnsavedPrompt = useCallback((message: string | null) => {
    unsavedRef.current = message;
    setUnsavedPromptState(message);
  }, []);

  // Warn browser tab close/refresh when a form holds unsaved edits
  useEffect(() => {
    if (!unsavedPrompt) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = unsavedPrompt;
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [unsavedPrompt]);

  const applyHash = useCallback((targetHash: string, replace = false) => {
    const cleanTarget = targetHash === '#' || targetHash === '#top' ? '' : targetHash;
    const currentHash = window.location.hash;

    if (cleanTarget) {
      if (currentHash !== cleanTarget) {
        if (replace) {
          window.history.replaceState(null, '', cleanTarget);
        } else {
          window.history.pushState(null, '', cleanTarget);
        }
      }
    } else if (currentHash) {
      const base = window.location.pathname + window.location.search;
      if (replace) {
        window.history.replaceState(null, '', base);
      } else {
        window.history.pushState(null, '', base);
      }
    }

    lastCommittedHashRef.current = window.location.hash;
    const parsed = parseAppHash(window.location.hash);
    setRoute(parsed);
    setDrawerOpen(false);
    scrollForRoute(parsed);
  }, []);

  // Sync with browser Back / Forward buttons and direct URL edits
  useEffect(() => {
    const handleLocationSync = () => {
      if (ignoreNextHashRef.current) {
        ignoreNextHashRef.current = false;
        return;
      }
      const nextHash = window.location.hash;
      const nextRoute = parseAppHash(nextHash);
      const prevRoute = parseAppHash(lastCommittedHashRef.current);

      // Prompt only when leaving a view that actually has an unsaved form guard
      const leavingDirtyView =
        Boolean(unsavedRef.current) &&
        (prevRoute.view !== nextRoute.view ||
          (prevRoute.view === 'info' && nextRoute.view === 'info' && prevRoute.mode !== nextRoute.mode));

      if (leavingDirtyView) {
        // Restore URL temporarily until user confirms discard or cancel
        ignoreNextHashRef.current = true;
        const restore =
          lastCommittedHashRef.current || window.location.pathname + window.location.search;
        window.history.replaceState(null, '', restore);
        setPendingNav({ hash: nextHash, replace: false });
        return;
      }

      lastCommittedHashRef.current = nextHash;
      setRoute(nextRoute);
      setDrawerOpen(false);
      if (nextRoute.view === 'home' && nextRoute.anchor && nextRoute.anchor !== 'top') {
        scrollForRoute(nextRoute);
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };

    window.addEventListener('hashchange', handleLocationSync);
    window.addEventListener('popstate', handleLocationSync);
    return () => {
      window.removeEventListener('hashchange', handleLocationSync);
      window.removeEventListener('popstate', handleLocationSync);
    };
  }, []);

  const navigateHash = useCallback(
    (hash: string, options?: { replace?: boolean; force?: boolean }) => {
      const replace = Boolean(options?.replace);
      const force = Boolean(options?.force);
      const nextRoute = parseAppHash(hash);
      const leavingDirtyView =
        !force &&
        Boolean(unsavedRef.current) &&
        (route.view !== nextRoute.view ||
          (route.view === 'info' && nextRoute.view === 'info' && route.mode !== nextRoute.mode));

      if (leavingDirtyView) {
        setDrawerOpen(false);
        setPendingNav({ hash, replace });
        return;
      }

      if (force) {
        unsavedRef.current = null;
        setUnsavedPromptState(null);
      }
      applyHash(hash, replace);
    },
    [applyHash, route]
  );

  const navigateRoute = useCallback(
    (target: AppRoute, options?: { replace?: boolean; force?: boolean }) => {
      navigateHash(buildAppHash(target), options);
    },
    [navigateHash]
  );

  const toggleDrawer = useCallback(() => setDrawerOpen((v) => !v), []);

  const openAuthModal = useCallback((tab: AuthModalInitialTab = 'signin') => {
    setAuthModalTab(tab);
    setDrawerOpen(false);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  const downloadTravelPack = useCallback(() => {
    downloadTravelPackPdf();
    setDrawerOpen(false);
  }, []);

  const value = useMemo<NavigationContextValue>(
    () => ({
      route,
      drawerOpen,
      setDrawerOpen,
      toggleDrawer,
      hamburgerButtonRef,
      navigateHash,
      navigateRoute,
      setUnsavedPrompt,
      openAuthModal,
      closeAuthModal,
      openInquiryModal: onOpenInquiry,
      downloadTravelPack,
    }),
    [
      route,
      drawerOpen,
      toggleDrawer,
      navigateHash,
      navigateRoute,
      setUnsavedPrompt,
      openAuthModal,
      closeAuthModal,
      onOpenInquiry,
      downloadTravelPack,
    ]
  );

  return (
    <NavigationContext.Provider value={value}>
      {children}

      {/* Shared Account / Sign In Modal */}
      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab === 'register' ? 'register' : 'signin'}
        onClose={closeAuthModal}
        onOpenPortal={() => {
          closeAuthModal();
          navigateHash('#portal');
        }}
      />

      {/* Accessible In-App Unsaved Changes Guard (never window.confirm) */}
      {pendingNav && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-dialog-title"
        >
          <div
            className="absolute inset-0 bg-ink/55 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={() => setPendingNav(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl bg-cream border border-line p-6 shadow-2xl space-y-4">
            <h2
              id="unsaved-dialog-title"
              className="font-editorial text-2xl font-medium text-burgundy"
            >
              Unsaved changes
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              {unsavedPrompt ??
                'You have unsaved edits on this page. Leaving now may discard changes you have not saved.'}
            </p>
            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingNav(null)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-line text-sm font-medium text-ink hover:bg-cream-warm cursor-pointer"
              >
                Stay here
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = pendingNav;
                  setPendingNav(null);
                  unsavedRef.current = null;
                  setUnsavedPromptState(null);
                  applyHash(next.hash, next.replace);
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep cursor-pointer"
              >
                Leave without saving
              </button>
            </div>
          </div>
        </div>
      )}
    </NavigationContext.Provider>
  );
}

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error('useNavigation must be used inside NavigationProvider.');
  }
  return ctx;
}
