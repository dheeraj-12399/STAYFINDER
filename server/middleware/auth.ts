import type express from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { verifyFirebaseIdToken } from '../firebaseAdmin.ts';
import { ensurePhase5Schema } from '../services/adminSchema.ts';
import { getAdminSecurityPolicy, recordSecurityEvent } from '../services/securityCenter.ts';
import {
  findUserByFirebaseUid,
  getAdminMembershipByUserId,
  inferAuthProvider,
  type AdminMembership,
  type SupabaseUserRow,
} from '../services/supabaseUsers.ts';

export interface AuthenticatedRequestContext {
  user: SupabaseUserRow;
  firebaseClaims: DecodedIdToken;
  authProvider: 'google' | 'email';
  adminMembership: AdminMembership | null;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      authUser?: SupabaseUserRow;
      firebaseClaims?: DecodedIdToken;
      authProvider?: 'google' | 'email';
      adminMembership?: AdminMembership | null;
    }
  }
}

export function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function extractClientIp(req: express.Request): string {
  const raw = req.ip || req.socket.remoteAddress || '';
  return raw.replace(/^::ffff:/, '').trim().slice(0, 64);
}

export type AuthLookupResult =
  | { ok: true; context: AuthenticatedRequestContext }
  | {
      ok: false;
      status: number;
      code:
        | 'UNAUTHENTICATED'
        | 'INVALID_TOKEN'
        | 'TOKEN_REVOKED'
        | 'USER_NOT_FOUND'
        | 'ACCOUNT_SUSPENDED'
        | 'ACCOUNT_DELETED';
      error: string;
    };

export async function authenticateRequest(req: express.Request): Promise<AuthLookupResult> {
  const token = extractBearerToken(req);
  const ipAddress = extractClientIp(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHENTICATED',
      error: 'Authentication token is required.',
    };
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await verifyFirebaseIdToken(token);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const isRevoked = code === 'auth/id-token-revoked';
    void recordSecurityEvent({
      severity: isRevoked ? 'medium' : 'low',
      category: 'auth_failure',
      eventType: isRevoked ? 'REVOKED_TOKEN_ATTEMPT' : 'INVALID_TOKEN_ATTEMPT',
      title: isRevoked ? 'Revoked Firebase token rejected' : 'Invalid or expired bearer token rejected',
      description: `Rejected ${req.method} ${req.path} from IP ${ipAddress || 'unknown'} (${code || 'verify_failed'}).`,
      ipAddress,
      requestId: req.requestId,
      metadata: { route: req.path, method: req.method, firebaseCode: code },
    });
    return {
      ok: false,
      status: 401,
      code: isRevoked ? 'TOKEN_REVOKED' : 'INVALID_TOKEN',
      error: isRevoked
        ? 'Your session was revoked. Please sign in again.'
        : 'Invalid or expired authentication token. Please sign in again.',
    };
  }

  const user = await findUserByFirebaseUid(decoded.uid);
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: 'USER_NOT_FOUND',
      error: 'Account profile is not initialized. Please sign in again.',
    };
  }

  // Enforce server-side session revocation timestamp even on Firebase Starter Tier projects
  if (user.tokens_revoked_before) {
    const revokedBeforeMs = new Date(user.tokens_revoked_before).getTime();
    const tokenIssuedMs = typeof decoded.iat === 'number' ? decoded.iat * 1000 : 0;
    if (Number.isFinite(revokedBeforeMs) && tokenIssuedMs > 0 && tokenIssuedMs < revokedBeforeMs) {
      void recordSecurityEvent({
        severity: 'medium',
        category: 'auth_failure',
        eventType: 'SESSION_REVOKED_REUSE_BLOCKED',
        title: `Blocked stale token for ${user.email}`,
        description: `Token issued before revocation timestamp was rejected on ${req.method} ${req.path}.`,
        userId: user.id,
        ipAddress,
        requestId: req.requestId,
        metadata: { route: req.path },
      });
      return {
        ok: false,
        status: 401,
        code: 'TOKEN_REVOKED',
        error: 'This session has been revoked. Please sign in again.',
      };
    }
  }

  if (user.account_status === 'suspended') {
    void recordSecurityEvent({
      severity: 'medium',
      category: 'account_abuse',
      eventType: 'SUSPENDED_ACCOUNT_PROBE',
      title: `Suspended user attempted API access (${user.email})`,
      description: `Blocked ${req.method} ${req.path} for suspended account.`,
      userId: user.id,
      ipAddress,
      requestId: req.requestId,
      metadata: { route: req.path, method: req.method },
    });
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Your account has been suspended. Please contact StayFinder support.',
    };
  }

  if (user.account_status === 'deleted') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_DELETED',
      error: 'This account is no longer active.',
    };
  }

  await ensurePhase5Schema().catch(() => {});
  const adminMembership = await getAdminMembershipByUserId(user.id);
  const authProvider = inferAuthProvider(decoded);

  req.authUser = user;
  req.firebaseClaims = decoded;
  req.authProvider = authProvider;
  req.adminMembership = adminMembership;

  return {
    ok: true,
    context: {
      user,
      firebaseClaims: decoded,
      authProvider,
      adminMembership,
    },
  };
}

export async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        requestId: req.requestId,
      });
    }
    return next();
  } catch (err) {
    console.error('Authentication check failed:', err instanceof Error ? err.message : 'UNKNOWN');
    return res.status(500).json({ error: 'Unable to verify session.', requestId: req.requestId });
  }
}

export async function requireOwner(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        requestId: req.requestId,
      });
    }
    if (result.context.user.role !== 'owner') {
      void recordSecurityEvent({
        severity: 'medium',
        category: 'idor_access',
        eventType: 'OWNER_ROUTE_FORBIDDEN',
        title: `Non-owner attempted owner route (${result.context.user.email})`,
        description: `User role '${result.context.user.role}' blocked from ${req.method} ${req.path}.`,
        userId: result.context.user.id,
        ipAddress: extractClientIp(req),
        requestId: req.requestId,
      });
      return res.status(403).json({
        error: 'Property owner authorization required.',
        code: 'OWNER_FORBIDDEN',
        requestId: req.requestId,
      });
    }
    return next();
  } catch (err) {
    console.error('Owner authorization check failed:', err instanceof Error ? err.message : 'UNKNOWN');
    return res
      .status(500)
      .json({ error: 'Unable to verify owner authorization.', requestId: req.requestId });
  }
}

export async function requireAdminAllowMfaSetup(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        requestId: req.requestId,
      });
    }
    const { user, adminMembership } = result.context;
    if (user.account_status !== 'active' || !adminMembership || !adminMembership.isActive) {
      void recordSecurityEvent({
        severity: 'high',
        category: 'idor_access',
        eventType: 'ADMIN_ROUTE_FORBIDDEN',
        title: `Unauthorized admin route access attempt (${user.email})`,
        description: `Non-admin user attempted ${req.method} ${req.path}.`,
        userId: user.id,
        ipAddress: extractClientIp(req),
        requestId: req.requestId,
      });
      return res.status(403).json({
        error: 'Active administrator allowlist authorization required.',
        code: 'ADMIN_FORBIDDEN',
        requestId: req.requestId,
      });
    }
    return next();
  } catch (err) {
    console.error('Admin authorization check failed:', err instanceof Error ? err.message : 'UNKNOWN');
    return res
      .status(500)
      .json({ error: 'Unable to verify administrator authorization.', requestId: req.requestId });
  }
}

export async function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        requestId: req.requestId,
      });
    }
    const { user, adminMembership, firebaseClaims } = result.context;
    if (user.account_status !== 'active' || !adminMembership || !adminMembership.isActive) {
      void recordSecurityEvent({
        severity: 'high',
        category: 'idor_access',
        eventType: 'ADMIN_ROUTE_FORBIDDEN',
        title: `Unauthorized admin route access attempt (${user.email})`,
        description: `Non-admin user attempted ${req.method} ${req.path}.`,
        userId: user.id,
        ipAddress: extractClientIp(req),
        requestId: req.requestId,
      });
      return res.status(403).json({
        error: 'Active administrator allowlist authorization required.',
        code: 'ADMIN_FORBIDDEN',
        requestId: req.requestId,
      });
    }

    const policy = await getAdminSecurityPolicy();
    const hasSecondFactor = Boolean(firebaseClaims.firebase?.sign_in_second_factor);
    if (policy.enforceMfaStrict && !hasSecondFactor) {
      void recordSecurityEvent({
        severity: 'high',
        category: 'admin_security',
        eventType: 'ADMIN_MFA_REQUIRED_BLOCKED',
        title: `Admin access blocked pending MFA verification (${user.email})`,
        description: `Strict MFA policy blocked ${req.method} ${req.path} without sign_in_second_factor.`,
        userId: user.id,
        ipAddress: extractClientIp(req),
        requestId: req.requestId,
      });
      return res.status(403).json({
        error: 'Multi-factor authentication (TOTP) verification is required for administrator access.',
        code: 'ADMIN_MFA_REQUIRED',
        requestId: req.requestId,
      });
    }

    return next();
  } catch (err) {
    console.error('Admin authorization check failed:', err instanceof Error ? err.message : 'UNKNOWN');
    return res
      .status(500)
      .json({ error: 'Unable to verify administrator authorization.', requestId: req.requestId });
  }
}

export async function requireSuperAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        requestId: req.requestId,
      });
    }
    const { user, adminMembership, firebaseClaims } = result.context;
    if (
      user.account_status !== 'active' ||
      !adminMembership ||
      !adminMembership.isActive ||
      !adminMembership.isSuperAdmin
    ) {
      void recordSecurityEvent({
        severity: 'high',
        category: 'idor_access',
        eventType: 'SUPER_ADMIN_ROUTE_FORBIDDEN',
        title: `Non-super-admin attempted privileged route (${user.email})`,
        description: `User blocked from Super Admin endpoint ${req.method} ${req.path}.`,
        userId: user.id,
        ipAddress: extractClientIp(req),
        requestId: req.requestId,
      });
      return res.status(403).json({
        error: 'Super administrator authorization required for this action.',
        code: 'SUPER_ADMIN_FORBIDDEN',
        requestId: req.requestId,
      });
    }

    const policy = await getAdminSecurityPolicy();
    if (policy.enforceMfaStrict && !firebaseClaims.firebase?.sign_in_second_factor) {
      return res.status(403).json({
        error: 'Multi-factor authentication verification is required for Super Admin operations.',
        code: 'ADMIN_MFA_REQUIRED',
        requestId: req.requestId,
      });
    }

    return next();
  } catch (err) {
    console.error(
      'Super admin authorization check failed:',
      err instanceof Error ? err.message : 'UNKNOWN'
    );
    return res
      .status(500)
      .json({ error: 'Unable to verify super administrator authorization.', requestId: req.requestId });
  }
}

export async function requireStepUpAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const claims = req.firebaseClaims;
    if (!claims) {
      return res.status(401).json({
        error: 'Authentication required.',
        code: 'UNAUTHENTICATED',
        requestId: req.requestId,
      });
    }

    const policy = await getAdminSecurityPolicy();
    const maxAgeSec = policy.stepUpWindowMinutes * 60;
    const nowSec = Math.floor(Date.now() / 1000);
    const authTime = typeof claims.auth_time === 'number' ? claims.auth_time : 0;

    if (!authTime || nowSec - authTime > maxAgeSec) {
      return res.status(403).json({
        error: `Please re-authenticate within the last ${policy.stepUpWindowMinutes} minutes to authorize this sensitive action.`,
        code: 'STEP_UP_REAUTH_REQUIRED',
        requestId: req.requestId,
      });
    }

    return next();
  } catch {
    return res.status(500).json({ error: 'Unable to verify step-up authentication.', requestId: req.requestId });
  }
}

export async function requireVerifiedEmail(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const user = req.authUser;
  const verified = Boolean(user?.email_verified || req.firebaseClaims?.email_verified);
  if (!verified) {
    return res.status(403).json({
      error: 'Please verify your email address before performing this action.',
      code: 'EMAIL_VERIFICATION_REQUIRED',
      requestId: req.requestId,
    });
  }
  return next();
}

interface RateBucket {
  timestamps: number[];
  violations: number;
  cooldownUntil: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function createRateLimiter(options: {
  keyPrefix: string;
  windowMs: number;
  maxRequests: number;
}): express.RequestHandler {
  return (req, res, next) => {
    const now = Date.now();
    const ip = extractClientIp(req) || 'unknown';
    const subject = req.authUser?.id ? `${req.authUser.id}:${ip}` : ip;
    const key = `${options.keyPrefix}:${subject}`;
    const existing = rateBuckets.get(key) || { timestamps: [], violations: 0, cooldownUntil: 0 };
    const cutoff = now - options.windowMs;
    const active = existing.timestamps.filter((t) => t > cutoff);

    // Progressive cooldown check
    if (existing.cooldownUntil > now) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.cooldownUntil - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      return res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
        code: 'RATE_LIMITED',
        requestId: req.requestId,
      });
    }

    if (active.length >= options.maxRequests) {
      const nextViolations = existing.violations + 1;
      const baseCooldownMs = Math.max(1000, Math.min(300_000, options.windowMs * Math.min(4, nextViolations)));
      const oldest = active[0] || now;
      const retryMs = Math.max(oldest + options.windowMs - now, nextViolations > 1 ? baseCooldownMs : 1000);
      const retryAfterSec = Math.max(1, Math.ceil(retryMs / 1000));

      rateBuckets.set(key, {
        timestamps: active,
        violations: nextViolations,
        cooldownUntil: nextViolations > 1 ? now + retryMs : 0,
      });

      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');

      if (!options.keyPrefix.startsWith('unit-test-')) {
        void recordSecurityEvent({
          severity: nextViolations >= 3 ? 'high' : 'medium',
          category: 'rate_limit',
          eventType: 'RATE_LIMIT_EXCEEDED',
          title: `Rate limit exceeded on ${options.keyPrefix}`,
          description: `${req.method} ${req.path} throttled (${active.length}/${options.maxRequests}, strike #${nextViolations}).`,
          userId: req.authUser?.id || null,
          ipAddress: ip,
          requestId: req.requestId,
          metadata: { keyPrefix: options.keyPrefix, route: req.path, strikes: nextViolations },
        });
      }

      return res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
        code: 'RATE_LIMITED',
        requestId: req.requestId,
      });
    }

    active.push(now);
    rateBuckets.set(key, {
      timestamps: active,
      violations: existing.violations > 0 && active.length === 1 ? 0 : existing.violations,
      cooldownUntil: 0,
    });
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - active.length)));

    if (rateBuckets.size > 2500) {
      for (const [k, bucket] of rateBuckets.entries()) {
        if (bucket.timestamps.every((t) => t <= cutoff) && bucket.cooldownUntil <= now) {
          rateBuckets.delete(k);
        }
      }
    }

    return next();
  };
}
