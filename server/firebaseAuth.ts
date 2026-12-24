import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';

export interface VerifiedFirebaseIdentity {
  firebaseUid: string;
  provider: 'google' | 'phone';
  email: string;
  emailVerified: boolean;
  phoneNumber?: string;
  name: string;
  photoUrl?: string;
}

function readConfiguredProjectId(): string | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
    const projectId = raw.projectId?.trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    return projectId;
  } catch {
    return null;
  }
}

function getFirebaseAdminAuth() {
  const projectId = readConfiguredProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is not available on the server.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

/**
 * Verifies a Firebase ID token using public Google JWKS certificates only.
 * Does not call IAM-protected revocation or Auth user management APIs.
 */
export async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseIdentity | null> {
  try {
    const adminAuth = getFirebaseAdminAuth();
    const decoded = await adminAuth.verifyIdToken(idToken);
    const signInProvider = decoded.firebase?.sign_in_provider;

    if (signInProvider === 'google.com') {
      if (!decoded.email || decoded.email_verified !== true) {
        return null;
      }
      return {
        firebaseUid: decoded.uid,
        provider: 'google',
        email: decoded.email.trim().toLowerCase(),
        emailVerified: true,
        phoneNumber: decoded.phone_number || undefined,
        name:
          (typeof decoded.name === 'string' && decoded.name.trim()) ||
          decoded.email.split('@')[0] ||
          'Traveler',
        photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      };
    }

    if (signInProvider === 'phone') {
      if (!decoded.phone_number) {
        return null;
      }
      const fallbackName = `Traveler ${decoded.phone_number.slice(-4)}`;
      return {
        firebaseUid: decoded.uid,
        provider: 'phone',
        email: decoded.email ? decoded.email.trim().toLowerCase() : '',
        emailVerified: Boolean(decoded.email_verified),
        phoneNumber: decoded.phone_number,
        name: (typeof decoded.name === 'string' && decoded.name.trim()) || fallbackName,
        photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      };
    }

    return null;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : 'unknown';
    const message = err instanceof Error ? err.message : 'verification failed';
    console.warn(`[firebaseAuth] ID token verification failed (${code}): ${message}`);
    return null;
  }
}
