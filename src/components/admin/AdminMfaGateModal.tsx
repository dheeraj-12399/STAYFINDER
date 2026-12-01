import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, setAuthToken } from '../../lib/api';
import { confirmAdminMfaEnrolledApi } from '../../lib/adminApi';
import {
  EmailAuthProvider,
  TotpMultiFactorGenerator,
  auth,
  getMultiFactorResolver,
  googleAuthProvider,
  multiFactor,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  type MultiFactorResolver,
  type TotpSecret,
} from '../../lib/firebase';
import type { UserProfile } from '../../types/stayfinder';

export function isStepUpError(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'STEP_UP_REAUTH_REQUIRED';
}

interface AdminMfaEnrollModalProps {
  open: boolean;
  userEmail: string;
  onClose: () => void;
  onEnrolled: () => Promise<void> | void;
  onRequireStepUp: () => void;
  onNotifyToast: (msg: string) => void;
}

export function AdminMfaEnrollModal({
  open,
  userEmail,
  onClose,
  onEnrolled,
  onRequireStepUp,
  onNotifyToast,
}: AdminMfaEnrollModalProps) {
  const [secret, setSecret] = useState<TotpSecret | null>(null);
  const [qrUri, setQrUri] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setSecret(null);
      setQrUri('');
      setOtpCode('');
      setError(null);
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const handleGenerateSecret = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError('Firebase session not active. Sign in again to enroll 2FA.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const mfaUser = multiFactor(currentUser);
      const session = await mfaUser.getSession();
      const totpSecret = await TotpMultiFactorGenerator.generateSecret(session);
      const uri = totpSecret.generateQrCodeUrl(userEmail || currentUser.email || 'admin@stayfinder.in', 'StayFinder Admin');
      setSecret(totpSecret);
      setQrUri(uri);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/requires-recent-login') {
        setError('Firebase requires a fresh sign-in before enrolling a 2FA authenticator. Verify your identity and retry.');
        onRequireStepUp();
      } else if (code === 'auth/operation-not-allowed' || code === 'auth/unsupported-first-factor') {
        setError(
          'TOTP Multi-Factor Authentication is not enabled in Firebase Authentication / Identity Platform Console for this project yet.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Unable to generate authenticator secret.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secret || !auth.currentUser) return;
    const clean = otpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setError('Enter the 6-digit code displayed in your authenticator app.');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secret, clean);
      await multiFactor(auth.currentUser).enroll(assertion, 'StayFinder Admin Authenticator');
      const freshToken = await auth.currentUser.getIdToken(true);
      setAuthToken(freshToken);
      await confirmAdminMfaEnrolledApi();
      onNotifyToast('Authenticator App (TOTP) 2FA enrolled successfully.');
      await onEnrolled();
      onClose();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/invalid-verification-code') {
        setError('Invalid 6-digit code. Check your authenticator clock and try again.');
      } else if (code === 'auth/requires-recent-login') {
        setError('Recent verification expired. Complete step-up reauthentication and retry.');
        onRequireStepUp();
      } else {
        setError(err instanceof Error ? err.message : 'Failed to enroll TOTP authenticator.');
      }
    } finally {
      setVerifying(false);
    }
  };

  const copySecret = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotifyToast('Copy manually from the box above.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="relative w-full max-w-lg rounded-3xl sf-glass-glow p-6 space-y-4 my-auto">
        <button
          type="button"
          aria-label="Close MFA setup"
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/45 bg-cyan-500/15 text-[#00D9FF]">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Admin Authenticator (TOTP) 2FA Setup
            </h2>
            <p className="text-xs text-[#9BB5DB]">
              Protect administrator operations with Google Authenticator, Authy, or 1Password.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        {!secret ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/80 p-4 text-xs text-[#C7D7F2] space-y-2 leading-relaxed">
              <p>
                StayFinder uses <strong className="text-white">Firebase TOTP Multi-Factor Authentication</strong>.
                No third-party SMS fees required.
              </p>
              <p className="text-[#9BB5DB]">
                Account: <span className="text-cyan-200 font-mono">{userEmail}</span>
              </p>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateSecret()}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              {generating ? 'Generating TOTP Secret...' : 'Generate Authenticator Setup Key'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleVerifyEnroll} className="space-y-4">
            <div className="rounded-2xl border border-cyan-400/30 bg-[#03102B]/85 p-4 space-y-3">
              <div className="text-xs font-semibold text-cyan-200">
                Step 1: Add this key to your authenticator app
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                <code className="text-xs font-mono text-white break-all select-all">
                  {secret.secretKey}
                </code>
                <button
                  type="button"
                  onClick={() => void copySecret(secret.secretKey)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200"
                >
                  {copied ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Key'}</span>
                </button>
              </div>
              <details className="text-[11px] text-[#9BB5DB]">
                <summary className="cursor-pointer hover:text-white">
                  Show otpauth:// provisioning URI
                </summary>
                <div className="mt-2 rounded-lg border border-white/10 bg-black/40 p-2 font-mono text-[10px] break-all text-cyan-100 select-all">
                  {qrUri}
                </div>
              </details>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#D5E6FF]">
                Step 2: Enter 6-digit code from your authenticator app
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full text-center tracking-[0.5em] font-mono text-lg rounded-xl border border-cyan-400/40 bg-[#03102B] px-4 py-3 text-white focus:border-cyan-300 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={verifying || otpCode.length !== 6}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              {verifying ? 'Verifying & Enrolling...' : 'Verify & Activate 2FA'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

interface AdminStepUpReauthModalProps {
  open: boolean;
  authProvider: 'google' | 'email';
  userEmail: string;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
  onUserUpdated: (user: UserProfile) => void;
  onNotifyToast: (msg: string) => void;
}

export function AdminStepUpReauthModal({
  open,
  authProvider,
  userEmail,
  onClose,
  onSuccess,
  onUserUpdated,
  onNotifyToast,
}: AdminStepUpReauthModalProps) {
  const [password, setPassword] = useState('');
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setMfaResolver(null);
      setOtpCode('');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const finalizeFreshSession = async () => {
    if (!auth.currentUser) throw new Error('Firebase user session unavailable.');
    const freshToken = await auth.currentUser.getIdToken(true);
    setAuthToken(freshToken);
    const sessionRes = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
      method: 'POST',
      headers: { Authorization: `Bearer ${freshToken}` },
      body: JSON.stringify({}),
    });
    onUserUpdated(sessionRes.user);
    onNotifyToast('Identity re-verified. Continuing privileged action.');
    await onSuccess();
    onClose();
  };

  const handleGoogleReauth = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setError(null);
    try {
      await reauthenticateWithPopup(auth.currentUser, googleAuthProvider);
      await finalizeFreshSession();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/multi-factor-auth-required') {
        try {
          setMfaResolver(getMultiFactorResolver(auth, err as Parameters<typeof getMultiFactorResolver>[1]));
          return;
        } catch {
          // Fall through
        }
      }
      setError(err instanceof Error ? err.message : 'Google re-verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (!password) {
      setError('Enter your current password to continue.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const cred = EmailAuthProvider.credential(userEmail, password);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await finalizeFreshSession();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/multi-factor-auth-required') {
        try {
          setMfaResolver(getMultiFactorResolver(auth, err as Parameters<typeof getMultiFactorResolver>[1]));
          return;
        } catch {
          // Fall through
        }
      }
      setError(
        code === 'auth/wrong-password' || code === 'auth/invalid-credential'
          ? 'Incorrect password. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Password verification failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMfaResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaResolver) return;
    const clean = otpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setError('Enter the 6-digit authenticator code.');
      return;
    }
    const hint = mfaResolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!hint) {
      setError('TOTP factor hint missing.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, clean);
      await mfaResolver.resolveSignIn(assertion);
      await finalizeFreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div className="relative w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4">
        <button
          type="button"
          aria-label="Close step-up verification"
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-400/50 bg-amber-500/15 text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Step-Up Reauthentication Required
            </h2>
            <p className="text-xs text-[#9BB5DB]">
              Sensitive governance action requires a fresh authentication check.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {mfaResolver ? (
          <form onSubmit={handleMfaResolve} className="space-y-3">
            <p className="text-xs text-[#C7D7F2]">
              Enter the 6-digit code from your authenticator app to finish re-verifying your session.
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full text-center tracking-[0.5em] font-mono text-lg rounded-xl border border-cyan-400/40 bg-[#03102B] px-4 py-2.5 text-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || otpCode.length !== 6}
              className="w-full sf-cta-gradient rounded-2xl py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Verifying...' : 'Verify 2FA & Continue'}
            </button>
          </form>
        ) : authProvider === 'google' ? (
          <div className="space-y-3">
            <p className="text-xs text-[#C7D7F2] leading-relaxed">
              Confirm your Google session for <strong className="text-white">{userEmail}</strong> to
              perform this sensitive action (refund, role change, policy update, or export).
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleReauth()}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{busy ? 'Opening Google Prompt...' : 'Re-verify with Google'}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleEmailReauth} className="space-y-3">
            <p className="text-xs text-[#C7D7F2]">
              Enter your current password for <strong className="text-white">{userEmail}</strong>.
            </p>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Current password"
                className="w-full rounded-xl border border-cyan-400/35 bg-[#03102B] pl-9 pr-3 py-2.5 text-xs text-white focus:border-cyan-300 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !password}
              className="w-full sf-cta-gradient rounded-2xl py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Verifying...' : 'Verify Password & Continue'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
