import { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck, X } from 'lucide-react';
import type { UserProfile, UserRole } from '../types/stayfinder';
import { apiRequest, setAuthToken } from '../lib/api';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  migrateCatalogToFirestoreIfEmpty,
  setInteractiveAuthInFlight,
  syncFirebaseUserToFirestore,
} from '../lib/firestoreDb';

interface AuthModalProps {
  open: boolean;
  defaultRole: UserRole;
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

function getFriendlyFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completion. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup is already open. Please complete or close it.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and retry.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Auth settings. Add this host to Authorized Domains in Firebase Console.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In provider is disabled in Firebase Console. Enable Google sign-in under Authentication -> Sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google authentication. Check your connection and retry.';
    default: {
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          if (parsed && typeof parsed.error === 'string') {
            return `Unable to sync profile: ${parsed.error}`;
          }
        } catch {
          // Plain error message
        }
        return err.message;
      }
      return 'Google authentication failed.';
    }
  }
}

export function AuthModal({ open, defaultRole, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [role, setRole] = useState<UserRole>(defaultRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRole(defaultRole);
      setError(null);
    }
  }, [open, defaultRole]);

  if (!open) return null;

  const handleGoogleLogin = async (targetRole: UserRole) => {
    setError(null);
    setLoading(true);
    setInteractiveAuthInFlight(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (!cred.user.emailVerified) {
        throw new Error('A verified Google email address is required to continue.');
      }
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ user: UserProfile; token?: string }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      if (res.token) setAuthToken(res.token);
      const syncedUser = await syncFirebaseUserToFirestore(res.user, targetRole);
      await migrateCatalogToFirestoreIfEmpty();
      onSuccess(syncedUser);
      onClose();
    } catch (err) {
      setError(getFriendlyFirebaseAuthError(err));
    } finally {
      setInteractiveAuthInFlight(false);
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { email, password }
          : { name, email, phone, password, role };
      const res = await apiRequest<{ user: UserProfile; token?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res.token) setAuthToken(res.token);
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-5">
        <button
          type="button"
          aria-label="Close sign in dialog"
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            <span>StayFinder Secure Access</span>
          </div>
          <h2 className="mt-1 font-display text-2xl font-bold text-white">
            {defaultRole === 'owner'
              ? 'Owner Portal Sign In'
              : mode === 'login'
                ? 'Welcome Back'
                : 'Create Account'}
          </h2>
          <p className="mt-0.5 text-xs text-[#B9C9E5]">
            Visakhapatnam stays, instant holds, and verified owner approvals.
          </p>
        </div>

        {/* Google One-Tap Accounts */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleGoogleLogin(defaultRole)}
            className="w-full flex items-center justify-center gap-2.5 rounded-2xl border border-cyan-400/40 bg-white text-[#04132F] py-3 text-xs font-bold hover:bg-cyan-50 transition-colors"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#087BFF] text-[11px] font-bold text-white">
              G
            </span>
            <span>
              Continue with Google ({defaultRole === 'owner' ? 'Property Owner' : 'Guest'})
            </span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[#9BB5DB]">
          <div className="h-px flex-1 bg-white/15" />
          <span>or with email</span>
          <div className="h-px flex-1 bg-white/15" />
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                {(['customer', 'owner'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`rounded-xl border py-2 text-xs font-semibold ${
                      role === r
                        ? 'border-cyan-300 bg-cyan-500/20 text-white'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    {r === 'customer' ? 'Guest Account' : 'Property Owner'}
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full Name"
                className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone (+91 ...)"
                className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
            </>
          )}

          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
          />

          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 6 characters)"
            className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
          />

          {error && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white"
          >
            {loading ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="text-center text-xs text-[#B9C9E5]">
          {mode === 'login' ? (
            <>
              New to StayFinder?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className="font-semibold text-cyan-300 hover:underline"
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already registered?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className="font-semibold text-cyan-300 hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
