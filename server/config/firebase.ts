import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getAppCheck } from 'firebase-admin/app-check';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { AppEnv } from './env';

export interface VerifiedTokenResult {
  uid: string;
  email: string;
  emailVerified: boolean;
  mfaVerified: boolean;
}

export interface TokenVerifier {
  verifyIdToken(token: string): Promise<VerifiedTokenResult>;
  verifyAppCheckToken?(token: string): Promise<void>;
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
      const decoded: DecodedIdToken = await getAuth(adminApp).verifyIdToken(token);
      const signInSecondFactor = (decoded.firebase as { sign_in_second_factor?: string } | undefined)
        ?.sign_in_second_factor;
      return {
        uid: decoded.uid,
        email: decoded.email ?? '',
        emailVerified: Boolean(decoded.email_verified),
        mfaVerified: Boolean(signInSecondFactor),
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
