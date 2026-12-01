import crypto from 'crypto';
import {
  checkDatabaseHealth,
  checkSupabaseConnection,
  getPool,
  isDatabaseConfigured,
  query,
  withTransaction,
} from '../db.ts';
import { adminAuth } from '../firebaseAdmin.ts';
import { redactSensitiveData, redactText } from '../utils/redaction.ts';
import { isValidUuid } from '../utils/validation.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import { auditDatabaseSecurityAndBackupPosture } from './productionSchema.ts';
import { ensureSecurityAndAnalyticsSchema } from './securitySchema.ts';
import { MarketplaceError } from '../utils/errors.ts';

export type SecuritySeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type SecurityIncidentStatus = 'new' | 'investigating' | 'resolved' | 'dismissed';

export interface SecurityEventInput {
  severity: SecuritySeverity;
  category: string;
  eventType: string;
  title: string;
  description: string;
  source?: string;
  userId?: string | null;
  targetEntityType?: string | null;
  targetEntityId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SecurityEventRecord {
  id: string;
  severity: SecuritySeverity;
  category: string;
  eventType: string;
  title: string;
  description: string;
  status: SecurityIncidentStatus;
  source: string;
  userId: string | null;
  userEmail: string | null;
  targetEntityType: string | null;
  targetEntityId: string | null;
  ipAddress: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  investigationNotes: string | null;
  resolvedBy: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSecurityPolicy {
  enforceMfaStrict: boolean;
  stepUpWindowMinutes: number;
  retentionDaysAnalytics: number;
  retentionDaysErrors: number;
  retentionDaysSecurityResolved: number;
}

const DEFAULT_SECURITY_POLICY: AdminSecurityPolicy = {
  enforceMfaStrict: process.env.ADMIN_MFA_STRICT === 'true',
  stepUpWindowMinutes: 15,
  retentionDaysAnalytics: 180,
  retentionDaysErrors: 90,
  retentionDaysSecurityResolved: 365,
};

let cachedPolicy: { value: AdminSecurityPolicy; expiresAt: number } | null = null;

export function invalidateSecurityPolicyCache(): void {
  cachedPolicy = null;
}

export async function getAdminSecurityPolicy(): Promise<AdminSecurityPolicy> {
  if (cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
    return cachedPolicy.value;
  }
  if (!isDatabaseConfigured()) {
    return DEFAULT_SECURITY_POLICY;
  }
  try {
    await ensureSecurityAndAnalyticsSchema();
    const res = await query<{ value: Partial<AdminSecurityPolicy> }>(
      `SELECT value FROM public.platform_settings WHERE key = 'admin_security_policy' LIMIT 1`
    );
    const raw = res.rows[0]?.value || {};
    const merged: AdminSecurityPolicy = {
      enforceMfaStrict:
        process.env.ADMIN_MFA_STRICT === 'true' ? true : Boolean(raw.enforceMfaStrict),
      stepUpWindowMinutes: Math.min(
        60,
        Math.max(5, Number(raw.stepUpWindowMinutes) || DEFAULT_SECURITY_POLICY.stepUpWindowMinutes)
      ),
      retentionDaysAnalytics: Math.min(
        730,
        Math.max(30, Number(raw.retentionDaysAnalytics) || DEFAULT_SECURITY_POLICY.retentionDaysAnalytics)
      ),
      retentionDaysErrors: Math.min(
        365,
        Math.max(14, Number(raw.retentionDaysErrors) || DEFAULT_SECURITY_POLICY.retentionDaysErrors)
      ),
      retentionDaysSecurityResolved: Math.min(
        1095,
        Math.max(30, Number(raw.retentionDaysSecurityResolved) || DEFAULT_SECURITY_POLICY.retentionDaysSecurityResolved)
      ),
    };
    cachedPolicy = { value: merged, expiresAt: Date.now() + 15_000 };
    return merged;
  } catch {
    return DEFAULT_SECURITY_POLICY;
  }
}

export async function updateAdminSecurityPolicy(input: {
  adminUserId: string;
  adminEmail: string;
  hasSecondFactor: boolean;
  updates: Partial<AdminSecurityPolicy>;
  ipAddress?: string;
}): Promise<AdminSecurityPolicy> {
  await ensureSecurityAndAnalyticsSchema();
  const current = await getAdminSecurityPolicy();

  // Safety guard: never allow enabling strict Firebase MFA if current admin session hasn't verified MFA
  if (input.updates.enforceMfaStrict === true && !input.hasSecondFactor) {
    throw new MarketplaceError(
      'Enroll and sign in with a Firebase Authenticator (TOTP) second factor on your own account before enabling Strict MFA Enforcement, otherwise you would lock out admin access.',
      409,
      'MFA_ENROLLMENT_REQUIRED_BEFORE_STRICT'
    );
  }

  const next: AdminSecurityPolicy = {
    enforceMfaStrict:
      input.updates.enforceMfaStrict !== undefined
        ? Boolean(input.updates.enforceMfaStrict)
        : current.enforceMfaStrict,
    stepUpWindowMinutes:
      input.updates.stepUpWindowMinutes !== undefined
        ? Math.min(60, Math.max(5, Math.round(Number(input.updates.stepUpWindowMinutes) || 15)))
        : current.stepUpWindowMinutes,
    retentionDaysAnalytics:
      input.updates.retentionDaysAnalytics !== undefined
        ? Math.min(730, Math.max(30, Math.round(Number(input.updates.retentionDaysAnalytics) || 180)))
        : current.retentionDaysAnalytics,
    retentionDaysErrors:
      input.updates.retentionDaysErrors !== undefined
        ? Math.min(365, Math.max(14, Math.round(Number(input.updates.retentionDaysErrors) || 90)))
        : current.retentionDaysErrors,
    retentionDaysSecurityResolved:
      input.updates.retentionDaysSecurityResolved !== undefined
        ? Math.min(1095, Math.max(30, Math.round(Number(input.updates.retentionDaysSecurityResolved) || 365)))
        : current.retentionDaysSecurityResolved,
  };

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO public.platform_settings (key, value, updated_by, updated_at)
       VALUES ('admin_security_policy', $1::jsonb, $2, NOW())
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
      [JSON.stringify(next), input.adminUserId]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'security.policy_updated',
      entityType: 'platform_setting',
      entityId: 'admin_security_policy',
      previousState: current as unknown as Record<string, unknown>,
      newState: next as unknown as Record<string, unknown>,
      reason: 'Updated SOC security & retention policy',
      ipAddress: input.ipAddress,
    });
  });

  invalidateSecurityPolicyCache();
  await recordSecurityEvent({
    severity: 'medium',
    category: 'admin_security',
    eventType: 'SECURITY_POLICY_UPDATED',
    title: 'Admin security policy modified',
    description: `${input.adminEmail} updated platform security policy (strictMFA=${next.enforceMfaStrict}, stepUp=${next.stepUpWindowMinutes}m).`,
    userId: input.adminUserId,
    targetEntityType: 'platform_setting',
    targetEntityId: 'admin_security_policy',
    ipAddress: input.ipAddress,
    metadata: { next },
  });

  return next;
}

// Throttle duplicate noisy security event inserts (same eventType + ip/user within 15s)
const eventDedup = new Map<string, number>();

export async function recordSecurityEvent(input: SecurityEventInput): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const dedupKey = `${input.eventType}:${input.userId || ''}:${input.ipAddress || ''}:${input.targetEntityId || ''}`;
  const now = Date.now();
  const prev = eventDedup.get(dedupKey);
  if (prev && now - prev < 15_000) {
    return;
  }
  eventDedup.set(dedupKey, now);
  if (eventDedup.size > 1500) {
    for (const [k, ts] of eventDedup.entries()) {
      if (now - ts > 60_000) eventDedup.delete(k);
    }
  }

  const safeUserId = isValidUuid(input.userId) ? input.userId : null;
  const safeMetadata = redactSensitiveData(input.metadata || {});

  try {
    await ensureSecurityAndAnalyticsSchema();
    await query(
      `INSERT INTO public.security_events (
         severity, category, event_type, title, description,
         status, source, user_id, target_entity_type, target_entity_id,
         ip_address, request_id, metadata
       ) VALUES ($1, $2, $3, $4, $5, 'new', $6, $7, $8, $9, $10, $11, $12::jsonb)`,
      [
        input.severity,
        redactText(input.category, 60),
        redactText(input.eventType, 80),
        redactText(input.title, 180),
        redactText(input.description, 800),
        redactText(input.source || 'backend', 40),
        safeUserId,
        input.targetEntityType ? redactText(input.targetEntityType, 60) : null,
        input.targetEntityId ? redactText(input.targetEntityId, 120) : null,
        input.ipAddress ? redactText(input.ipAddress, 64) : null,
        input.requestId ? redactText(input.requestId, 80) : null,
        JSON.stringify(safeMetadata),
      ]
    );
  } catch (err) {
    console.warn(
      'Unable to persist security_events record:',
      err instanceof Error ? err.message : 'UNKNOWN'
    );
  }
}

export async function getSocOverviewData(days = 30) {
  await ensureSecurityAndAnalyticsSchema();
  const safeDays = Math.min(365, Math.max(1, Math.round(Number(days) || 30)));

  const [
    summaryRes,
    byCategoryRes,
    trendRes,
    authSignalsRes,
    blockedUsersRes,
    posture,
    policy,
  ] = await Promise.all([
    query<{
      open_critical: number;
      open_high: number;
      open_medium: number;
      open_low: number;
      total_events_window: number;
      events_24h: number;
      failed_auth_24h: number;
      rate_limits_24h: number;
      idor_or_forbidden_24h: number;
      payment_anomalies_window: number;
      resolved_window: number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('new', 'investigating') AND severity = 'critical')::int AS open_critical,
         COUNT(*) FILTER (WHERE status IN ('new', 'investigating') AND severity = 'high')::int AS open_high,
         COUNT(*) FILTER (WHERE status IN ('new', 'investigating') AND severity = 'medium')::int AS open_medium,
         COUNT(*) FILTER (WHERE status IN ('new', 'investigating') AND severity IN ('low', 'info'))::int AS open_low,
         COUNT(*) FILTER (WHERE created_at >= NOW() - ($1 || ' days')::interval)::int AS total_events_window,
         COUNT(*) FILTER (WHERE created_at >= NOW() - interval '24 hours')::int AS events_24h,
         COUNT(*) FILTER (WHERE created_at >= NOW() - interval '24 hours' AND category = 'auth_failure')::int AS failed_auth_24h,
         COUNT(*) FILTER (WHERE created_at >= NOW() - interval '24 hours' AND category = 'rate_limit')::int AS rate_limits_24h,
         COUNT(*) FILTER (WHERE created_at >= NOW() - interval '24 hours' AND category IN ('idor_access', 'csrf_cors'))::int AS idor_or_forbidden_24h,
         COUNT(*) FILTER (WHERE created_at >= NOW() - ($1 || ' days')::interval AND category IN ('payment_anomaly', 'booking_fraud'))::int AS payment_anomalies_window,
         COUNT(*) FILTER (WHERE status = 'resolved' AND resolved_at >= NOW() - ($1 || ' days')::interval)::int AS resolved_window
       FROM public.security_events`,
      [safeDays]
    ),
    query<{ category: string; count: number; open_count: number }>(
      `SELECT
         category,
         COUNT(*)::int AS count,
         COUNT(*) FILTER (WHERE status IN ('new', 'investigating'))::int AS open_count
       FROM public.security_events
       WHERE created_at >= NOW() - ($1 || ' days')::interval
       GROUP BY category
       ORDER BY count DESC`,
      [safeDays]
    ),
    query<{ day: string; critical_high: number; medium_low: number; total: number }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('day', created_at), 'YYYY-MM-DD') AS day,
         COUNT(*) FILTER (WHERE severity IN ('critical', 'high'))::int AS critical_high,
         COUNT(*) FILTER (WHERE severity IN ('medium', 'low', 'info'))::int AS medium_low,
         COUNT(*)::int AS total
       FROM public.security_events
       WHERE created_at >= NOW() - ($1 || ' days')::interval
       GROUP BY 1
       ORDER BY 1 ASC`,
      [Math.min(90, safeDays)]
    ),
    query<{
      suspended_accounts: number;
      deleted_accounts: number;
      unverified_accounts: number;
      revoked_sessions_users: number;
      admins_count: number;
      admins_mfa_enrolled: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM public.users WHERE account_status = 'suspended') AS suspended_accounts,
         (SELECT COUNT(*)::int FROM public.users WHERE account_status = 'deleted') AS deleted_accounts,
         (SELECT COUNT(*)::int FROM public.users WHERE account_status = 'active' AND email_verified = false) AS unverified_accounts,
         (SELECT COUNT(*)::int FROM public.users WHERE tokens_revoked_before IS NOT NULL) AS revoked_sessions_users,
         (SELECT COUNT(*)::int FROM public.admin_users WHERE is_active = true) AS admins_count,
         (SELECT COUNT(*)::int FROM public.admin_users au JOIN public.users u ON u.id = au.user_id WHERE au.is_active = true AND u.mfa_enrolled_at IS NOT NULL) AS admins_mfa_enrolled`
    ),
    query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      account_status: string;
      suspended_reason: string | null;
      tokens_revoked_before: string | Date | null;
      updated_at: string | Date;
    }>(
      `SELECT id, email, full_name, role, account_status, suspended_reason, tokens_revoked_before, updated_at
       FROM public.users
       WHERE account_status = 'suspended' OR tokens_revoked_before IS NOT NULL
       ORDER BY updated_at DESC
       LIMIT 12`
    ),
    auditDatabaseSecurityAndBackupPosture(),
    getAdminSecurityPolicy(),
  ]);

  const s = summaryRes.rows[0];
  const auth = authSignalsRes.rows[0];

  return {
    windowDays: safeDays,
    summary: {
      openCritical: Number(s?.open_critical || 0),
      openHigh: Number(s?.open_high || 0),
      openMedium: Number(s?.open_medium || 0),
      openLow: Number(s?.open_low || 0),
      totalEventsWindow: Number(s?.total_events_window || 0),
      events24h: Number(s?.events_24h || 0),
      failedAuth24h: Number(s?.failed_auth_24h || 0),
      rateLimits24h: Number(s?.rate_limits_24h || 0),
      idorOrForbidden24h: Number(s?.idor_or_forbidden_24h || 0),
      paymentAnomaliesWindow: Number(s?.payment_anomalies_window || 0),
      resolvedWindow: Number(s?.resolved_window || 0),
    },
    accountPosture: {
      suspendedAccounts: Number(auth?.suspended_accounts || 0),
      deletedAccounts: Number(auth?.deleted_accounts || 0),
      unverifiedAccounts: Number(auth?.unverified_accounts || 0),
      revokedSessionsUsers: Number(auth?.revoked_sessions_users || 0),
      adminsCount: Number(auth?.admins_count || 0),
      adminsMfaEnrolled: Number(auth?.admins_mfa_enrolled || 0),
    },
    eventsByCategory: byCategoryRes.rows.map((r) => ({
      category: r.category,
      count: Number(r.count || 0),
      openCount: Number(r.open_count || 0),
    })),
    timeline: trendRes.rows.map((r) => ({
      day: r.day,
      criticalHigh: Number(r.critical_high || 0),
      mediumLow: Number(r.medium_low || 0),
      total: Number(r.total || 0),
    })),
    restrictedAccounts: blockedUsersRes.rows.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      accountStatus: u.account_status,
      suspendedReason: u.suspended_reason,
      tokensRevokedBefore: u.tokens_revoked_before
        ? new Date(u.tokens_revoked_before).toISOString()
        : null,
      updatedAt: new Date(u.updated_at).toISOString(),
    })),
    databasePosture: posture,
    securityPolicy: policy,
  };
}

export async function listSocSecurityEvents(filters: {
  q?: string;
  severity?: string;
  category?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}) {
  await ensureSecurityAndAnalyticsSchema();
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 25));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.severity && filters.severity !== 'all') {
    conds.push(`se.severity = ${addParam(filters.severity)}`);
  }
  if (filters.category && filters.category !== 'all') {
    conds.push(`se.category = ${addParam(filters.category)}`);
  }
  if (filters.status && filters.status !== 'all') {
    conds.push(`se.status = ${addParam(filters.status)}`);
  }
  if (filters.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)) {
    conds.push(`se.created_at >= ${addParam(filters.dateFrom)}::date`);
  }
  if (filters.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)) {
    conds.push(`se.created_at < (${addParam(filters.dateTo)}::date + interval '1 day')`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(se.title ILIKE ${idx} OR se.description ILIKE ${idx} OR se.event_type ILIKE ${idx} OR COALESCE(se.ip_address, '') ILIKE ${idx} OR COALESCE(se.request_id, '') ILIKE ${idx} OR COALESCE(u.email, '') ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.security_events se
     LEFT JOIN public.users u ON u.id = se.user_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    severity: SecuritySeverity;
    category: string;
    event_type: string;
    title: string;
    description: string;
    status: SecurityIncidentStatus;
    source: string;
    user_id: string | null;
    user_email: string | null;
    target_entity_type: string | null;
    target_entity_id: string | null;
    ip_address: string | null;
    request_id: string | null;
    metadata: Record<string, unknown> | null;
    investigation_notes: string | null;
    resolved_by: string | null;
    resolved_by_name: string | null;
    resolved_at: string | Date | null;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT
       se.*,
       u.email AS user_email,
       ru.full_name AS resolved_by_name
     FROM public.security_events se
     LEFT JOIN public.users u ON u.id = se.user_id
     LEFT JOIN public.users ru ON ru.id = se.resolved_by
     ${whereSql}
     ORDER BY
       CASE WHEN se.status IN ('new', 'investigating') AND se.severity = 'critical' THEN 0
            WHEN se.status IN ('new', 'investigating') AND se.severity = 'high' THEN 1
            WHEN se.status IN ('new', 'investigating') THEN 2
            ELSE 3 END ASC,
       se.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((r) => ({
      id: r.id,
      severity: r.severity,
      category: r.category,
      eventType: r.event_type,
      title: r.title,
      description: r.description,
      status: r.status,
      source: r.source,
      userId: r.user_id,
      userEmail: r.user_email,
      targetEntityType: r.target_entity_type,
      targetEntityId: r.target_entity_id,
      ipAddress: r.ip_address,
      requestId: r.request_id,
      metadata: r.metadata || {},
      investigationNotes: r.investigation_notes,
      resolvedBy: r.resolved_by,
      resolvedByName: r.resolved_by_name,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function updateSocSecurityEventStatus(input: {
  adminUserId: string;
  adminEmail: string;
  eventId: string;
  status: SecurityIncidentStatus;
  investigationNotes?: string;
  ipAddress?: string;
}): Promise<SecurityEventRecord> {
  await ensureSecurityAndAnalyticsSchema();
  if (!isValidUuid(input.eventId)) {
    throw new MarketplaceError('Invalid security event ID.', 400, 'INVALID_ID');
  }
  if (!['new', 'investigating', 'resolved', 'dismissed'].includes(input.status)) {
    throw new MarketplaceError('Invalid incident status.', 400, 'INVALID_STATUS');
  }
  const cleanNotes =
    typeof input.investigationNotes === 'string'
      ? input.investigationNotes.trim().slice(0, 1000)
      : undefined;

  await withTransaction(async (client) => {
    const cur = await client.query<{
      id: string;
      status: string;
      severity: string;
      investigation_notes: string | null;
    }>(`SELECT id, status, severity, investigation_notes FROM public.security_events WHERE id = $1 FOR UPDATE`, [
      input.eventId,
    ]);
    if (cur.rows.length === 0) {
      throw new MarketplaceError('Security event not found.', 404, 'NOT_FOUND');
    }
    const existing = cur.rows[0];
    const isFinal = input.status === 'resolved' || input.status === 'dismissed';

    await client.query(
      `UPDATE public.security_events
       SET status = $1,
           investigation_notes = COALESCE($2, investigation_notes),
           resolved_by = CASE WHEN $3 THEN $4 ELSE resolved_by END,
           resolved_at = CASE WHEN $3 THEN NOW() ELSE resolved_at END,
           updated_at = NOW()
       WHERE id = $5`,
      [input.status, cleanNotes ?? null, isFinal, input.adminUserId, input.eventId]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: `soc.incident_${input.status}`,
      entityType: 'security_event',
      entityId: input.eventId,
      previousState: { status: existing.status, severity: existing.severity },
      newState: { status: input.status },
      reason: cleanNotes || `Updated security incident status to ${input.status}`,
      ipAddress: input.ipAddress,
    });
  });

  const res = await listSocSecurityEvents({ page: 1, limit: 100 });
  const item = res.items.find((i) => i.id === input.eventId);
  if (!item) {
    throw new MarketplaceError('Security event not found after update.', 404, 'NOT_FOUND');
  }
  return item;
}

export async function revokeUserSessionsByAdmin(input: {
  adminUserId: string;
  adminEmail: string;
  targetUserId: string;
  reason: string;
  ipAddress?: string;
}): Promise<{ revokedAt: string; firebaseRevoked: boolean }> {
  await ensureSecurityAndAnalyticsSchema();
  if (!isValidUuid(input.targetUserId)) {
    throw new MarketplaceError('Invalid user ID.', 400, 'INVALID_ID');
  }
  const cleanReason = input.reason.trim().slice(0, 400);
  if (cleanReason.length < 4) {
    throw new MarketplaceError('Audit reason is required (min 4 characters).', 400, 'REASON_REQUIRED');
  }

  let firebaseUid = '';
  let targetEmail = '';
  const revokedAt = await withTransaction(async (client) => {
    const uRes = await client.query<{ id: string; firebase_uid: string; email: string }>(
      `SELECT id, firebase_uid, email FROM public.users WHERE id = $1 FOR UPDATE`,
      [input.targetUserId]
    );
    if (uRes.rows.length === 0) {
      throw new MarketplaceError('User not found.', 404, 'NOT_FOUND');
    }
    firebaseUid = uRes.rows[0].firebase_uid;
    targetEmail = uRes.rows[0].email;

    const up = await client.query<{ tokens_revoked_before: string | Date }>(
      `UPDATE public.users
       SET tokens_revoked_before = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING tokens_revoked_before`,
      [input.targetUserId]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'user.revoke_sessions',
      entityType: 'user',
      entityId: input.targetUserId,
      previousState: { email: targetEmail },
      newState: { tokensRevokedBefore: up.rows[0]?.tokens_revoked_before },
      reason: cleanReason,
      ipAddress: input.ipAddress,
    });

    const raw = up.rows[0]?.tokens_revoked_before;
    return raw ? new Date(raw).toISOString() : new Date().toISOString();
  });

  let firebaseRevoked = false;
  if (firebaseUid && !firebaseUid.startsWith('deleted:')) {
    try {
      await adminAuth.revokeRefreshTokens(firebaseUid);
      firebaseRevoked = true;
    } catch {
      // Server-side tokens_revoked_before still enforces immediate invalidation on all API calls
    }
  }

  await recordSecurityEvent({
    severity: 'high',
    category: 'admin_security',
    eventType: 'USER_SESSIONS_REVOKED',
    title: `Active sessions revoked for ${targetEmail}`,
    description: `${input.adminEmail} invalidated all active tokens for ${targetEmail}. Reason: ${cleanReason}`,
    userId: input.targetUserId,
    targetEntityType: 'user',
    targetEntityId: input.targetUserId,
    ipAddress: input.ipAddress,
    metadata: { firebaseRevoked, revokedAt },
  });

  return { revokedAt, firebaseRevoked };
}

export async function getSystemHealthDiagnostics() {
  await ensureSecurityAndAnalyticsSchema();
  const started = Date.now();
  const [dbHealth, sbHealth, posture, errorStatsRes, topErrorRoutesRes, errorTrendRes, policy] =
    await Promise.all([
      checkDatabaseHealth(),
      checkSupabaseConnection(),
      auditDatabaseSecurityAndBackupPosture(),
      query<{
        total_24h: number;
        server_errors_24h: number;
        client_errors_24h: number;
        critical_500s_24h: number;
        analytics_count: number;
        security_events_count: number;
        audit_logs_count: number;
      }>(`
        SELECT
          (SELECT COUNT(*)::int FROM public.error_events WHERE created_at >= NOW() - interval '24 hours') AS total_24h,
          (SELECT COUNT(*)::int FROM public.error_events WHERE created_at >= NOW() - interval '24 hours' AND source = 'server') AS server_errors_24h,
          (SELECT COUNT(*)::int FROM public.error_events WHERE created_at >= NOW() - interval '24 hours' AND source = 'client') AS client_errors_24h,
          (SELECT COUNT(*)::int FROM public.error_events WHERE created_at >= NOW() - interval '24 hours' AND COALESCE(status_code, 0) >= 500) AS critical_500s_24h,
          (SELECT COUNT(*)::int FROM public.analytics_events) AS analytics_count,
          (SELECT COUNT(*)::int FROM public.security_events) AS security_events_count,
          (SELECT COUNT(*)::int FROM public.admin_audit_logs) AS audit_logs_count
      `),
      query<{ route: string; source: string; status_code: number | null; count: number; last_seen: string | Date }>(
        `SELECT
           COALESCE(route, 'unknown') AS route,
           source,
           status_code,
           COUNT(*)::int AS count,
           MAX(created_at) AS last_seen
         FROM public.error_events
         WHERE created_at >= NOW() - interval '7 days'
         GROUP BY 1, 2, 3
         ORDER BY count DESC
         LIMIT 12`
      ),
      query<{ day: string; server_count: number; client_count: number }>(
        `SELECT
           TO_CHAR(DATE_TRUNC('day', created_at), 'YYYY-MM-DD') AS day,
           COUNT(*) FILTER (WHERE source = 'server')::int AS server_count,
           COUNT(*) FILTER (WHERE source = 'client')::int AS client_count
         FROM public.error_events
         WHERE created_at >= NOW() - interval '14 days'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      getAdminSecurityPolicy(),
    ]);

  const queryLatencyMs = Date.now() - started;
  const pool = getPool();
  const errRow = errorStatsRes.rows[0];
  const mem = process.memoryUsage();

  return {
    checkedAt: new Date().toISOString(),
    queryLatencyMs,
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
    },
    poolStats: pool
      ? {
          totalCount: pool.totalCount,
          idleCount: pool.idleCount,
          waitingCount: pool.waitingCount,
        }
      : null,
    databaseHealth: dbHealth,
    supabaseHealth: sbHealth,
    databasePosture: posture,
    telemetryCounts: {
      errors24h: Number(errRow?.total_24h || 0),
      serverErrors24h: Number(errRow?.server_errors_24h || 0),
      clientErrors24h: Number(errRow?.client_errors_24h || 0),
      server5xx24h: Number(errRow?.critical_500s_24h || 0),
      analyticsRowsTotal: Number(errRow?.analytics_count || 0),
      securityEventsTotal: Number(errRow?.security_events_count || 0),
      auditLogsTotal: Number(errRow?.audit_logs_count || 0),
    },
    topErrorRoutes: topErrorRoutesRes.rows.map((r) => ({
      route: r.route,
      source: r.source,
      statusCode: r.status_code,
      count: Number(r.count || 0),
      lastSeen: new Date(r.last_seen).toISOString(),
    })),
    errorTrend14d: errorTrendRes.rows.map((r) => ({
      day: r.day,
      serverCount: Number(r.server_count || 0),
      clientCount: Number(r.client_count || 0),
    })),
    retentionPolicy: {
      analyticsDays: policy.retentionDaysAnalytics,
      errorDays: policy.retentionDaysErrors,
      resolvedSecurityDays: policy.retentionDaysSecurityResolved,
    },
  };
}

export async function pruneExpiredTelemetryLogs(input: {
  adminUserId: string;
  adminEmail: string;
  ipAddress?: string;
}): Promise<{ prunedAnalytics: number; prunedErrors: number; prunedSecurityResolved: number }> {
  await ensureSecurityAndAnalyticsSchema();
  const policy = await getAdminSecurityPolicy();

  const result = await withTransaction(async (client) => {
    const aRes = await client.query<{ cnt: number }>(
      `WITH del AS (
         DELETE FROM public.analytics_events
         WHERE created_at < NOW() - ($1 || ' days')::interval
         RETURNING id
       ) SELECT COUNT(*)::int AS cnt FROM del`,
      [policy.retentionDaysAnalytics]
    );
    const eRes = await client.query<{ cnt: number }>(
      `WITH del AS (
         DELETE FROM public.error_events
         WHERE created_at < NOW() - ($1 || ' days')::interval
         RETURNING id
       ) SELECT COUNT(*)::int AS cnt FROM del`,
      [policy.retentionDaysErrors]
    );
    const sRes = await client.query<{ cnt: number }>(
      `WITH del AS (
         DELETE FROM public.security_events
         WHERE status IN ('resolved', 'dismissed')
           AND severity IN ('info', 'low', 'medium')
           AND COALESCE(resolved_at, created_at) < NOW() - ($1 || ' days')::interval
         RETURNING id
       ) SELECT COUNT(*)::int AS cnt FROM del`,
      [policy.retentionDaysSecurityResolved]
    );

    const summary = {
      prunedAnalytics: Number(aRes.rows[0]?.cnt || 0),
      prunedErrors: Number(eRes.rows[0]?.cnt || 0),
      prunedSecurityResolved: Number(sRes.rows[0]?.cnt || 0),
    };

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'system.retention_prune',
      entityType: 'system',
      entityId: 'telemetry_retention',
      newState: summary,
      reason: `Pruned telemetry older than configured policy (${policy.retentionDaysAnalytics}d/${policy.retentionDaysErrors}d/${policy.retentionDaysSecurityResolved}d)`,
      ipAddress: input.ipAddress,
    });

    return summary;
  });

  return result;
}

export function sanitizeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function computeAuditCorrelationToken(): string {
  return `SOC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}
