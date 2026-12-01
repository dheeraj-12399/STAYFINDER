import type { DecodedIdToken } from 'firebase-admin/auth';
import { getPool, getStorageBucketName, getSupabaseAdminClient, query, withTransaction } from '../db.ts';
import { adminAuth } from '../firebaseAdmin.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import { recordSecurityEvent } from './securityCenter.ts';
import { ensureSecurityAndAnalyticsSchema } from './securitySchema.ts';
import { AuthSyncError } from './supabaseUsers.ts';

const RECENT_REAUTH_WINDOW_SECONDS = 10 * 60;

export async function markUserOnboardingCompleted(userId: string): Promise<string> {
  if (!getPool()) {
    return new Date().toISOString();
  }
  const res = await query<{ onboarding_completed_at: string }>(
    `UPDATE public.users
     SET onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()),
         updated_at = NOW()
     WHERE id = $1
     RETURNING onboarding_completed_at`,
    [userId]
  );
  const ts = res.rows[0]?.onboarding_completed_at;
  return typeof ts === 'string' ? ts : ts ? new Date(ts).toISOString() : new Date().toISOString();
}

function extractStoragePathFromPublicUrl(publicUrl: string | null | undefined, bucket: string): string | null {
  if (!publicUrl || !publicUrl.includes(`/storage/v1/object/public/${bucket}/`)) {
    return null;
  }
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return publicUrl.slice(idx + marker.length).split('?')[0] || null;
}

export async function deleteUserAccountAndData(params: {
  userId: string;
  firebaseUid: string;
  decodedToken: DecodedIdToken;
  confirmPhrase: unknown;
  ipAddress?: string;
  requestId?: string;
}): Promise<{ ok: true; deletedAt: string }> {
  if (params.confirmPhrase !== 'DELETE MY ACCOUNT') {
    throw new AuthSyncError(
      'Confirmation phrase must match "DELETE MY ACCOUNT" exactly.',
      400,
      'CONFIRMATION_REQUIRED'
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const authTime = typeof params.decodedToken.auth_time === 'number' ? params.decodedToken.auth_time : 0;
  if (!authTime || nowSec - authTime > RECENT_REAUTH_WINDOW_SECONDS) {
    throw new AuthSyncError(
      'Please re-authenticate your session before permanently deleting your account.',
      403,
      'REAUTH_REQUIRED'
    );
  }

  if (!getPool()) {
    throw new AuthSyncError('Database connection unavailable.', 503, 'DB_UNAVAILABLE');
  }

  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  const bucket = getStorageBucketName();
  let avatarStoragePath: string | null = null;
  let formerRole = 'customer';

  const deletedAt = await withTransaction(async (client) => {
    const userRes = await client.query<{
      id: string;
      role: string;
      avatar_url: string | null;
      account_status: string;
    }>(
      `SELECT id, role, avatar_url, account_status
       FROM public.users
       WHERE id = $1
       FOR UPDATE`,
      [params.userId]
    );

    const row = userRes.rows[0];
    if (!row || row.account_status === 'deleted') {
      throw new AuthSyncError('Account is already deleted or unavailable.', 404, 'USER_NOT_FOUND');
    }
    formerRole = row.role || 'customer';
    avatarStoragePath = extractStoragePathFromPublicUrl(row.avatar_url, bucket);

    // Block deletion if user owns active upcoming confirmed/pending stays that haven't completed
    const activeHostedRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM public.bookings
       WHERE owner_id = $1
         AND booking_status IN ('confirmed', 'payment_pending')
         AND check_out >= CURRENT_DATE`,
      [params.userId]
    );
    if (Number(activeHostedRes.rows[0]?.cnt || 0) > 0) {
      throw new AuthSyncError(
        'Cannot delete owner account while upcoming confirmed guest stays are active. Please resolve or cancel active stays first.',
        409,
        'ACTIVE_STAYS_BLOCK_DELETION'
      );
    }

    // Cancel any open unpaid holds/requests created by this user as a customer and release holds
    await client.query(
      `UPDATE public.inventory_holds
       SET hold_status = 'released'
       WHERE booking_id IN (
         SELECT id FROM public.bookings
         WHERE customer_id = $1
           AND booking_status IN ('pending', 'requested', 'awaiting_owner', 'accepted', 'payment_pending')
       )
         AND hold_status = 'active'`,
      [params.userId]
    );

    await client.query(
      `UPDATE public.bookings
       SET booking_status = 'cancelled',
           cancellation_reason = 'Customer account deleted',
           hold_expires_at = NULL,
           updated_at = NOW()
       WHERE customer_id = $1
         AND booking_status IN ('pending', 'requested', 'awaiting_owner', 'accepted', 'payment_pending')`,
      [params.userId]
    );

    // Unpublish any properties owned by the deleted user so they disappear from search
    await client.query(
      `UPDATE public.properties
       SET listing_status = 'unpublished',
           updated_at = NOW()
       WHERE owner_id = $1 AND listing_status = 'published'`,
      [params.userId]
    );

    // Delete personal non-financial artifacts (note schema uses customer_id on favorites & saved_searches)
    await client.query(`DELETE FROM public.favorites WHERE customer_id = $1`, [params.userId]);
    await client.query(`DELETE FROM public.saved_searches WHERE customer_id = $1`, [params.userId]);
    await client.query(`DELETE FROM public.notifications WHERE user_id = $1`, [params.userId]);
    await client.query(
      `UPDATE public.admin_users SET is_active = false WHERE user_id = $1`,
      [params.userId]
    ).catch(() => {});

    // Anonymize PII & revoke all tokens immediately while preserving booking/payment audit FK integrity
    const anonymizeRes = await client.query<{ deleted_at: string }>(
      `UPDATE public.users
       SET firebase_uid = $1,
           email = $2,
           full_name = 'Deleted User',
           phone = NULL,
           avatar_url = NULL,
           account_status = 'deleted',
           tokens_revoked_before = NOW(),
           deleted_at = NOW(),
           updated_at = NOW()
       WHERE id = $3
       RETURNING deleted_at`,
      [`deleted:${params.userId}`, `deleted-${params.userId}@redacted.stayfinder.local`, params.userId]
    );

    await logAdminAuditTx(client, {
      adminUserId: null,
      adminEmail: 'self-service',
      action: 'account.self_deleted',
      entityType: 'user',
      entityId: params.userId,
      previousState: { role: formerRole, accountStatus: row.account_status },
      newState: { accountStatus: 'deleted', anonymized: true },
      reason: 'User executed verified self-service account deletion',
      ipAddress: params.ipAddress,
    }).catch(() => {});

    return anonymizeRes.rows[0]?.deleted_at
      ? new Date(anonymizeRes.rows[0].deleted_at).toISOString()
      : new Date().toISOString();
  });

  // Best-effort cleanup of avatar in Supabase Storage
  if (avatarStoragePath) {
    const sb = getSupabaseAdminClient();
    if (sb) {
      await sb.storage.from(bucket).remove([avatarStoragePath]).catch(() => {});
    }
  }

  // Revoke Firebase refresh tokens and attempt auth user deletion cleanly
  await adminAuth.revokeRefreshTokens(params.firebaseUid).catch(() => {});
  await adminAuth.deleteUser(params.firebaseUid).catch(() => {});

  await recordSecurityEvent({
    severity: 'info',
    category: 'account_abuse',
    eventType: 'ACCOUNT_SELF_DELETED',
    title: 'User completed self-service account deletion',
    description: `User ${params.userId} (${formerRole}) anonymized PII and cancelled unpaid holds.`,
    userId: params.userId,
    targetEntityType: 'user',
    targetEntityId: params.userId,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
  });

  return { ok: true, deletedAt };
}
