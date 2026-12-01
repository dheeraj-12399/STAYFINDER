import type { DecodedIdToken } from 'firebase-admin/auth';
import { getPool, getSupabaseAdminClient, query } from '../db.ts';
import type { UserProfile, UserRole } from '../../src/types/stayfinder.ts';
import { ensureProductionSchema } from './productionSchema.ts';
import { ensureSecurityAndAnalyticsSchema } from './securitySchema.ts';

export type DbUserRole = 'customer' | 'owner' | 'admin';
export type DbAccountStatus = 'active' | 'suspended' | 'deleted';

export interface SupabaseUserRow {
  id: string;
  firebase_uid: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  role: DbUserRole;
  account_status: DbAccountStatus;
  email_verified: boolean;
  suspended_reason?: string | null;
  onboarding_completed_at?: string | null;
  privacy_accepted_at?: string | null;
  terms_accepted_at?: string | null;
  tokens_revoked_before?: string | Date | null;
  last_login_at?: string | Date | null;
  mfa_enrolled_at?: string | Date | null;
  created_at: string;
  updated_at: string;
}

export interface AdminMembership {
  userId: string;
  isActive: boolean;
  isSuperAdmin: boolean;
}

export class AuthSyncError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function buildInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
  return initials || 'SF';
}

export function inferAuthProvider(decoded: DecodedIdToken): 'google' | 'email' {
  const provider = decoded.firebase?.sign_in_provider;
  return provider === 'google.com' ? 'google' : 'email';
}

function toIsoOrNull(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

export function toPublicUserProfile(
  row: SupabaseUserRow,
  authProvider: 'google' | 'email' = 'email',
  adminMembership?: AdminMembership | null,
  decoded?: DecodedIdToken | null
): UserProfile {
  const isAdmin = Boolean(adminMembership?.isActive) && row.account_status === 'active';
  const isSuperAdmin = isAdmin && Boolean(adminMembership?.isSuperAdmin);
  const signInSecondFactor = decoded?.firebase?.sign_in_second_factor || null;
  return {
    id: row.id,
    firebaseUid: row.firebase_uid,
    name: row.full_name,
    email: row.email,
    phone: row.phone || '',
    role: row.role as UserRole,
    authProvider,
    avatarInitials: buildInitials(row.full_name),
    avatarUrl: row.avatar_url || undefined,
    accountStatus: row.account_status,
    emailVerified: row.email_verified,
    isAdmin,
    isSuperAdmin,
    mfaEnrolled: Boolean(row.mfa_enrolled_at || signInSecondFactor),
    sessionMfaVerified: Boolean(signInSecondFactor),
    suspendedReason: row.suspended_reason ?? null,
    onboardingCompletedAt: toIsoOrNull(row.onboarding_completed_at),
    privacyAcceptedAt: toIsoOrNull(row.privacy_accepted_at),
    termsAcceptedAt: toIsoOrNull(row.terms_accepted_at),
    city: 'Visakhapatnam',
    createdAt:
      typeof row.created_at === 'string'
        ? row.created_at
        : new Date(row.created_at).toISOString(),
    updatedAt:
      typeof row.updated_at === 'string'
        ? row.updated_at
        : new Date(row.updated_at).toISOString(),
  };
}

export async function getAdminMembershipByUserId(
  userId: string
): Promise<AdminMembership | null> {
  if (!userId) return null;
  try {
    if (getPool()) {
      const res = await query<{
        user_id: string;
        is_active: boolean;
        is_super_admin: boolean;
      }>(
        `SELECT user_id, is_active, is_super_admin
         FROM public.admin_users
         WHERE user_id = $1
         LIMIT 1`,
        [userId]
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        userId: row.user_id,
        isActive: Boolean(row.is_active),
        isSuperAdmin: Boolean(row.is_super_admin),
      };
    }

    const sb = getSupabaseAdminClient();
    if (!sb) return null;
    const { data, error } = await sb
      .schema('public')
      .from('admin_users')
      .select('user_id, is_active, is_super_admin')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return {
      userId: String((data as { user_id: string }).user_id),
      isActive: Boolean((data as { is_active: boolean }).is_active),
      isSuperAdmin: Boolean((data as { is_super_admin: boolean }).is_super_admin),
    };
  } catch {
    return null;
  }
}

const USER_SELECT_COLS =
  'id, firebase_uid, email, full_name, avatar_url, phone, role, account_status, email_verified, suspended_reason, onboarding_completed_at, privacy_accepted_at, terms_accepted_at, tokens_revoked_before, last_login_at, mfa_enrolled_at, created_at, updated_at';

export async function findUserByFirebaseUid(firebaseUid: string): Promise<SupabaseUserRow | null> {
  await ensureProductionSchema().catch(() => {});
  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  if (getPool()) {
    const res = await query<SupabaseUserRow>(
      `SELECT ${USER_SELECT_COLS}
       FROM public.users
       WHERE firebase_uid = $1
       LIMIT 1`,
      [firebaseUid]
    );
    return res.rows[0] || null;
  }

  const sb = getSupabaseAdminClient();
  if (!sb) throw new Error('Supabase database connection is not configured.');
  const { data, error } = await sb
    .schema('public')
    .from('users')
    .select(USER_SELECT_COLS)
    .eq('firebase_uid', firebaseUid)
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as SupabaseUserRow | null) || null;
}

export async function findUserByEmail(email: string): Promise<SupabaseUserRow | null> {
  await ensureProductionSchema().catch(() => {});
  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  const normalized = email.trim().toLowerCase();
  if (getPool()) {
    const res = await query<SupabaseUserRow>(
      `SELECT ${USER_SELECT_COLS}
       FROM public.users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [normalized]
    );
    return res.rows[0] || null;
  }

  const sb = getSupabaseAdminClient();
  if (!sb) throw new Error('Supabase database connection is not configured.');
  const { data, error } = await sb
    .schema('public')
    .from('users')
    .select(USER_SELECT_COLS)
    .ilike('email', normalized)
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as SupabaseUserRow | null) || null;
}

export async function markCurrentUserMfaEnrolled(userId: string): Promise<void> {
  if (!getPool()) return;
  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  await query(
    `UPDATE public.users
     SET mfa_enrolled_at = COALESCE(mfa_enrolled_at, NOW()),
         updated_at = NOW()
     WHERE id = $1`,
    [userId]
  );
}

export async function syncFirebaseUserInSupabase(params: {
  decoded: DecodedIdToken;
  fullName?: string;
  phone?: string;
  requestedRole?: string;
  acceptedLegalTerms?: boolean;
  clientIp?: string;
}): Promise<SupabaseUserRow> {
  await ensureProductionSchema().catch(() => {});
  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  const { decoded, fullName, phone, requestedRole, acceptedLegalTerms, clientIp } = params;
  const email = decoded.email?.trim().toLowerCase();
  if (!email) {
    throw new AuthSyncError(
      'Authenticated Firebase account must include a valid email address.',
      400,
      'EMAIL_REQUIRED'
    );
  }

  if (requestedRole === 'admin') {
    throw new AuthSyncError(
      'Administrator role cannot be assigned through registration or sign-in requests.',
      403,
      'ADMIN_SELF_ASSIGN_FORBIDDEN'
    );
  }

  const cleanFullName = (
    (typeof fullName === 'string' && fullName.trim()) ||
    (typeof decoded.name === 'string' && decoded.name.trim()) ||
    email.split('@')[0] ||
    'StayFinder User'
  ).slice(0, 120);

  const rawPhone =
    (typeof phone === 'string' && phone.trim()) ||
    (typeof decoded.phone_number === 'string' && decoded.phone_number.trim()) ||
    '';
  const cleanPhone = rawPhone ? rawPhone.slice(0, 32) : null;

  const cleanAvatar =
    typeof decoded.picture === 'string' && decoded.picture.trim()
      ? decoded.picture.trim().slice(0, 500)
      : null;

  const tokenEmailVerified = Boolean(decoded.email_verified);
  const legalAcceptedIso = acceptedLegalTerms ? new Date().toISOString() : null;
  const authProvider = inferAuthProvider(decoded);
  const hasMfaNow = Boolean(decoded.firebase?.sign_in_second_factor);

  // 1. Primary lookup by firebase_uid
  const existing = await findUserByFirebaseUid(decoded.uid);

  // 2. Safe fallback lookup by email only when Firebase email is verified
  if (!existing && tokenEmailVerified) {
    const byEmail = await findUserByEmail(email);
    if (byEmail) {
      if (byEmail.account_status !== 'active') {
        return byEmail;
      }
      if (getPool()) {
        const linked = await query<SupabaseUserRow>(
          `UPDATE public.users
           SET firebase_uid = $1,
               email_verified = (email_verified OR $2),
               avatar_url = COALESCE(avatar_url, $3),
               privacy_accepted_at = COALESCE(privacy_accepted_at, $4::timestamptz),
               terms_accepted_at = COALESCE(terms_accepted_at, $4::timestamptz),
               last_login_at = NOW(),
               last_login_ip = COALESCE($5, last_login_ip),
               last_login_provider = $6,
               mfa_enrolled_at = CASE WHEN $7 THEN COALESCE(mfa_enrolled_at, NOW()) ELSE mfa_enrolled_at END,
               updated_at = NOW()
           WHERE id = $8
           RETURNING ${USER_SELECT_COLS}`,
          [
            decoded.uid,
            tokenEmailVerified,
            cleanAvatar,
            legalAcceptedIso,
            clientIp || null,
            authProvider,
            hasMfaNow,
            byEmail.id,
          ]
        );
        return linked.rows[0];
      }
      const sb = getSupabaseAdminClient()!;
      const { data, error } = await sb
        .schema('public')
        .from('users')
        .update({
          firebase_uid: decoded.uid,
          email_verified: byEmail.email_verified || tokenEmailVerified,
          avatar_url: byEmail.avatar_url || cleanAvatar,
          updated_at: new Date().toISOString(),
        })
        .eq('id', byEmail.id)
        .select(USER_SELECT_COLS)
        .single();
      if (error) throw new Error(error.message);
      return data as SupabaseUserRow;
    }
  }

  // 3. Existing record: never overwrite trusted DB role or account_status
  if (existing) {
    if (existing.account_status !== 'active') {
      return existing;
    }

    const nextEmailVerified = existing.email_verified || tokenEmailVerified;
    const nextAvatar = existing.avatar_url || cleanAvatar;
    const nextFullName =
      existing.full_name && existing.full_name.trim() ? existing.full_name : cleanFullName;
    const nextPhone = existing.phone || cleanPhone;

    if (getPool()) {
      const updated = await query<SupabaseUserRow>(
        `UPDATE public.users
         SET email_verified = $1,
             avatar_url = COALESCE($2, avatar_url),
             full_name = $3,
             phone = COALESCE($4, phone),
             privacy_accepted_at = COALESCE(privacy_accepted_at, $5::timestamptz),
             terms_accepted_at = COALESCE(terms_accepted_at, $5::timestamptz),
             last_login_at = NOW(),
             last_login_ip = COALESCE($6, last_login_ip),
             last_login_provider = $7,
             mfa_enrolled_at = CASE WHEN $8 THEN COALESCE(mfa_enrolled_at, NOW()) ELSE mfa_enrolled_at END,
             updated_at = NOW()
         WHERE id = $9
         RETURNING ${USER_SELECT_COLS}`,
        [
          nextEmailVerified,
          nextAvatar,
          nextFullName,
          nextPhone,
          legalAcceptedIso,
          clientIp || null,
          authProvider,
          hasMfaNow,
          existing.id,
        ]
      );
      return updated.rows[0];
    }

    const sb = getSupabaseAdminClient()!;
    const { data, error } = await sb
      .schema('public')
      .from('users')
      .update({
        email_verified: nextEmailVerified,
        avatar_url: nextAvatar,
        full_name: nextFullName,
        phone: nextPhone,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .select(USER_SELECT_COLS)
      .single();
    if (error) throw new Error(error.message);
    return data as SupabaseUserRow;
  }

  // 4. New registration: allow only 'customer' or 'owner'
  const assignedRole: 'customer' | 'owner' = requestedRole === 'owner' ? 'owner' : 'customer';

  if (getPool()) {
    const inserted = await query<SupabaseUserRow>(
      `INSERT INTO public.users (
         firebase_uid, email, full_name, avatar_url, phone, role, account_status, email_verified,
         privacy_accepted_at, terms_accepted_at, last_login_at, last_login_ip, last_login_provider
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8::timestamptz, $8::timestamptz, NOW(), $9, $10)
       ON CONFLICT (firebase_uid) DO UPDATE
       SET email_verified = (public.users.email_verified OR EXCLUDED.email_verified),
           last_login_at = NOW(),
           updated_at = NOW()
       RETURNING ${USER_SELECT_COLS}`,
      [
        decoded.uid,
        email,
        cleanFullName,
        cleanAvatar,
        cleanPhone,
        assignedRole,
        tokenEmailVerified,
        legalAcceptedIso,
        clientIp || null,
        authProvider,
      ]
    );
    return inserted.rows[0];
  }

  const sb = getSupabaseAdminClient();
  if (!sb) throw new Error('Supabase database connection is not configured.');
  const { data, error } = await sb
    .schema('public')
    .from('users')
    .insert({
      firebase_uid: decoded.uid,
      email,
      full_name: cleanFullName,
      avatar_url: cleanAvatar,
      phone: cleanPhone,
      role: assignedRole,
      account_status: 'active',
      email_verified: tokenEmailVerified,
      privacy_accepted_at: legalAcceptedIso,
      terms_accepted_at: legalAcceptedIso,
    })
    .select(USER_SELECT_COLS)
    .single();

  if (error) throw new Error(error.message);
  return data as SupabaseUserRow;
}

export async function updateUserProfileInSupabase(
  userId: string,
  fullName: string,
  phone: string,
  avatarUrl?: string | null
): Promise<SupabaseUserRow> {
  await ensureProductionSchema().catch(() => {});
  await ensureSecurityAndAnalyticsSchema().catch(() => {});
  const cleanName = fullName.trim().slice(0, 120);
  const cleanPhone = phone.trim().slice(0, 32);
  if (cleanName.length < 2) {
    throw new AuthSyncError('Full name must be at least 2 characters.', 400, 'INVALID_NAME');
  }

  let cleanAvatarUrl: string | undefined;
  if (avatarUrl !== undefined) {
    if (avatarUrl === null || avatarUrl === '') {
      cleanAvatarUrl = '';
    } else {
      const trimmed = avatarUrl.trim().slice(0, 1000);
      if (!/^https:\/\/.+|^\/.+/.test(trimmed)) {
        throw new AuthSyncError('Avatar URL must be a valid https URL or app path.', 400, 'INVALID_AVATAR');
      }
      cleanAvatarUrl = trimmed;
    }
  }

  if (getPool()) {
    const res =
      cleanAvatarUrl !== undefined
        ? await query<SupabaseUserRow>(
            `UPDATE public.users
             SET full_name = $1,
                 phone = $2,
                 avatar_url = $3,
                 updated_at = NOW()
             WHERE id = $4
             RETURNING ${USER_SELECT_COLS}`,
            [cleanName, cleanPhone || null, cleanAvatarUrl || null, userId]
          )
        : await query<SupabaseUserRow>(
            `UPDATE public.users
             SET full_name = $1,
                 phone = $2,
                 updated_at = NOW()
             WHERE id = $3
             RETURNING ${USER_SELECT_COLS}`,
            [cleanName, cleanPhone || null, userId]
          );
    if (!res.rows[0]) {
      throw new AuthSyncError('User record not found.', 404, 'USER_NOT_FOUND');
    }
    return res.rows[0];
  }

  const sb = getSupabaseAdminClient();
  if (!sb) throw new Error('Supabase database connection is not configured.');
  const updatePayload: Record<string, unknown> = {
    full_name: cleanName,
    phone: cleanPhone || null,
    updated_at: new Date().toISOString(),
  };
  if (cleanAvatarUrl !== undefined) {
    updatePayload.avatar_url = cleanAvatarUrl || null;
  }

  const { data, error } = await sb
    .schema('public')
    .from('users')
    .update(updatePayload)
    .eq('id', userId)
    .select(USER_SELECT_COLS)
    .single();
  if (error || !data) {
    throw new AuthSyncError('Unable to update user profile.', 400, 'UPDATE_FAILED');
  }
  return data as SupabaseUserRow;
}
