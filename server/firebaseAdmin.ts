import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json';

if (
  !getApps().length &&
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== 'remixed-project-id'
) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

// On user-owned Firebase projects without Firebase Auth Viewer IAM, checkRevoked=true may return
// PERMISSION_DENIED. Cache whether project IAM permits checkRevoked and always rely on DB tokens_revoked_before too.
let checkRevokedSupported: boolean | null = null;

export function isFirebaseRevocationCheckSupported(): boolean | null {
  return checkRevokedSupported;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: { checkRevoked?: boolean }
): Promise<DecodedIdToken> {
  const wantCheckRevoked = options?.checkRevoked !== false && checkRevokedSupported !== false;
  if (wantCheckRevoked) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken, true);
      checkRevokedSupported = true;
      return decoded;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      if (
        code === 'auth/insufficient-permission' ||
        code.includes('PERMISSION_DENIED') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('Could not load the default credentials')
      ) {
        checkRevokedSupported = false;
        return adminAuth.verifyIdToken(idToken, false);
      }
      throw err;
    }
  }
  return adminAuth.verifyIdToken(idToken, false);
}
