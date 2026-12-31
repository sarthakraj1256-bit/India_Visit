import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getAppCheck } from 'firebase-admin/app-check';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ServiceUnavailableError } from './errors';
import type { AppEnv } from './env';

export interface VerifiedTokenResult {
  uid: string;
  email: string;
  emailVerified: boolean;
  mfaVerified: boolean;
  accountStatus?: 'active' | 'deactivated' | 'suspended';
  disabled?: boolean;
}

export interface TokenVerifier {
  verifyIdToken(token: string): Promise<VerifiedTokenResult>;
  verifyAppCheckToken?(token: string): Promise<void>;
}

export interface DeactivationResult {
  authDisabled: boolean;
  tokensRevoked: boolean;
  customClaimsUpdated: boolean;
}

export interface AccountLifecycleAdapter {
  readonly kind: 'firebase_admin' | 'unconfigured';
  disableAndRevokeUser(uid: string): Promise<DeactivationResult>;
}

/**
 * Fail-closed adapter used when trusted Admin Auth access is not enabled
 * (e.g., AI Studio preview runtime). Never simulates Auth disablement.
 */
export class UnconfiguredAccountLifecycle implements AccountLifecycleAdapter {
  public readonly kind = 'unconfigured' as const;

  async disableAndRevokeUser(_uid: string): Promise<DeactivationResult> {
    throw new ServiceUnavailableError(
      'Trusted account deactivation (Firebase Auth disablement and refresh-token revocation) requires a dedicated backend environment with ENABLE_ADMIN_FIRESTORE=true.'
    );
  }
}

function getOrInitAdminApp(projectId?: string): App | null {
  if (getApps().length > 0) {
    return getApp();
  }
  if (!projectId) {
    return null;
  }
  // Uses Application Default Credentials on trusted Cloud Run / GCP environments.
  // Never embeds or loads static service account JSON key files.
  return initializeApp({ projectId });
}

export function createFirebaseTokenVerifier(env: AppEnv): TokenVerifier {
  const adminApp = getOrInitAdminApp(env.FIREBASE_PROJECT_ID);

  return {
    async verifyIdToken(token: string): Promise<VerifiedTokenResult> {
      if (!adminApp) {
        throw new Error('Firebase project ID is not configured on this server.');
      }
      // checkRevoked = true rejects ID tokens issued prior to revokeRefreshTokens() or user disablement.
      const decoded: DecodedIdToken = await getAuth(adminApp).verifyIdToken(token, true);
      const signInSecondFactor = (decoded.firebase as { sign_in_second_factor?: string } | undefined)
        ?.sign_in_second_factor;
      const rawStatus = decoded.accountStatus;
      const accountStatus =
        rawStatus === 'deactivated' || rawStatus === 'suspended' || rawStatus === 'active'
          ? rawStatus
          : undefined;
      return {
        uid: decoded.uid,
        email: decoded.email ?? '',
        emailVerified: Boolean(decoded.email_verified),
        mfaVerified: Boolean(signInSecondFactor),
        accountStatus,
        disabled: decoded.disabled === true,
      };
    },
    async verifyAppCheckToken(token: string): Promise<void> {
      if (!adminApp) {
        throw new Error('Firebase App Check verification is not configured.');
      }
      await getAppCheck(adminApp).verifyToken(token);
    },
  };
}

export function createFirebaseAccountLifecycle(env: AppEnv): AccountLifecycleAdapter {
  if (!env.ENABLE_ADMIN_FIRESTORE) {
    return new UnconfiguredAccountLifecycle();
  }
  const adminApp = getOrInitAdminApp(env.FIREBASE_PROJECT_ID);
  if (!adminApp) {
    return new UnconfiguredAccountLifecycle();
  }

  return {
    kind: 'firebase_admin',
    async disableAndRevokeUser(uid: string): Promise<DeactivationResult> {
      const adminAuth = getAuth(adminApp);
      const existingUser = await adminAuth.getUser(uid);
      const existingClaims = (existingUser.customClaims ?? {}) as Record<string, unknown>;

      // Set custom claims first so Storage Rules block active tokens on refresh,
      // then disable the Auth account and revoke all refresh tokens.
      await adminAuth.setCustomUserClaims(uid, {
        ...existingClaims,
        accountStatus: 'deactivated',
        disabled: true,
      });
      await adminAuth.updateUser(uid, { disabled: true });
      await adminAuth.revokeRefreshTokens(uid);

      return {
        authDisabled: true,
        tokensRevoked: true,
        customClaimsUpdated: true,
      };
    },
  };
}

export function createAdminFirestore(env: AppEnv): Firestore | null {
  const adminApp = getOrInitAdminApp(env.FIREBASE_PROJECT_ID);
  if (!adminApp) {
    return null;
  }
  if (env.FIREBASE_DATABASE_ID && env.FIREBASE_DATABASE_ID !== '(default)') {
    return getFirestore(adminApp, env.FIREBASE_DATABASE_ID);
  }
  return getFirestore(adminApp);
}
