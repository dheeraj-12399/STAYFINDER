import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { query } from '../db.ts';
import { ensurePhase5Schema } from './adminSchema.ts';
import type { AdminAuditLogItem, PaginatedResult } from '../../src/types/admin.ts';

export interface AdminAuditEntryInput {
  adminUserId: string | null;
  adminEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  reason?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
}

export function generateCorrelationId(): string {
  return `ADM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function computeAuditEntryHash(params: {
  prevHash: string;
  adminUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string;
  previousStateJson: string | null;
  newStateJson: string | null;
  reason: string | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      [
        params.prevHash || 'GENESIS',
        params.adminUserId || 'SYSTEM',
        params.action,
        params.entityType,
        params.entityId || '',
        params.correlationId,
        params.previousStateJson || '',
        params.newStateJson || '',
        params.reason || '',
      ].join('|')
    )
    .digest('hex');
}

export async function logAdminAuditTx(
  client: PoolClient,
  entry: AdminAuditEntryInput
): Promise<string> {
  const correlationId = entry.correlationId || generateCorrelationId();
  const prevStateJson = entry.previousState ? JSON.stringify(entry.previousState) : null;
  const newStateJson = entry.newState ? JSON.stringify(entry.newState) : null;
  const cleanReason = entry.reason ? entry.reason.slice(0, 500) : null;
  const cleanAction = entry.action.slice(0, 120);
  const cleanEntityType = entry.entityType.slice(0, 80);
  const cleanEntityId = entry.entityId ? String(entry.entityId).slice(0, 120) : null;

  let prevHash = 'GENESIS';
  try {
    const prevRes = await client.query<{ entry_hash: string | null }>(
      `SELECT entry_hash FROM public.admin_audit_logs ORDER BY created_at DESC LIMIT 1`
    );
    if (prevRes.rows[0]?.entry_hash) {
      prevHash = prevRes.rows[0].entry_hash;
    }
  } catch {
    // Fallback cleanly if entry_hash column hasn't initialized yet
  }

  const entryHash = computeAuditEntryHash({
    prevHash,
    adminUserId: entry.adminUserId,
    action: cleanAction,
    entityType: cleanEntityType,
    entityId: cleanEntityId,
    correlationId,
    previousStateJson: prevStateJson,
    newStateJson: newStateJson,
    reason: cleanReason,
  });

  try {
    const res = await client.query<{ id: string }>(
      `INSERT INTO public.admin_audit_logs (
         admin_user_id, admin_email, action, entity_type, entity_id,
         previous_state, new_state, reason, correlation_id, ip_address, entry_hash
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11)
       RETURNING id`,
      [
        entry.adminUserId,
        entry.adminEmail || null,
        cleanAction,
        cleanEntityType,
        cleanEntityId,
        prevStateJson,
        newStateJson,
        cleanReason,
        correlationId,
        entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
        entryHash,
      ]
    );
    return res.rows[0].id;
  } catch {
    const res = await client.query<{ id: string }>(
      `INSERT INTO public.admin_audit_logs (
         admin_user_id, admin_email, action, entity_type, entity_id,
         previous_state, new_state, reason, correlation_id, ip_address
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)
       RETURNING id`,
      [
        entry.adminUserId,
        entry.adminEmail || null,
        cleanAction,
        cleanEntityType,
        cleanEntityId,
        prevStateJson,
        newStateJson,
        cleanReason,
        correlationId,
        entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
      ]
    );
    return res.rows[0].id;
  }
}

export async function logAdminAudit(entry: AdminAuditEntryInput): Promise<string> {
  await ensurePhase5Schema();
  const correlationId = entry.correlationId || generateCorrelationId();
  const prevStateJson = entry.previousState ? JSON.stringify(entry.previousState) : null;
  const newStateJson = entry.newState ? JSON.stringify(entry.newState) : null;
  const cleanReason = entry.reason ? entry.reason.slice(0, 500) : null;
  const cleanAction = entry.action.slice(0, 120);
  const cleanEntityType = entry.entityType.slice(0, 80);
  const cleanEntityId = entry.entityId ? String(entry.entityId).slice(0, 120) : null;

  let prevHash = 'GENESIS';
  try {
    const prevRes = await query<{ entry_hash: string | null }>(
      `SELECT entry_hash FROM public.admin_audit_logs ORDER BY created_at DESC LIMIT 1`
    );
    if (prevRes.rows[0]?.entry_hash) {
      prevHash = prevRes.rows[0].entry_hash;
    }
  } catch {
    // ignore if migration pending
  }

  const entryHash = computeAuditEntryHash({
    prevHash,
    adminUserId: entry.adminUserId,
    action: cleanAction,
    entityType: cleanEntityType,
    entityId: cleanEntityId,
    correlationId,
    previousStateJson: prevStateJson,
    newStateJson: newStateJson,
    reason: cleanReason,
  });

  try {
    const res = await query<{ id: string }>(
      `INSERT INTO public.admin_audit_logs (
         admin_user_id, admin_email, action, entity_type, entity_id,
         previous_state, new_state, reason, correlation_id, ip_address, entry_hash
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11)
       RETURNING id`,
      [
        entry.adminUserId,
        entry.adminEmail || null,
        cleanAction,
        cleanEntityType,
        cleanEntityId,
        prevStateJson,
        newStateJson,
        cleanReason,
        correlationId,
        entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
        entryHash,
      ]
    );
    return res.rows[0].id;
  } catch {
    const res = await query<{ id: string }>(
      `INSERT INTO public.admin_audit_logs (
         admin_user_id, admin_email, action, entity_type, entity_id,
         previous_state, new_state, reason, correlation_id, ip_address
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)
       RETURNING id`,
      [
        entry.adminUserId,
        entry.adminEmail || null,
        cleanAction,
        cleanEntityType,
        cleanEntityId,
        prevStateJson,
        newStateJson,
        cleanReason,
        correlationId,
        entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
      ]
    );
    return res.rows[0].id;
  }
}

export async function listAdminAuditLogs(filters: {
  adminUserId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminAuditLogItem>> {
  await ensurePhase5Schema();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 25));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.adminUserId?.trim()) {
    conds.push(`l.admin_user_id = ${addParam(filters.adminUserId.trim())}`);
  }
  if (filters.action?.trim() && filters.action !== 'all') {
    conds.push(`l.action ILIKE ${addParam(`%${filters.action.trim()}%`)}`);
  }
  if (filters.entityType?.trim() && filters.entityType !== 'all') {
    conds.push(`l.entity_type = ${addParam(filters.entityType.trim())}`);
  }
  if (filters.entityId?.trim()) {
    conds.push(`l.entity_id = ${addParam(filters.entityId.trim())}`);
  }
  if (filters.dateFrom?.trim() && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom.trim())) {
    conds.push(`l.created_at >= ${addParam(filters.dateFrom.trim())}::date`);
  }
  if (filters.dateTo?.trim() && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo.trim())) {
    conds.push(`l.created_at < (${addParam(filters.dateTo.trim())}::date + interval '1 day')`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(l.action ILIKE ${idx} OR l.entity_type ILIKE ${idx} OR COALESCE(l.entity_id, '') ILIKE ${idx} OR COALESCE(l.reason, '') ILIKE ${idx} OR COALESCE(l.admin_email, '') ILIKE ${idx} OR COALESCE(l.correlation_id, '') ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM public.admin_audit_logs l ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const rowsRes = await query<{
    id: string;
    admin_user_id: string | null;
    admin_name: string | null;
    admin_email: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    previous_state: Record<string, unknown> | null;
    new_state: Record<string, unknown> | null;
    reason: string | null;
    correlation_id: string | null;
    ip_address: string | null;
    created_at: string | Date;
  }>(
    `SELECT
       l.id, l.admin_user_id, u.full_name AS admin_name,
       COALESCE(l.admin_email, u.email) AS admin_email,
       l.action, l.entity_type, l.entity_id,
       l.previous_state, l.new_state, l.reason, l.correlation_id,
       l.ip_address, l.created_at
     FROM public.admin_audit_logs l
     LEFT JOIN public.users u ON u.id = l.admin_user_id
     ${whereSql}
     ORDER BY l.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: rowsRes.rows.map((r) => ({
      id: r.id,
      adminUserId: r.admin_user_id,
      adminName: r.admin_name,
      adminEmail: r.admin_email,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      previousState: r.previous_state,
      newState: r.new_state,
      reason: r.reason,
      correlationId: r.correlation_id,
      ipAddress: r.ip_address,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}
