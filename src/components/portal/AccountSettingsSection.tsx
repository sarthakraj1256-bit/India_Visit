import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, LogOut, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import type { DataSourceMode } from '@/src/components/portal/types';

interface AccountSettingsSectionProps {
  mode: DataSourceMode;
  consentAcceptedAt?: string;
  onSignedOut: () => void;
}

export function AccountSettingsSection({
  mode,
  consentAcceptedAt,
  onSignedOut,
}: AccountSettingsSectionProps) {
  const {
    user,
    accountStatus,
    authError,
    authNotice,
    signingIn,
    resendVerificationEmail,
    sendPasswordReset,
    refreshUser,
    deactivateAccount,
    signOut,
  } = useAuth();

  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  if (!user) return null;

  const handleDeactivate = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmed) return;
    const ok = await deactivateAccount(reason);
    if (ok) {
      setDeactivateOpen(false);
      setReason('');
      setConfirmed(false);
      onSignedOut();
    }
  };

  return (
    <div className="space-y-8">
      <div className="pb-5 border-b border-line">
        <p className="text-xs font-medium text-terracotta tracking-wide">Security & Privacy</p>
        <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
          Account Settings
        </h1>
        <p className="mt-2 text-sm text-ink-muted max-w-[60ch]">
          Manage your email verification, password reset, privacy consent record, and
          account lifecycle controls.
        </p>
      </div>

      {authError && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {authError}
        </div>
      )}
      {authNotice && (
        <div role="status" className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {authNotice}
        </div>
      )}

      <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-5">
        <h2 className="font-editorial text-2xl font-medium text-burgundy">Identity & Verification</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
          <div>
            <dt className="text-xs text-ink-muted">Signed-in Email</dt>
            <dd className="mt-1 font-medium text-ink break-all">{user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Account Status</dt>
            <dd className="mt-1 font-medium text-ink capitalize">{accountStatus}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Email Verification</dt>
            <dd className="mt-1 flex items-center gap-2 font-medium">
              {user.emailVerified ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span className="text-emerald-800">Verified</span>
                </>
              ) : (
                <>
                  <Mail className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <span className="text-amber-800">Pending verification</span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Privacy Consent Recorded</dt>
            <dd className="mt-1 font-medium text-ink tabular-nums">
              {consentAcceptedAt ? consentAcceptedAt.slice(0, 10) : 'Not recorded yet'}
            </dd>
          </div>
        </dl>

        <div className="pt-4 border-t border-line flex flex-wrap gap-3">
          {!user.emailVerified && (
            <>
              <button
                type="button"
                onClick={() => void resendVerificationEmail()}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                onClick={() => void refreshUser()}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-line text-ink text-xs font-medium hover:bg-cream-warm cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Refresh Status
              </button>
            </>
          )}
          {user.email && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void sendPasswordReset(user.email!)}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-line text-ink text-xs font-medium hover:bg-cream-warm cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              Send Password Reset Email
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await signOut();
              onSignedOut();
            }}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </section>

      <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
        <div className="flex items-center gap-2 text-red-800">
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          <h2 className="font-editorial text-2xl font-medium">Account Deactivation</h2>
        </div>
        <p className="text-sm text-ink-muted leading-relaxed max-w-[65ch]">
          Deactivation disables your Firebase Auth login, marks your account deactivated
          via custom claims, revokes refresh tokens, and records an immutable audit event.
          {mode !== 'api' &&
            ' Because this preview runs without the trusted server-side Admin backend, deactivation will safely fail closed until deployed.'}
        </p>

        <button
          type="button"
          onClick={() => setDeactivateOpen((v) => !v)}
          className="min-h-[44px] px-4 py-2 rounded-lg border border-red-300 text-red-800 text-xs font-medium hover:bg-red-50 transition-colors cursor-pointer"
        >
          {deactivateOpen ? 'Cancel' : 'Deactivate Account'}
        </button>

        {deactivateOpen && (
          <form
            onSubmit={handleDeactivate}
            className="p-4 rounded-xl border border-red-200 bg-red-50/70 space-y-3 max-w-lg"
          >
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              placeholder="Optional reason"
              className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
            />
            <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 accent-red-700"
              />
              <span>
                I understand my login will be disabled and active sessions revoked by the
                trusted backend.
              </span>
            </label>
            <button
              type="submit"
              disabled={!confirmed || signingIn}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 disabled:opacity-50 cursor-pointer"
            >
              Confirm Deactivation
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
