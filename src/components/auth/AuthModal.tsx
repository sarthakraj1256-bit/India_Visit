import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, LogOut, Mail, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';

type AuthTab = 'signin' | 'register' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialTab?: AuthTab;
  onClose: () => void;
  onOpenPortal?: () => void;
}

export function AuthModal({
  open,
  initialTab = 'signin',
  onClose,
  onOpenPortal,
}: AuthModalProps) {
  const {
    user,
    accountStatus,
    authError,
    authNotice,
    signingIn,
    clearMessages,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    sendPasswordReset,
    refreshUser,
    deactivateAccount,
    signOut,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      clearMessages();
    }
  }, [open, initialTab, clearMessages]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const switchTab = (next: AuthTab) => {
    clearMessages();
    setTab(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (tab === 'signin') {
      const ok = await signInWithEmail(email, password);
      if (ok) {
        setPassword('');
        onClose();
      }
    } else if (tab === 'register') {
      const ok = await registerWithEmail(displayName, email, password);
      if (ok) {
        setPassword('');
      }
    } else {
      await sendPasswordReset(email);
    }
  };

  const handleDeactivate = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmDeactivate) return;
    const ok = await deactivateAccount(deactivateReason);
    if (ok) {
      setDeactivateOpen(false);
      setDeactivateReason('');
      setConfirmDeactivate(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/60 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={user ? 'Account settings' : 'Sign in to India Visit'}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="relative z-10 w-full max-w-md bg-cream text-ink rounded-xl border border-line shadow-2xl p-6 sm:p-7"
          >
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div>
                <h2 className="font-editorial text-2xl font-semibold text-burgundy">
                  {user ? 'Your Account' : 'India Visit Account'}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  {user ? user.email : 'Sign in to manage trips, preferences, and requests.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close account modal"
                className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-cream-warm cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {authError && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {authError}
              </div>
            )}
            {authNotice && (
              <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {authNotice}
              </div>
            )}

            {user ? (
              <div className="mt-5 space-y-4">
                <div className="p-4 rounded-lg bg-cream-warm border border-line space-y-2">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-ink">
                      {user.displayName ?? 'Traveller'}
                    </span>
                    <span className="text-xs font-medium text-ink-muted capitalize">
                      Status: {accountStatus}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    {user.emailVerified ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-emerald-800">Email verified</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-4 h-4 text-amber-700 shrink-0" />
                        <span className="text-amber-800">
                          Email verification required for bookings and uploads.
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {!user.emailVerified && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void resendVerificationEmail()}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer"
                    >
                      Resend verification
                    </button>
                    <button
                      type="button"
                      onClick={() => void refreshUser()}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg border border-line text-ink text-xs font-medium hover:bg-cream-warm cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Refresh
                    </button>
                  </div>
                )}

                {onOpenPortal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPortal();
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-burgundy/30 text-burgundy text-sm font-medium hover:bg-cream-warm cursor-pointer"
                  >
                    Open Traveller Portal
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    onClose();
                  }}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Sign Out
                </button>

                <div className="pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setDeactivateOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    Deactivate account
                  </button>

                  {deactivateOpen && (
                    <form onSubmit={handleDeactivate} className="mt-3 space-y-3 p-3 rounded-lg border border-red-200 bg-red-50/60">
                      <p className="text-xs text-red-900">
                        Deactivating signs you out and locks account actions until restored by support.
                      </p>
                      <input
                        type="text"
                        value={deactivateReason}
                        onChange={(e) => setDeactivateReason(e.target.value)}
                        maxLength={200}
                        placeholder="Optional reason"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-line bg-cream text-ink"
                      />
                      <label className="flex items-start gap-2 text-xs text-ink">
                        <input
                          type="checkbox"
                          checked={confirmDeactivate}
                          onChange={(e) => setConfirmDeactivate(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>I understand my account will be deactivated immediately.</span>
                      </label>
                      <button
                        type="submit"
                        disabled={!confirmDeactivate || signingIn}
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                      >
                        Confirm Deactivation
                      </button>
                    </form>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-cream-warm border border-line">
                  {(['signin', 'register', 'reset'] as AuthTab[]).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => switchTab(item)}
                      className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        tab === item
                          ? 'bg-cream text-burgundy shadow-sm border border-line'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {item === 'signin' ? 'Sign In' : item === 'register' ? 'Register' : 'Reset'}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleSubmit} className="space-y-3">
                  {tab === 'register' && (
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Aarav Mehta"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink focus:outline-none focus:border-burgundy"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink focus:outline-none focus:border-burgundy"
                    />
                  </div>

                  {tab !== 'reset' && (
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={tab === 'register' ? 8 : 6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink focus:outline-none focus:border-burgundy"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep disabled:opacity-60 cursor-pointer"
                  >
                    {signingIn
                      ? 'Please wait…'
                      : tab === 'signin'
                        ? 'Sign In'
                        : tab === 'register'
                          ? 'Create Account'
                          : 'Send Reset Link'}
                  </button>
                </form>

                {tab !== 'reset' && (
                  <>
                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-line" />
                      </div>
                      <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                        <span className="bg-cream px-2 text-ink-muted">or</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={async () => {
                        await signInWithGoogle();
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-line bg-white text-ink text-sm font-medium hover:bg-cream-warm disabled:opacity-60 cursor-pointer"
                    >
                      Continue with Google
                    </button>
                  </>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
