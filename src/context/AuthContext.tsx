import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, testConnection } from '@/src/lib/firebase';

export type AccountStatus = 'active' | 'deactivated' | 'suspended';

interface AuthContextValue {
  user: User | null;
  accountStatus: AccountStatus;
  authReady: boolean;
  authError: string | null;
  authNotice: string | null;
  signingIn: boolean;
  clearMessages: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  registerWithEmail: (
    displayName: string,
    email: string,
    password: string
  ) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  refreshUser: () => Promise<void>;
  deactivateAccount: (reason?: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapAuthError(error: unknown, fallback: string): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 8 characters recommended).';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in must be enabled in Firebase Console (Authentication → Sign-in method).';
    case 'auth/user-disabled':
      return 'This account has been deactivated or suspended. Contact support for assistance.';
    default:
      return fallback;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>('active');
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const clearMessages = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const syncAccountStatus = useCallback(async (nextUser: User | null) => {
    if (!nextUser) {
      setAccountStatus('active');
      return;
    }
    try {
      const snap = await getDoc(doc(db, 'users', nextUser.uid));
      if (snap.exists()) {
        const status = snap.data().status as AccountStatus | undefined;
        if (status === 'deactivated' || status === 'suspended') {
          setAccountStatus(status);
          return;
        }
      }
      setAccountStatus('active');
    } catch {
      // Rules or offline state — keep default client gate conservative
      setAccountStatus('active');
    }
  }, []);

  const ensureTravellerAccountDoc = useCallback(async (target: User, displayName?: string) => {
    if (!target.emailVerified) return;
    const userRef = doc(db, 'users', target.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) return;
    const safeName = (displayName || target.displayName || 'Traveller').trim().slice(0, 80);
    await setDoc(userRef, {
      uid: target.uid,
      displayName: safeName.length >= 2 ? safeName : 'Traveller',
      preferredLanguage: 'en-US',
      role: 'traveller',
      organisationId: null,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }, []);

  useEffect(() => {
    void setPersistence(auth, browserLocalPersistence).catch(() => {
      // Fallback gracefully if storage persistence is unavailable in private browsing
    });
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      void syncAccountStatus(nextUser);
    });
    return unsubscribe;
  }, [syncAccountStatus]);

  const signInWithGoogle = useCallback(async () => {
    clearMessages();
    setSigningIn(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      await ensureTravellerAccountDoc(cred.user).catch(() => {});
      await syncAccountStatus(cred.user);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      setAuthError(mapAuthError(error, 'Unable to complete Google sign-in right now.'));
    } finally {
      setSigningIn(false);
    }
  }, [clearMessages, ensureTravellerAccountDoc, syncAccountStatus]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      clearMessages();
      setSigningIn(true);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        await ensureTravellerAccountDoc(cred.user).catch(() => {});
        await syncAccountStatus(cred.user);
        return true;
      } catch (error) {
        setAuthError(mapAuthError(error, 'Unable to sign in. Please try again.'));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [clearMessages, ensureTravellerAccountDoc, syncAccountStatus]
  );

  const registerWithEmail = useCallback(
    async (displayName: string, email: string, password: string): Promise<boolean> => {
      clearMessages();
      const cleanName = displayName.trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        setAuthError('Display name must be between 2 and 80 characters.');
        return false;
      }
      if (password.length < 8) {
        setAuthError('Password must be at least 8 characters long.');
        return false;
      }
      setSigningIn(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
        setAuthNotice(
          'Account created. Please check your inbox and verify your email before accessing bookings or private storage.'
        );
        return true;
      } catch (error) {
        setAuthError(mapAuthError(error, 'Unable to create your account right now.'));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [clearMessages]
  );

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    clearMessages();
    if (!auth.currentUser) {
      setAuthError('Please sign in first.');
      return false;
    }
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice('Verification email sent. Check your inbox and spam folder.');
      return true;
    } catch (error) {
      setAuthError(mapAuthError(error, 'Could not send verification email right now.'));
      return false;
    }
  }, [clearMessages]);

  const sendPasswordReset = useCallback(
    async (email: string): Promise<boolean> => {
      clearMessages();
      const trimmed = email.trim();
      if (!trimmed) {
        setAuthError('Please enter your email address.');
        return false;
      }
      setSigningIn(true);
      try {
        await sendPasswordResetEmail(auth, trimmed);
        // Generic message prevents account enumeration
        setAuthNotice(
          'If an account matches that email, a password reset link has been sent.'
        );
        return true;
      } catch (error) {
        const code = (error as { code?: string })?.code ?? '';
        if (code === 'auth/user-not-found') {
          setAuthNotice(
            'If an account matches that email, a password reset link has been sent.'
          );
          return true;
        }
        setAuthError(mapAuthError(error, 'Unable to send password reset email.'));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [clearMessages]
  );

  const refreshUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    await ensureTravellerAccountDoc(auth.currentUser).catch(() => {});
    await syncAccountStatus(auth.currentUser);
  }, [ensureTravellerAccountDoc, syncAccountStatus]);

  const deactivateAccount = useCallback(
    async (reason?: string): Promise<boolean> => {
      clearMessages();
      const current = auth.currentUser;
      if (!current) {
        setAuthError('You must be signed in to deactivate your account.');
        return false;
      }
      if (!current.emailVerified) {
        setAuthError('Please verify your email address before deactivating your account.');
        return false;
      }
      setSigningIn(true);
      try {
        const cleanReason = (reason ?? '').trim().slice(0, 200);
        const idToken = await current.getIdToken(true);
        const response = await fetch('/api/v1/auth/deactivate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(cleanReason ? { reason: cleanReason } : {}),
        });

        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as {
            error?: { code?: string; message?: string };
          } | null;
          if (response.status === 503 || payload?.error?.code === 'SERVICE_UNAVAILABLE') {
            setAuthError(
              'Account deactivation requires the trusted production backend to disable your login and revoke active sessions. It is disabled in this preview environment.'
            );
            return false;
          }
          setAuthError(
            payload?.error?.message ||
              'Unable to deactivate account right now. Please try again later.'
          );
          return false;
        }

        setAccountStatus('deactivated');
        await firebaseSignOut(auth);
        setAuthNotice('Your account has been deactivated, sessions revoked, and signed out.');
        return true;
      } catch {
        setAuthError('Unable to reach the account deactivation service. Please try again later.');
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [clearMessages]
  );

  const signOut = useCallback(async () => {
    clearMessages();
    await firebaseSignOut(auth);
    setAccountStatus('active');
  }, [clearMessages]);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accountStatus,
      authReady,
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
      getIdToken,
    }),
    [
      user,
      accountStatus,
      authReady,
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
      getIdToken,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
