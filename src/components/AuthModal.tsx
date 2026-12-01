import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  MailCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { UserProfile, UserRole } from '../types/stayfinder';
import {
  ApiError,
  apiRequest,
  setAuthToken,
  setInteractiveAuthInFlight,
} from '../lib/api';
import {
  TotpMultiFactorGenerator,
  applyActionCode,
  auth,
  confirmPasswordReset,
  getMultiFactorResolver,
  googleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  validatePassword,
  verifyPasswordResetCode,
  type MultiFactorResolver,
  type PasswordValidationStatus,
} from '../lib/firebase';
import {
  evaluateFirebasePasswordPolicy,
  getFirebasePolicyChecks,
  validateEmailInput,
  validateFullNameInput,
  validateLoginPasswordInput,
  validateOptionalPhoneInput,
  validateStrongPasswordInput,
} from '../lib/validation';

export type AuthModalMode =
  | 'login'
  | 'register'
  | 'forgot_password'
  | 'reset_confirm'
  | 'verify_pending'
  | 'mfa_challenge';

interface AuthModalProps {
  open: boolean;
  defaultRole: UserRole;
  actionMode?: 'resetPassword' | 'verifyEmail' | null;
  actionCode?: string | null;
  onClearAction?: () => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

function getFriendlyFirebaseAuthError(err: unknown, flow: 'google' | 'email' = 'google'): string {
  if (err instanceof ApiError) {
    return err.message;
  }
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
      return flow === 'email'
        ? 'Email/Password sign-in is currently disabled in Firebase Console.'
        : 'Google Sign-In provider is currently disabled in Firebase Console.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/user-disabled':
      return 'This account has been disabled or suspended. Please contact StayFinder support.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Password does not meet StayFinder security requirements.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This verification or password reset link has expired or already been used. Please request a new one.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few moments and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication services. Check your connection and retry.';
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
      return 'Authentication failed.';
    }
  }
}

export function AuthModal({
  open,
  defaultRole,
  actionMode,
  actionCode,
  onClearAction,
  onOpenPrivacy,
  onOpenTerms,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const safeDefaultRole: 'customer' | 'owner' = defaultRole === 'owner' ? 'owner' : 'customer';
  const [mode, setMode] = useState<AuthModalMode>('login');
  const [role, setRole] = useState<'customer' | 'owner'>(safeDefaultRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [resetTargetEmail, setResetTargetEmail] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState<UserProfile | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [policyStatus, setPolicyStatus] = useState<PasswordValidationStatus | null>(null);
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaTargetRole, setMfaTargetRole] = useState<'customer' | 'owner'>(safeDefaultRole);
  const [mfaOtpCode, setMfaOtpCode] = useState('');

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldownSec]);

  useEffect(() => {
    if (!open) return;
    setRole(defaultRole === 'owner' ? 'owner' : 'customer');
    setError(null);
    setFieldErrors({});
    if (!actionMode) {
      setStatusBanner(null);
      setMfaResolver(null);
      setMfaOtpCode('');
      setMode((prev) =>
        prev === 'reset_confirm' || prev === 'verify_pending' || prev === 'mfa_challenge'
          ? 'login'
          : prev
      );
    }
  }, [open, defaultRole, actionMode]);

  useEffect(() => {
    if (!open || (mode !== 'register' && mode !== 'reset_confirm')) {
      return;
    }
    let cancelled = false;
    void validatePassword(auth, password)
      .then((status) => {
        if (!cancelled) {
          setPolicyStatus(status);
        }
      })
      .catch(() => {
        // Fallback to local policy checks if network policy fetch fails transiently
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, password]);

  useEffect(() => {
    if (!open || !actionMode || !actionCode) return;

    let cancelled = false;
    const handleIncomingAction = async () => {
      setLoading(true);
      setError(null);
      setStatusBanner(null);
      try {
        if (actionMode === 'resetPassword') {
          const resolvedEmail = await verifyPasswordResetCode(auth, actionCode);
          if (!cancelled) {
            setResetTargetEmail(resolvedEmail);
            setMode('reset_confirm');
          }
        } else if (actionMode === 'verifyEmail') {
          await applyActionCode(auth, actionCode);
          if (auth.currentUser) {
            await reload(auth.currentUser).catch(() => {});
            const freshToken = await auth.currentUser.getIdToken(true);
            setAuthToken(freshToken);
            const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
              method: 'POST',
              headers: { Authorization: `Bearer ${freshToken}` },
              body: JSON.stringify({}),
            });
            if (!cancelled) {
              onSuccess(res.user);
            }
          }
          if (!cancelled) {
            setStatusBanner('Email verified successfully. You can now use all StayFinder features.');
            setMode('login');
            onClearAction?.();
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(getFriendlyFirebaseAuthError(err, 'email'));
          setMode('login');
          onClearAction?.();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void handleIncomingAction();
    return () => {
      cancelled = true;
    };
  }, [open, actionMode, actionCode, onClearAction, onSuccess]);

  if (!open) return null;

  const strengthChecks = getFirebasePolicyChecks(password, policyStatus);
  const minPolicyLength = policyStatus?.passwordPolicy?.customStrengthOptions?.minPasswordLength ?? 6;

  const maybeHandleMfaChallenge = (err: unknown, targetRole: 'customer' | 'owner'): boolean => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code !== 'auth/multi-factor-auth-required') {
      return false;
    }
    try {
      const resolver = getMultiFactorResolver(auth, err as Parameters<typeof getMultiFactorResolver>[1]);
      setMfaResolver(resolver);
      setMfaTargetRole(targetRole);
      setMfaOtpCode('');
      setError(null);
      setStatusBanner('Two-factor authentication is enabled. Enter the 6-digit code from your authenticator app.');
      setMode('mfa_challenge');
      return true;
    } catch {
      return false;
    }
  };

  const handleMfaVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaResolver) {
      setMode('login');
      return;
    }
    const cleanCode = mfaOtpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setError('Enter the 6-digit verification code from your authenticator app.');
      return;
    }
    const totpHint = mfaResolver.hints.find(
      (h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID
    );
    if (!totpHint) {
      setError('This account requires a TOTP authenticator second factor which was not found in the challenge hints.');
      return;
    }
    setLoading(true);
    setError(null);
    setInteractiveAuthInFlight(true);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(totpHint.uid, cleanCode);
      const cred = await mfaResolver.resolveSignIn(assertion);
      const idToken = await cred.user.getIdToken(true);
      setAuthToken(idToken);
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ requestedRole: mfaTargetRole, acceptedLegalTerms: true }),
      });
      setMfaResolver(null);
      setMfaOtpCode('');
      onSuccess(res.user);
      onClose();
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (errCode === 'auth/invalid-verification-code') {
        setError('Invalid 6-digit authenticator code. Check your device clock and try again.');
      } else {
        setError(getFriendlyFirebaseAuthError(err, 'email'));
      }
    } finally {
      setInteractiveAuthInFlight(false);
      setLoading(false);
    }
  };

  const handleGoogleLogin = async (targetRole: 'customer' | 'owner') => {
    setError(null);
    setFieldErrors({});
    setLoading(true);
    setInteractiveAuthInFlight(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (!cred.user.emailVerified) {
        await signOut(auth).catch(() => {});
        throw new Error('A verified Google email address is required to continue.');
      }
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ requestedRole: targetRole, acceptedLegalTerms: true }),
      });

      onSuccess(res.user);
      onClose();
    } catch (err) {
      if (maybeHandleMfaChallenge(err, targetRole)) {
        return;
      }
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
        await signOut(auth).catch(() => {});
        setAuthToken(null);
      }
      setError(getFriendlyFirebaseAuthError(err, 'google'));
    } finally {
      setInteractiveAuthInFlight(false);
      setLoading(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const emailErr = validateEmailInput(email);
    if (emailErr) {
      setFieldErrors({ email: emailErr });
      return;
    }
    if (resendCooldownSec > 0) return;

    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim(), {
        url: window.location.origin,
      });
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      // Never reveal whether an email exists on auth/user-not-found
      if (code !== 'auth/user-not-found') {
        if (code === 'auth/too-many-requests' || code === 'auth/invalid-email') {
          setError(getFriendlyFirebaseAuthError(err, 'email'));
          setLoading(false);
          return;
        }
      }
    }
    setResendCooldownSec(45);
    setStatusBanner(
      'If an account exists for that email address, a password reset link has been sent. Please check your inbox and spam folder.'
    );
    setLoading(false);
  };

  const handleResetConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    let passErr: string | null = null;
    try {
      const livePolicyStatus = await validatePassword(auth, password);
      setPolicyStatus(livePolicyStatus);
      passErr = evaluateFirebasePasswordPolicy(password, livePolicyStatus);
    } catch {
      passErr = validateStrongPasswordInput(password);
    }
    if (passErr) {
      setFieldErrors({ password: passErr });
      return;
    }
    if (password !== confirmPassword) {
      setFieldErrors({ confirmPassword: 'Passwords do not match.' });
      return;
    }
    if (!actionCode) {
      setError('Invalid password reset session. Request a fresh link.');
      return;
    }

    setLoading(true);
    try {
      await confirmPasswordReset(auth, actionCode, password);
      setPassword('');
      setConfirmPassword('');
      onClearAction?.();
      setStatusBanner('Your password has been reset. Sign in with your new password.');
      setMode('login');
    } catch (err) {
      setError(getFriendlyFirebaseAuthError(err, 'email'));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setStatusBanner(null);

    const nextFieldErrors: Record<string, string> = {};
    const emailErr = validateEmailInput(email);
    if (emailErr) nextFieldErrors.email = emailErr;

    if (mode === 'register') {
      const nameErr = validateFullNameInput(name);
      if (nameErr) nextFieldErrors.name = nameErr;
      const phoneErr = validateOptionalPhoneInput(phone);
      if (phoneErr) nextFieldErrors.phone = phoneErr;
      let passErr: string | null = null;
      try {
        const livePolicyStatus = await validatePassword(auth, password);
        setPolicyStatus(livePolicyStatus);
        passErr = evaluateFirebasePasswordPolicy(password, livePolicyStatus);
      } catch {
        passErr = validateStrongPasswordInput(password);
      }
      if (passErr) nextFieldErrors.password = passErr;
      if (!acceptedLegal) {
        nextFieldErrors.legal = 'Please accept the Privacy Policy and Terms & Conditions.';
      }
    } else {
      const loginPassErr = validateLoginPasswordInput(password);
      if (loginPassErr) nextFieldErrors.password = loginPassErr;
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    setLoading(true);
    setInteractiveAuthInFlight(true);
    try {
      const trimmedEmail = email.trim();

      if (mode === 'login') {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        const idToken = await cred.user.getIdToken();
        setAuthToken(idToken);
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({}),
        });
        onSuccess(res.user);
        onClose();
      } else {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const cleanName = name.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        }
        await sendEmailVerification(cred.user, { url: window.location.origin }).catch(() => {});
        const idToken = await cred.user.getIdToken(true);
        setAuthToken(idToken);
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({
            fullName: cleanName,
            phone: phone.trim(),
            requestedRole: role === 'owner' ? 'owner' : 'customer',
            acceptedLegalTerms: true,
          }),
        });
        setPendingUser(res.user);
        setResendCooldownSec(60);
        setMode('verify_pending');
        onSuccess(res.user);
      }
    } catch (err) {
      if (maybeHandleMfaChallenge(err, safeDefaultRole)) {
        return;
      }
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
        await signOut(auth).catch(() => {});
        setAuthToken(null);
      }
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setError(getFriendlyFirebaseAuthError(err, 'email'));
    } finally {
      setInteractiveAuthInFlight(false);
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldownSec > 0 || !auth.currentUser) return;
    setError(null);
    setLoading(true);
    try {
      await sendEmailVerification(auth.currentUser, { url: window.location.origin });
      setResendCooldownSec(60);
      setStatusBanner('Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      setError(getFriendlyFirebaseAuthError(err, 'email'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="relative w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4 my-auto">
        <button
          type="button"
          aria-label="Close sign in dialog"
          onClick={() => {
            onClearAction?.();
            onClose();
          }}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            <span>StayFinder Secure Access</span>
          </div>
          <h2 id="auth-modal-title" className="mt-1 font-display text-2xl font-bold text-white">
            {mode === 'mfa_challenge'
              ? 'Two-Factor Verification'
              : mode === 'forgot_password'
                ? 'Reset Your Password'
                : mode === 'reset_confirm'
                  ? 'Choose a New Password'
                  : mode === 'verify_pending'
                    ? 'Verify Your Email'
                    : defaultRole === 'owner'
                      ? 'Owner Portal Sign In'
                      : mode === 'login'
                        ? 'Welcome Back'
                        : 'Create Account'}
          </h2>
          <p className="mt-0.5 text-xs text-[#B9C9E5]">
            Visakhapatnam stays, instant holds, and verified owner approvals.
          </p>
        </div>

        {statusBanner && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-100 flex items-start gap-2"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
            <span>{statusBanner}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {mode === 'mfa_challenge' && (
          <form onSubmit={handleMfaVerifySubmit} className="space-y-4">
            <div className="rounded-2xl border border-cyan-400/35 bg-[#03102B]/80 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200">
                <KeyRound className="h-4 w-4" />
                <span>Authenticator App Code Required</span>
              </div>
              <p className="text-xs text-[#B9C9E5] leading-relaxed">
                Open Google Authenticator, Authy, or 1Password and enter the current 6-digit code
                for your StayFinder account.
              </p>
            </div>
            <div>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={mfaOtpCode}
                onChange={(e) => setMfaOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full text-center tracking-[0.5em] font-mono text-lg rounded-xl border border-cyan-400/40 bg-[#03102B] px-4 py-3 text-white focus:border-cyan-300 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || mfaOtpCode.length !== 6}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {loading ? 'Verifying 2FA Code...' : 'Verify & Complete Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMfaResolver(null);
                setMfaOtpCode('');
                setStatusBanner(null);
                setError(null);
                setMode('login');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline pt-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Cancel &amp; Use Another Account</span>
            </button>
          </form>
        )}

        {mode === 'verify_pending' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-cyan-400/35 bg-[#03102B]/80 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200">
                <MailCheck className="h-4 w-4" />
                <span>Verification link sent to {pendingUser?.email || email}</span>
              </div>
              <p className="text-xs text-[#B9C9E5] leading-relaxed">
                Click the verification link in your email to unlock property submissions and review
                posting. You can continue browsing right away.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={loading || resendCooldownSec > 0}
                onClick={() => void handleResendVerification()}
                className="w-full rounded-2xl border border-cyan-400/40 bg-cyan-500/15 py-2.5 text-xs font-semibold text-cyan-200 disabled:opacity-50"
              >
                {resendCooldownSec > 0
                  ? `Resend Verification Email (${resendCooldownSec}s)`
                  : 'Resend Verification Email'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white"
              >
                Continue to StayFinder
              </button>
            </div>
          </div>
        )}

        {mode === 'forgot_password' && (
          <form onSubmit={handleForgotPasswordSubmit} className="space-y-3" noValidate>
            <p className="text-xs text-[#B9C9E5] leading-relaxed">
              Enter your registered email address and we&apos;ll send a secure Firebase password
              reset link.
            </p>
            <div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, email: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'forgot-email-err' : undefined}
                placeholder="Registered email address"
                className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
              {fieldErrors.email && (
                <p id="forgot-email-err" className="mt-1 text-[11px] text-rose-300">
                  {fieldErrors.email}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={loading || resendCooldownSec > 0}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {loading
                ? 'Sending Reset Link...'
                : resendCooldownSec > 0
                  ? `Resend Link in ${resendCooldownSec}s`
                  : 'Send Password Reset Link'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline pt-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        {mode === 'reset_confirm' && (
          <form onSubmit={handleResetConfirmSubmit} className="space-y-3" noValidate>
            {resetTargetEmail && (
              <div className="rounded-xl border border-cyan-400/25 bg-[#03102B]/70 px-3 py-2 text-xs text-cyan-200 flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Resetting password for {resetTargetEmail}</span>
              </div>
            )}
            <div>
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, password: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'reset-pass-err' : undefined}
                placeholder="New strong password"
                className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
              {fieldErrors.password && (
                <p id="reset-pass-err" className="mt-1 text-[11px] text-rose-300">
                  {fieldErrors.password}
                </p>
              )}
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {strengthChecks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`text-[10px] flex items-center gap-1 ${
                      chk.met ? 'text-emerald-300' : 'text-[#9BB5DB]'
                    }`}
                  >
                    <span>{chk.met ? '✓' : '•'}</span>
                    <span>{chk.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, confirmPassword: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? 'reset-confirm-err' : undefined}
                placeholder="Confirm new password"
                className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
              {fieldErrors.confirmPassword && (
                <p id="reset-confirm-err" className="mt-1 text-[11px] text-rose-300">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {loading ? 'Updating Password...' : 'Save New Password'}
            </button>
          </form>
        )}

        {(mode === 'login' || mode === 'register') && (
          <>
            <div className="space-y-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleGoogleLogin(safeDefaultRole)}
                className="w-full flex items-center justify-center gap-2.5 rounded-2xl border border-cyan-400/40 bg-white text-[#04132F] py-3 text-xs font-bold hover:bg-cyan-50 transition-colors disabled:opacity-60"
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

            <form onSubmit={handleEmailSubmit} className="space-y-3" noValidate>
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
                  <div>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, name: '' }));
                      }}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? 'reg-name-err' : undefined}
                      placeholder="Full Name"
                      className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                    />
                    {fieldErrors.name && (
                      <p id="reg-name-err" className="mt-1 text-[11px] text-rose-300">
                        {fieldErrors.name}
                      </p>
                    )}
                  </div>
                  <div>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, phone: '' }));
                      }}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? 'reg-phone-err' : undefined}
                      placeholder="Phone (+91 ... optional)"
                      className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                    />
                    {fieldErrors.phone && (
                      <p id="reg-phone-err" className="mt-1 text-[11px] text-rose-300">
                        {fieldErrors.phone}
                      </p>
                    )}
                  </div>
                </>
              )}

              <div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, email: '' }));
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
                  placeholder="Email address"
                  className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                />
                {fieldErrors.email && (
                  <p id="auth-email-err" className="mt-1 text-[11px] text-rose-300">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, password: '' }));
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'auth-password-err' : undefined}
                  placeholder={
                    mode === 'register'
                      ? `Password (min ${minPolicyLength} characters)`
                      : 'Password'
                  }
                  className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                />
                {fieldErrors.password && (
                  <p id="auth-password-err" className="mt-1 text-[11px] text-rose-300">
                    {fieldErrors.password}
                  </p>
                )}

                {mode === 'login' && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot_password');
                        setError(null);
                        setFieldErrors({});
                        setStatusBanner(null);
                      }}
                      className="text-[11px] font-medium text-cyan-300 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {mode === 'register' && (
                  <div className="mt-2 grid grid-cols-2 gap-1">
                    {strengthChecks.map((chk) => (
                      <div
                        key={chk.label}
                        className={`text-[10px] flex items-center gap-1 ${
                          chk.met ? 'text-emerald-300' : 'text-[#9BB5DB]'
                        }`}
                      >
                        <span>{chk.met ? '✓' : '•'}</span>
                        <span>{chk.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div>
                  <label className="flex items-start gap-2.5 text-[11px] text-[#C4D6F2] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedLegal}
                      onChange={(e) => {
                        setAcceptedLegal(e.target.checked);
                        setFieldErrors((prev) => ({ ...prev, legal: '' }));
                      }}
                      className="mt-0.5 rounded border-cyan-400/40 bg-[#03102B] text-cyan-400"
                    />
                    <span>
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenTerms?.();
                        }}
                        className="text-cyan-300 underline hover:text-white"
                      >
                        Terms &amp; Conditions
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPrivacy?.();
                        }}
                        className="text-cyan-300 underline hover:text-white"
                      >
                        Privacy Policy
                      </button>
                      .
                    </span>
                  </label>
                  {fieldErrors.legal && (
                    <p className="mt-1 text-[11px] text-rose-300">{fieldErrors.legal}</p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full sf-cta-gradient rounded-2xl py-3 text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading
                  ? 'Authenticating...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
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
                      setFieldErrors({});
                      setStatusBanner(null);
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
                      setFieldErrors({});
                      setStatusBanner(null);
                    }}
                    className="font-semibold text-cyan-300 hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
