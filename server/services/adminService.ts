import crypto from 'crypto';
import { query, withTransaction } from '../db.ts';
import { adminAuth } from '../firebaseAdmin.ts';
import { ensurePhase5Schema } from './adminSchema.ts';
import { invalidateAdminAnalyticsCache } from './adminAnalytics.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import { recordSecurityEvent } from './securityCenter.ts';
import {
  MarketplaceError,
  expireStaleHoldsAndPendingPayments,
  insertNotificationTx,
  isValidUuid,
  resolveStorageImageUrl,
  type NeighborhoodOption,
  type PropertyCategoryOption,
} from './marketplace.ts';
import type {
  AdminBookingDetail,
  AdminBookingListItem,
  AdminBootstrapStatus,
  AdminOverviewData,
  AdminPaymentItem,
  AdminTeamMember,
  AdminUserDetail,
  AdminUserListItem,
  PaginatedResult,
  PlatformSettingsMap,
} from '../../src/types/admin.ts';
import type { BookingStatus, OwnerListingStatus, OwnerVerificationStatus } from '../../src/types/stayfinder.ts';

const BOOTSTRAP_ADVISORY_LOCK = 9845123;

function toIso(val: string | Date | null | undefined): string {
  if (!val) return new Date().toISOString();
  return val instanceof Date ? val.toISOString() : String(val);
}

function toIsoOrNull(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

function toDateOnly(val: string | Date): string {
  if (val instanceof Date) return val.toISOString().split('T')[0];
  return String(val).split('T')[0];
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// --- BOOTSTRAP & ADMIN ALLOWLIST MANAGEMENT ---

export async function getAdminBootstrapStatus(
  userId?: string
): Promise<AdminBootstrapStatus> {
  await ensurePhase5Schema();
  const countRes = await query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public.admin_users`);
  const totalAdmins = Number(countRes.rows[0]?.cnt || 0);
  const configuredSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim() || '';

  let isCurrentUserAdmin = false;
  let isCurrentUserSuperAdmin = false;
  if (userId && isValidUuid(userId)) {
    const meRes = await query<{ is_active: boolean; is_super_admin: boolean }>(
      `SELECT is_active, is_super_admin FROM public.admin_users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    if (meRes.rows[0]?.is_active) {
      isCurrentUserAdmin = true;
      isCurrentUserSuperAdmin = Boolean(meRes.rows[0].is_super_admin);
    }
  }

  return {
    initialized: totalAdmins > 0,
    canBootstrap: totalAdmins === 0,
    hasConfiguredSecret: configuredSecret.length >= 12,
    isCurrentUserAdmin,
    isCurrentUserSuperAdmin,
  };
}

export async function maybeAutoBootstrapInitialAdmin(input: {
  userId: string;
  email: string;
  emailVerified: boolean;
  ipAddress?: string;
}): Promise<boolean> {
  const initialEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  if (!initialEmail || !input.emailVerified) return false;
  if (input.email.trim().toLowerCase() !== initialEmail) return false;

  await ensurePhase5Schema();
  return withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [BOOTSTRAP_ADVISORY_LOCK]);
    const cntRes = await client.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public.admin_users`);
    if (Number(cntRes.rows[0]?.cnt || 0) > 0) {
      return false;
    }
    await client.query(
      `INSERT INTO public.admin_users (user_id, is_active, is_super_admin, notes, created_by)
       VALUES ($1, true, true, 'Enrolled via INITIAL_ADMIN_EMAIL on first verified sign-in', $1)`,
      [input.userId]
    );
    await logAdminAuditTx(client, {
      adminUserId: input.userId,
      adminEmail: input.email,
      action: 'admin.auto_bootstrap',
      entityType: 'admin_user',
      entityId: input.userId,
      newState: { isActive: true, isSuperAdmin: true },
      reason: 'Initial super admin auto-enrolled via server INITIAL_ADMIN_EMAIL',
      ipAddress: input.ipAddress,
    });
    return true;
  });
}

export async function claimInitialAdminBootstrap(input: {
  userId: string;
  userEmail: string;
  emailVerified: boolean;
  secret: string;
  ipAddress?: string;
}): Promise<AdminBootstrapStatus> {
  await ensurePhase5Schema();

  await withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [BOOTSTRAP_ADVISORY_LOCK]);
    const cntRes = await client.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public.admin_users`);
    if (Number(cntRes.rows[0]?.cnt || 0) > 0) {
      throw new MarketplaceError(
        'Platform administrator access has already been initialized and bootstrap is permanently locked.',
        403,
        'ADMIN_ALREADY_INITIALIZED'
      );
    }

    const configuredSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim() || '';
    if (configuredSecret.length < 12) {
      throw new MarketplaceError(
        'Server bootstrap secret (ADMIN_BOOTSTRAP_SECRET, min 12 chars) is not configured.',
        503,
        'BOOTSTRAP_NOT_CONFIGURED'
      );
    }
    if (!input.emailVerified) {
      throw new MarketplaceError(
        'A verified email address is required to claim initial administrator access.',
        403,
        'EMAIL_VERIFICATION_REQUIRED'
      );
    }
    if (!input.secret || !timingSafeSecretEqual(input.secret.trim(), configuredSecret)) {
      throw new MarketplaceError('Invalid administrator bootstrap secret.', 403, 'INVALID_BOOTSTRAP_SECRET');
    }

    await client.query(
      `INSERT INTO public.admin_users (user_id, is_active, is_super_admin, notes, created_by)
       VALUES ($1, true, true, 'Initial platform super admin claimed via ADMIN_BOOTSTRAP_SECRET', $1)`,
      [input.userId]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.userId,
      adminEmail: input.userEmail,
      action: 'admin.bootstrap_claimed',
      entityType: 'admin_user',
      entityId: input.userId,
      newState: { isActive: true, isSuperAdmin: true },
      reason: 'Initial super admin claimed one-time bootstrap',
      ipAddress: input.ipAddress,
    });
  });

  return getAdminBootstrapStatus(input.userId);
}

export async function listAdminTeam(): Promise<AdminTeamMember[]> {
  await ensurePhase5Schema();
  const res = await query<{
    user_id: string;
    email: string;
    full_name: string;
    is_active: boolean;
    is_super_admin: boolean;
    notes: string | null;
    created_at: string | Date;
  }>(
    `SELECT a.user_id, u.email, u.full_name, a.is_active, a.is_super_admin, a.notes, a.created_at
     FROM public.admin_users a
     JOIN public.users u ON u.id = a.user_id
     ORDER BY a.is_super_admin DESC, a.created_at ASC`
  );
  return res.rows.map((r) => ({
    userId: r.user_id,
    email: r.email,
    fullName: r.full_name,
    isActive: Boolean(r.is_active),
    isSuperAdmin: Boolean(r.is_super_admin),
    notes: r.notes,
    createdAt: toIso(r.created_at),
  }));
}

export async function grantAdminAccess(input: {
  actorAdminId: string;
  actorEmail: string;
  targetEmail: string;
  isSuperAdmin?: boolean;
  notes?: string;
  ipAddress?: string;
}): Promise<AdminTeamMember> {
  await ensurePhase5Schema();
  const normalizedEmail = input.targetEmail.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new MarketplaceError('Target user email is required.', 400, 'EMAIL_REQUIRED');
  }

  return withTransaction(async (client) => {
    const uRes = await client.query<{
      id: string;
      email: string;
      full_name: string;
      account_status: string;
      email_verified: boolean;
    }>(
      `SELECT id, email, full_name, account_status, email_verified
       FROM public.users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [normalizedEmail]
    );
    if (uRes.rows.length === 0) {
      throw new MarketplaceError(
        'No registered StayFinder user found with that email. They must sign in at least once first.',
        404,
        'USER_NOT_FOUND'
      );
    }
    const target = uRes.rows[0];
    if (target.account_status !== 'active') {
      throw new MarketplaceError('Cannot grant admin access to a suspended or deleted user.', 400, 'USER_INACTIVE');
    }

    const cleanNotes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 300) : null;
    const isSuper = Boolean(input.isSuperAdmin);

    const ins = await client.query<{
      user_id: string;
      is_active: boolean;
      is_super_admin: boolean;
      notes: string | null;
      created_at: string | Date;
    }>(
      `INSERT INTO public.admin_users (user_id, is_active, is_super_admin, notes, created_by)
       VALUES ($1, true, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
       SET is_active = true,
           is_super_admin = EXCLUDED.is_super_admin,
           notes = COALESCE(EXCLUDED.notes, public.admin_users.notes),
           updated_at = NOW()
       RETURNING user_id, is_active, is_super_admin, notes, created_at`,
      [target.id, isSuper, cleanNotes, input.actorAdminId]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.actorAdminId,
      adminEmail: input.actorEmail,
      action: 'admin.team_grant',
      entityType: 'admin_user',
      entityId: target.id,
      newState: { email: target.email, isActive: true, isSuperAdmin: isSuper },
      reason: cleanNotes,
      ipAddress: input.ipAddress,
    });

    const r = ins.rows[0];
    return {
      userId: r.user_id,
      email: target.email,
      fullName: target.full_name,
      isActive: Boolean(r.is_active),
      isSuperAdmin: Boolean(r.is_super_admin),
      notes: r.notes,
      createdAt: toIso(r.created_at),
    };
  });
}

export async function updateAdminMembership(input: {
  actorAdminId: string;
  actorEmail: string;
  targetUserId: string;
  isActive?: boolean;
  isSuperAdmin?: boolean;
  ipAddress?: string;
}): Promise<AdminTeamMember> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.targetUserId)) {
    throw new MarketplaceError('Invalid admin user ID.', 400, 'INVALID_ID');
  }
  if (input.targetUserId === input.actorAdminId && input.isActive === false) {
    throw new MarketplaceError(
      'You cannot deactivate your own administrator account.',
      400,
      'SELF_DEMOTION_BLOCKED'
    );
  }

  return withTransaction(async (client) => {
    const curRes = await client.query<{
      user_id: string;
      is_active: boolean;
      is_super_admin: boolean;
      notes: string | null;
      created_at: string | Date;
      email: string;
      full_name: string;
    }>(
      `SELECT a.*, u.email, u.full_name
       FROM public.admin_users a
       JOIN public.users u ON u.id = a.user_id
       WHERE a.user_id = $1
       FOR UPDATE`,
      [input.targetUserId]
    );
    if (curRes.rows.length === 0) {
      throw new MarketplaceError('Admin team member not found.', 404, 'NOT_FOUND');
    }
    const cur = curRes.rows[0];
    const nextActive = typeof input.isActive === 'boolean' ? input.isActive : cur.is_active;
    const nextSuper =
      typeof input.isSuperAdmin === 'boolean' ? input.isSuperAdmin : cur.is_super_admin;

    if (!nextActive && cur.is_super_admin) {
      const superCnt = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.admin_users WHERE is_active = true AND is_super_admin = true AND user_id <> $1`,
        [cur.user_id]
      );
      if (Number(superCnt.rows[0]?.cnt || 0) === 0) {
        throw new MarketplaceError(
          'At least one active super administrator must remain on the platform.',
          400,
          'LAST_SUPER_ADMIN'
        );
      }
    }

    await client.query(
      `UPDATE public.admin_users
       SET is_active = $1, is_super_admin = $2, updated_at = NOW()
       WHERE user_id = $3`,
      [nextActive, nextSuper, cur.user_id]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.actorAdminId,
      adminEmail: input.actorEmail,
      action: 'admin.team_update',
      entityType: 'admin_user',
      entityId: cur.user_id,
      previousState: { isActive: cur.is_active, isSuperAdmin: cur.is_super_admin },
      newState: { isActive: nextActive, isSuperAdmin: nextSuper },
      ipAddress: input.ipAddress,
    });

    return {
      userId: cur.user_id,
      email: cur.email,
      fullName: cur.full_name,
      isActive: nextActive,
      isSuperAdmin: nextSuper,
      notes: cur.notes,
      createdAt: toIso(cur.created_at),
    };
  });
}

// --- OVERVIEW ANALYTICS ---

export async function getAdminOverviewData(filters?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<AdminOverviewData> {
  await ensurePhase5Schema();
  await expireStaleHoldsAndPendingPayments();

  const validFrom =
    filters?.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom) ? filters.dateFrom : null;
  const validTo =
    filters?.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo) ? filters.dateTo : null;

  const bookingDateParams: unknown[] = [];
  const bookingDateConds: string[] = [];
  if (validFrom) {
    bookingDateParams.push(validFrom);
    bookingDateConds.push(`b.created_at >= $${bookingDateParams.length}::date`);
  }
  if (validTo) {
    bookingDateParams.push(validTo);
    bookingDateConds.push(`b.created_at < ($${bookingDateParams.length}::date + interval '1 day')`);
  }
  const bookingWhere = bookingDateConds.length > 0 ? `WHERE ${bookingDateConds.join(' AND ')}` : '';

  const [
    userCountsRes,
    propCountsRes,
    bookingStatsRes,
    paymentStatsRes,
    reviewStatsRes,
    ticketStatsRes,
    seriesRes,
    statusDistRes,
    hoodDistRes,
    catDistRes,
    recentModRes,
    recentBookingsRes,
  ] = await Promise.all([
    query<{
      total_users: number;
      total_customers: number;
      total_owners: number;
      suspended_users: number;
    }>(`
      SELECT
        COUNT(*)::int AS total_users,
        COUNT(*) FILTER (WHERE role = 'customer')::int AS total_customers,
        COUNT(*) FILTER (WHERE role = 'owner')::int AS total_owners,
        COUNT(*) FILTER (WHERE account_status = 'suspended')::int AS suspended_users
      FROM public.users
      WHERE account_status <> 'deleted'
    `),
    query<{
      total_properties: number;
      published_properties: number;
      pending_verification: number;
      suspended_properties: number;
      rejected_properties: number;
    }>(`
      SELECT
        COUNT(*)::int AS total_properties,
        COUNT(*) FILTER (WHERE listing_status = 'published' AND verification_status = 'verified')::int AS published_properties,
        COUNT(*) FILTER (WHERE verification_status = 'pending' AND listing_status <> 'draft')::int AS pending_verification,
        COUNT(*) FILTER (WHERE listing_status = 'suspended')::int AS suspended_properties,
        COUNT(*) FILTER (WHERE verification_status = 'rejected')::int AS rejected_properties
      FROM public.properties
    `),
    query<{
      total_bookings: number;
      confirmed_bookings: number;
      pending_bookings: number;
      cancelled_bookings: number;
      completed_bookings: number;
      gross_booking_value: string | number;
    }>(
      `SELECT
         COUNT(*)::int AS total_bookings,
         COUNT(*) FILTER (WHERE b.booking_status = 'confirmed')::int AS confirmed_bookings,
         COUNT(*) FILTER (WHERE b.booking_status IN ('pending', 'payment_pending'))::int AS pending_bookings,
         COUNT(*) FILTER (WHERE b.booking_status = 'cancelled')::int AS cancelled_bookings,
         COUNT(*) FILTER (WHERE b.booking_status = 'completed')::int AS completed_bookings,
         COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gross_booking_value
       FROM public.bookings b
       ${bookingWhere}`,
      bookingDateParams
    ),
    query<{ total_revenue: string | number; refunded_amount: string | number }>(
      `SELECT
         COALESCE(SUM(pay.amount) FILTER (WHERE pay.payment_status = 'successful'), 0) AS total_revenue,
         COALESCE(SUM(pay.refund_amount), 0) AS refunded_amount
       FROM public.payments pay
       ${validFrom || validTo ? `JOIN public.bookings b ON b.id = pay.booking_id ${bookingWhere}` : ''}`,
      bookingDateParams
    ),
    query<{ total_reviews: number; hidden_reviews: number }>(`
      SELECT
        COUNT(*)::int AS total_reviews,
        COUNT(*) FILTER (WHERE COALESCE(is_hidden, false) = true)::int AS hidden_reviews
      FROM public.reviews
    `),
    query<{ open_tickets: number }>(`
      SELECT COUNT(*)::int AS open_tickets
      FROM public.support_tickets
      WHERE status IN ('open', 'in_progress')
    `),
    query<{ period: string; revenue: string | number; bookings: number }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', b.created_at), 'Mon YY') AS period,
         DATE_TRUNC('month', b.created_at) AS sort_key,
         COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue,
         COUNT(*)::int AS bookings
       FROM public.bookings b
       ${bookingWhere}
       GROUP BY DATE_TRUNC('month', b.created_at)
       ORDER BY sort_key ASC
       LIMIT 12`,
      bookingDateParams
    ),
    query<{ label: string; count: number; revenue: string | number }>(
      `SELECT
         b.booking_status AS label,
         COUNT(*)::int AS count,
         COALESCE(SUM(b.total_amount), 0) AS revenue
       FROM public.bookings b
       ${bookingWhere}
       GROUP BY b.booking_status
       ORDER BY count DESC`,
      bookingDateParams
    ),
    query<{ label: string; count: number }>(`
      SELECT neighborhood AS label, COUNT(*)::int AS count
      FROM public.properties
      GROUP BY neighborhood
      ORDER BY count DESC
      LIMIT 10
    `),
    query<{ label: string; count: number }>(`
      SELECT COALESCE(pc.name, p.property_type, 'Rooms') AS label, COUNT(*)::int AS count
      FROM public.properties p
      LEFT JOIN public.property_categories pc ON pc.id = p.category_id
      GROUP BY COALESCE(pc.name, p.property_type, 'Rooms')
      ORDER BY count DESC
      LIMIT 10
    `),
    query<{
      id: string;
      property_id: string;
      property_name: string;
      action: string;
      reason: string | null;
      admin_name: string | null;
      created_at: string | Date;
    }>(`
      SELECT h.id, h.property_id, COALESCE(p.property_name, p.title) AS property_name,
             h.action, h.reason, u.full_name AS admin_name, h.created_at
      FROM public.property_moderation_history h
      JOIN public.properties p ON p.id = h.property_id
      LEFT JOIN public.users u ON u.id = h.admin_user_id
      ORDER BY h.created_at DESC
      LIMIT 8
    `),
    listAdminBookings({ page: 1, limit: 6 }),
  ]);

  const u = userCountsRes.rows[0];
  const p = propCountsRes.rows[0];
  const b = bookingStatsRes.rows[0];
  const pay = paymentStatsRes.rows[0];
  const rev = reviewStatsRes.rows[0];
  const tkt = ticketStatsRes.rows[0];

  return {
    metrics: {
      totalUsers: Number(u?.total_users || 0),
      totalCustomers: Number(u?.total_customers || 0),
      totalOwners: Number(u?.total_owners || 0),
      suspendedUsers: Number(u?.suspended_users || 0),
      totalProperties: Number(p?.total_properties || 0),
      publishedProperties: Number(p?.published_properties || 0),
      pendingVerificationProperties: Number(p?.pending_verification || 0),
      suspendedProperties: Number(p?.suspended_properties || 0),
      rejectedProperties: Number(p?.rejected_properties || 0),
      totalBookings: Number(b?.total_bookings || 0),
      confirmedBookings: Number(b?.confirmed_bookings || 0),
      pendingBookings: Number(b?.pending_bookings || 0),
      cancelledBookings: Number(b?.cancelled_bookings || 0),
      completedBookings: Number(b?.completed_bookings || 0),
      totalRevenue: Number(pay?.total_revenue || 0),
      grossBookingValue: Number(b?.gross_booking_value || 0),
      refundedAmount: Number(pay?.refunded_amount || 0),
      totalReviews: Number(rev?.total_reviews || 0),
      hiddenReviews: Number(rev?.hidden_reviews || 0),
      openSupportTickets: Number(tkt?.open_tickets || 0),
    },
    revenueSeries: seriesRes.rows.map((s) => ({
      period: s.period,
      revenue: Number(s.revenue || 0),
      bookings: Number(s.bookings || 0),
    })),
    bookingsByStatus: statusDistRes.rows.map((d) => ({
      label: d.label,
      count: Number(d.count || 0),
      revenue: Number(d.revenue || 0),
    })),
    propertiesByNeighborhood: hoodDistRes.rows.map((d) => ({
      label: d.label,
      count: Number(d.count || 0),
    })),
    propertiesByCategory: catDistRes.rows.map((d) => ({
      label: d.label,
      count: Number(d.count || 0),
    })),
    recentModeration: recentModRes.rows.map((m) => ({
      id: m.id,
      propertyId: m.property_id,
      propertyName: m.property_name,
      action: m.action,
      reason: m.reason,
      adminName: m.admin_name || 'Platform Admin',
      createdAt: toIso(m.created_at),
    })),
    recentBookings: recentBookingsRes.items,
  };
}

// --- USERS MANAGEMENT ---

export async function listAdminUsers(filters: {
  q?: string;
  role?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminUserListItem>> {
  await ensurePhase5Schema();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.role === 'admin') {
    conds.push(`COALESCE(a.is_active, false) = true`);
  } else if (filters.role === 'customer' || filters.role === 'owner') {
    conds.push(`u.role = ${addParam(filters.role)}`);
  }

  if (filters.status && filters.status !== 'all') {
    conds.push(`u.account_status = ${addParam(filters.status)}`);
  }

  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(`(u.full_name ILIKE ${idx} OR u.email ILIKE ${idx} OR COALESCE(u.phone, '') ILIKE ${idx})`);
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.users u
     LEFT JOIN public.admin_users a ON a.user_id = u.id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    avatar_url: string | null;
    role: 'customer' | 'owner' | 'admin';
    account_status: 'active' | 'suspended' | 'deleted';
    email_verified: boolean;
    is_admin: boolean;
    is_super_admin: boolean;
    suspended_reason: string | null;
    suspended_at: string | Date | null;
    properties_count: number;
    bookings_count: number;
    reviews_count: number;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT
       u.id, u.email, u.full_name, u.phone, u.avatar_url, u.role, u.account_status,
       u.email_verified, u.suspended_reason, u.suspended_at, u.created_at, u.updated_at,
       COALESCE(a.is_active, false) AS is_admin,
       COALESCE(a.is_super_admin, false) AS is_super_admin,
       COALESCE((SELECT COUNT(*)::int FROM public.properties p WHERE p.owner_id = u.id), 0) AS properties_count,
       COALESCE((SELECT COUNT(*)::int FROM public.bookings b WHERE b.customer_id = u.id), 0) AS bookings_count,
       COALESCE((SELECT COUNT(*)::int FROM public.reviews rv WHERE rv.customer_id = u.id), 0) AS reviews_count
     FROM public.users u
     LEFT JOIN public.admin_users a ON a.user_id = u.id
     ${whereSql}
     ORDER BY u.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((r) => ({
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      phone: r.phone,
      avatarUrl: r.avatar_url,
      role: r.role,
      accountStatus: r.account_status,
      emailVerified: Boolean(r.email_verified),
      isAdmin: Boolean(r.is_admin),
      isSuperAdmin: Boolean(r.is_super_admin),
      suspendedReason: r.suspended_reason,
      suspendedAt: toIsoOrNull(r.suspended_at),
      propertiesCount: Number(r.properties_count || 0),
      bookingsCount: Number(r.bookings_count || 0),
      reviewsCount: Number(r.reviews_count || 0),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function getAdminUserDetail(userId: string): Promise<AdminUserDetail | null> {
  await ensurePhase5Schema();
  if (!isValidUuid(userId)) return null;

  const userRes = await query<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    avatar_url: string | null;
    role: 'customer' | 'owner' | 'admin';
    account_status: 'active' | 'suspended' | 'deleted';
    email_verified: boolean;
    is_admin: boolean;
    is_super_admin: boolean;
    suspended_reason: string | null;
    suspended_at: string | Date | null;
    properties_count: number;
    bookings_count: number;
    reviews_count: number;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT
       u.id, u.email, u.full_name, u.phone, u.avatar_url, u.role, u.account_status,
       u.email_verified, u.suspended_reason, u.suspended_at, u.created_at, u.updated_at,
       COALESCE(a.is_active, false) AS is_admin,
       COALESCE(a.is_super_admin, false) AS is_super_admin,
       COALESCE((SELECT COUNT(*)::int FROM public.properties p WHERE p.owner_id = u.id), 0) AS properties_count,
       COALESCE((SELECT COUNT(*)::int FROM public.bookings b WHERE b.customer_id = u.id), 0) AS bookings_count,
       COALESCE((SELECT COUNT(*)::int FROM public.reviews rv WHERE rv.customer_id = u.id), 0) AS reviews_count
     FROM public.users u
     LEFT JOIN public.admin_users a ON a.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  );

  if (userRes.rows.length === 0) return null;
  const r = userRes.rows[0];

  const [propsRes, bkgsRes, revsRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      neighborhood: string;
      listing_status: OwnerListingStatus;
      verification_status: OwnerVerificationStatus;
      created_at: string | Date;
    }>(
      `SELECT id, COALESCE(property_name, title) AS name, neighborhood,
              listing_status, verification_status, created_at
       FROM public.properties
       WHERE owner_id = $1
       ORDER BY created_at DESC`,
      [userId]
    ),
    query<{
      id: string;
      booking_reference: string;
      property_name: string;
      check_in: string | Date;
      check_out: string | Date;
      total_amount: string | number;
      booking_status: BookingStatus;
      payment_status: string;
      created_at: string | Date;
    }>(
      `SELECT b.id, b.booking_reference, COALESCE(p.property_name, p.title) AS property_name,
              b.check_in, b.check_out, b.total_amount, b.booking_status, b.payment_status, b.created_at
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.customer_id = $1 OR b.owner_id = $1
       ORDER BY b.created_at DESC
       LIMIT 25`,
      [userId]
    ),
    query<{
      id: string;
      property_name: string;
      rating: number;
      review_text: string | null;
      is_hidden: boolean;
      created_at: string | Date;
    }>(
      `SELECT rv.id, COALESCE(p.property_name, p.title) AS property_name,
              rv.rating, rv.review_text, COALESCE(rv.is_hidden, false) AS is_hidden, rv.created_at
       FROM public.reviews rv
       JOIN public.properties p ON p.id = rv.property_id
       WHERE rv.customer_id = $1
       ORDER BY rv.created_at DESC`,
      [userId]
    ),
  ]);

  return {
    user: {
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      phone: r.phone,
      avatarUrl: r.avatar_url,
      role: r.role,
      accountStatus: r.account_status,
      emailVerified: Boolean(r.email_verified),
      isAdmin: Boolean(r.is_admin),
      isSuperAdmin: Boolean(r.is_super_admin),
      suspendedReason: r.suspended_reason,
      suspendedAt: toIsoOrNull(r.suspended_at),
      propertiesCount: Number(r.properties_count || 0),
      bookingsCount: Number(r.bookings_count || 0),
      reviewsCount: Number(r.reviews_count || 0),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    },
    properties: propsRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      neighborhood: p.neighborhood,
      listingStatus: p.listing_status,
      verificationStatus: p.verification_status,
      createdAt: toIso(p.created_at),
    })),
    bookings: bkgsRes.rows.map((b) => ({
      id: b.id,
      referenceCode: b.booking_reference,
      propertyName: b.property_name,
      checkIn: toDateOnly(b.check_in),
      checkOut: toDateOnly(b.check_out),
      totalAmount: Number(b.total_amount),
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status,
      createdAt: toIso(b.created_at),
    })),
    reviews: revsRes.rows.map((rv) => ({
      id: rv.id,
      propertyName: rv.property_name,
      rating: Number(rv.rating),
      comment: rv.review_text || '',
      isHidden: Boolean(rv.is_hidden),
      createdAt: toIso(rv.created_at),
    })),
  };
}

export async function updateAdminUserStatus(input: {
  adminUserId: string;
  adminEmail: string;
  targetUserId: string;
  action: 'suspend' | 'restore';
  reason?: string;
  ipAddress?: string;
}): Promise<AdminUserDetail> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.targetUserId)) {
    throw new MarketplaceError('Invalid user ID.', 400, 'INVALID_ID');
  }
  if (input.targetUserId === input.adminUserId && input.action === 'suspend') {
    throw new MarketplaceError(
      'You cannot suspend your own active administrator account.',
      400,
      'SELF_SUSPEND_BLOCKED'
    );
  }
  const cleanReason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (input.action === 'suspend' && cleanReason.length < 5) {
    throw new MarketplaceError(
      'Suspension reason (at least 5 characters) is required.',
      400,
      'REASON_REQUIRED'
    );
  }

  let suspendedFirebaseUid = '';
  let suspendedEmail = '';

  await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      firebase_uid: string;
      email: string;
      account_status: string;
      role: string;
    }>(
      `SELECT id, firebase_uid, email, account_status, role FROM public.users WHERE id = $1 FOR UPDATE`,
      [input.targetUserId]
    );
    if (res.rows.length === 0) {
      throw new MarketplaceError('User not found.', 404, 'NOT_FOUND');
    }
    const target = res.rows[0];
    if (target.account_status === 'deleted') {
      throw new MarketplaceError('Deleted accounts cannot be modified.', 400, 'ACCOUNT_DELETED');
    }

    const nextStatus = input.action === 'suspend' ? 'suspended' : 'active';
    suspendedFirebaseUid = target.firebase_uid;
    suspendedEmail = target.email;

    await client.query(
      `UPDATE public.users
       SET account_status = $1,
           suspended_reason = $2,
           suspended_by = $3,
           suspended_at = CASE WHEN $1 = 'suspended' THEN NOW() ELSE NULL END,
           tokens_revoked_before = CASE WHEN $1 = 'suspended' THEN NOW() ELSE tokens_revoked_before END,
           updated_at = NOW()
       WHERE id = $4`,
      [
        nextStatus,
        input.action === 'suspend' ? cleanReason : null,
        input.action === 'suspend' ? input.adminUserId : null,
        target.id,
      ]
    );

    await insertNotificationTx(client, {
      userId: target.id,
      type: 'security',
      title:
        input.action === 'suspend'
          ? 'Account Access Suspended'
          : 'Account Access Restored',
      message:
        input.action === 'suspend'
          ? `Your StayFinder account has been suspended. Reason: ${cleanReason}`
          : 'Your StayFinder account access has been restored by platform administration.',
    });

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: `user.${input.action}`,
      entityType: 'user',
      entityId: target.id,
      previousState: { accountStatus: target.account_status },
      newState: { accountStatus: nextStatus },
      reason: cleanReason || null,
      ipAddress: input.ipAddress,
    });
  });

  if (input.action === 'suspend' && suspendedFirebaseUid && !suspendedFirebaseUid.startsWith('deleted:')) {
    try {
      await adminAuth.revokeRefreshTokens(suspendedFirebaseUid);
    } catch {
      // tokens_revoked_before enforces immediate DB-backed session rejection
    }
    void recordSecurityEvent({
      severity: 'high',
      category: 'admin_security',
      eventType: 'USER_SUSPENDED',
      title: `Account suspended & sessions revoked: ${suspendedEmail}`,
      description: `${input.adminEmail} suspended ${suspendedEmail} and revoked active sessions. Reason: ${cleanReason}`,
      userId: input.targetUserId,
      targetEntityType: 'user',
      targetEntityId: input.targetUserId,
      ipAddress: input.ipAddress,
    });
  }

  invalidateAdminAnalyticsCache();
  const detail = await getAdminUserDetail(input.targetUserId);
  if (!detail) {
    throw new MarketplaceError('User not found after update.', 404, 'NOT_FOUND');
  }
  return detail;
}

// --- BOOKINGS MANAGEMENT ---

export async function listAdminBookings(filters: {
  q?: string;
  bookingStatus?: string;
  paymentStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminBookingListItem>> {
  await ensurePhase5Schema();
  await expireStaleHoldsAndPendingPayments();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.bookingStatus && filters.bookingStatus !== 'all') {
    conds.push(`b.booking_status = ${addParam(filters.bookingStatus)}`);
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    conds.push(`b.payment_status = ${addParam(filters.paymentStatus)}`);
  }
  if (filters.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)) {
    conds.push(`b.created_at >= ${addParam(filters.dateFrom)}::date`);
  }
  if (filters.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)) {
    conds.push(`b.created_at < (${addParam(filters.dateTo)}::date + interval '1 day')`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(b.booking_reference ILIKE ${idx} OR COALESCE(p.property_name, p.title) ILIKE ${idx} OR cu.full_name ILIKE ${idx} OR cu.email ILIKE ${idx} OR ow.full_name ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.bookings b
     JOIN public.properties p ON p.id = b.property_id
     JOIN public.users cu ON cu.id = b.customer_id
     JOIN public.users ow ON ow.id = b.owner_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    booking_reference: string;
    property_id: string;
    property_name: string;
    neighborhood: string;
    room_id: string;
    room_title: string;
    customer_id: string;
    customer_name: string;
    customer_email: string;
    customer_phone: string | null;
    owner_id: string;
    owner_name: string;
    owner_email: string;
    check_in: string | Date;
    check_out: string | Date;
    guests: number;
    quantity: number;
    nights: number;
    billing_unit: string | null;
    subtotal: string | number;
    service_fee: string | number | null;
    gst_amount: string | number | null;
    taxes: string | number;
    deposit_amount: string | number | null;
    total_amount: string | number;
    booking_status: BookingStatus;
    payment_status: string;
    booking_mode: string | null;
    cancellation_reason: string | null;
    hold_expires_at: string | Date | null;
    paid_at: string | Date | null;
    created_at: string | Date;
  }>(
    `SELECT
       b.id, b.booking_reference, b.property_id,
       COALESCE(p.property_name, p.title) AS property_name,
       p.neighborhood, b.room_id, r.room_name AS room_title,
       b.customer_id, cu.full_name AS customer_name, cu.email AS customer_email, cu.phone AS customer_phone,
       b.owner_id, ow.full_name AS owner_name, ow.email AS owner_email,
       b.check_in, b.check_out, b.guests, b.quantity, b.nights, b.billing_unit,
       b.subtotal, b.service_fee, b.gst_amount, b.taxes, b.deposit_amount, b.total_amount,
       b.booking_status, b.payment_status, b.booking_mode, b.cancellation_reason,
       b.hold_expires_at, b.paid_at, b.created_at
     FROM public.bookings b
     JOIN public.properties p ON p.id = b.property_id
     JOIN public.rooms r ON r.id = b.room_id
     JOIN public.users cu ON cu.id = b.customer_id
     JOIN public.users ow ON ow.id = b.owner_id
     ${whereSql}
     ORDER BY b.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((r) => ({
      id: r.id,
      referenceCode: r.booking_reference,
      propertyId: r.property_id,
      propertyName: r.property_name,
      neighborhood: r.neighborhood,
      roomId: r.room_id,
      roomTitle: r.room_title,
      customerId: r.customer_id,
      customerName: r.customer_name,
      customerEmail: r.customer_email,
      customerPhone: r.customer_phone,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      checkIn: toDateOnly(r.check_in),
      checkOut: toDateOnly(r.check_out),
      guests: Number(r.guests),
      quantity: Number(r.quantity),
      nights: Number(r.nights),
      billingUnit: r.billing_unit === 'month' ? 'month' : 'night',
      subtotal: Number(r.subtotal),
      serviceFee: Number(r.service_fee || 0),
      gstAmount: Number(r.gst_amount ?? r.taxes ?? 0),
      depositAmount: Number(r.deposit_amount || 0),
      totalAmount: Number(r.total_amount),
      bookingStatus: r.booking_status,
      paymentStatus: r.payment_status,
      bookingMode: r.booking_mode === 'instant' ? 'instant' : 'owner_approval',
      cancellationReason: r.cancellation_reason,
      holdExpiresAt: toIsoOrNull(r.hold_expires_at),
      paidAt: toIsoOrNull(r.paid_at),
      createdAt: toIso(r.created_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function getAdminBookingDetail(
  bookingId: string
): Promise<AdminBookingDetail | null> {
  await ensurePhase5Schema();
  if (!isValidUuid(bookingId)) return null;

  const bRes = await query<{
    id: string;
    booking_reference: string;
    property_id: string;
    property_name: string;
    neighborhood: string;
    room_id: string;
    room_title: string;
    customer_id: string;
    customer_name: string;
    customer_email: string;
    customer_phone: string | null;
    owner_id: string;
    owner_name: string;
    owner_email: string;
    check_in: string | Date;
    check_out: string | Date;
    guests: number;
    quantity: number;
    nights: number;
    billing_unit: string | null;
    subtotal: string | number;
    service_fee: string | number | null;
    gst_amount: string | number | null;
    taxes: string | number;
    deposit_amount: string | number | null;
    total_amount: string | number;
    booking_status: BookingStatus;
    payment_status: string;
    booking_mode: string | null;
    cancellation_reason: string | null;
    hold_expires_at: string | Date | null;
    paid_at: string | Date | null;
    notes: string | null;
    payment_method: string | null;
    receipt_number: string | null;
    created_at: string | Date;
  }>(
    `SELECT
       b.*,
       COALESCE(p.property_name, p.title) AS property_name,
       p.neighborhood, r.room_name AS room_title,
       cu.full_name AS customer_name, cu.email AS customer_email, cu.phone AS customer_phone,
       ow.full_name AS owner_name, ow.email AS owner_email,
       br.receipt_number
     FROM public.bookings b
     JOIN public.properties p ON p.id = b.property_id
     JOIN public.rooms r ON r.id = b.room_id
     JOIN public.users cu ON cu.id = b.customer_id
     JOIN public.users ow ON ow.id = b.owner_id
     LEFT JOIN public.booking_receipts br ON br.booking_id = b.id
     WHERE b.id = $1
     LIMIT 1`,
    [bookingId]
  );

  if (bRes.rows.length === 0) return null;
  const r = bRes.rows[0];

  const [payRes, msgRes] = await Promise.all([
    query<{
      id: string;
      booking_id: string;
      customer_id: string;
      amount: string | number;
      refund_amount: string | number | null;
      refund_status: string | null;
      refund_notes: string | null;
      refunded_at: string | Date | null;
      currency: string;
      payment_method: string | null;
      payment_provider: string | null;
      transaction_reference: string | null;
      payment_status: string;
      paid_at: string | Date | null;
      created_at: string | Date;
    }>(
      `SELECT * FROM public.payments WHERE booking_id = $1 ORDER BY created_at DESC`,
      [bookingId]
    ),
    query<{
      id: string;
      sender_name: string;
      sender_role: string;
      message_text: string;
      created_at: string | Date;
    }>(
      `SELECT m.id, u.full_name AS sender_name, u.role AS sender_role, m.message_text, m.created_at
       FROM public.messages m
       JOIN public.users u ON u.id = m.sender_id
       WHERE m.booking_id = $1
       ORDER BY m.created_at ASC`,
      [bookingId]
    ),
  ]);

  return {
    booking: {
      id: r.id,
      referenceCode: r.booking_reference,
      propertyId: r.property_id,
      propertyName: r.property_name,
      neighborhood: r.neighborhood,
      roomId: r.room_id,
      roomTitle: r.room_title,
      customerId: r.customer_id,
      customerName: r.customer_name,
      customerEmail: r.customer_email,
      customerPhone: r.customer_phone,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      checkIn: toDateOnly(r.check_in),
      checkOut: toDateOnly(r.check_out),
      guests: Number(r.guests),
      quantity: Number(r.quantity),
      nights: Number(r.nights),
      billingUnit: r.billing_unit === 'month' ? 'month' : 'night',
      subtotal: Number(r.subtotal),
      serviceFee: Number(r.service_fee || 0),
      gstAmount: Number(r.gst_amount ?? r.taxes ?? 0),
      depositAmount: Number(r.deposit_amount || 0),
      totalAmount: Number(r.total_amount),
      bookingStatus: r.booking_status,
      paymentStatus: r.payment_status,
      bookingMode: r.booking_mode === 'instant' ? 'instant' : 'owner_approval',
      cancellationReason: r.cancellation_reason,
      holdExpiresAt: toIsoOrNull(r.hold_expires_at),
      paidAt: toIsoOrNull(r.paid_at),
      notes: r.notes || '',
      paymentMethod: r.payment_method,
      receiptNumber: r.receipt_number,
      createdAt: toIso(r.created_at),
    },
    payments: payRes.rows.map((p) => ({
      id: p.id,
      bookingId: p.booking_id,
      bookingReference: r.booking_reference,
      propertyName: r.property_name,
      customerId: p.customer_id,
      customerName: r.customer_name,
      customerEmail: r.customer_email,
      amount: Number(p.amount),
      refundAmount: Number(p.refund_amount || 0),
      refundStatus: p.refund_status || 'none',
      refundNotes: p.refund_notes,
      refundedAt: toIsoOrNull(p.refunded_at),
      currency: p.currency,
      paymentMethod: p.payment_method,
      paymentProvider: p.payment_provider,
      transactionReference: p.transaction_reference,
      paymentStatus: p.payment_status,
      paidAt: toIsoOrNull(p.paid_at),
      createdAt: toIso(p.created_at),
    })),
    messages: msgRes.rows.map((m) => ({
      id: m.id,
      senderName: m.sender_name,
      senderRole: m.sender_role,
      text: m.message_text,
      createdAt: toIso(m.created_at),
    })),
  };
}

export async function interveneAdminBooking(input: {
  adminUserId: string;
  adminEmail: string;
  bookingId: string;
  action: 'cancel' | 'expire' | 'complete';
  reason: string;
  ipAddress?: string;
}): Promise<AdminBookingDetail> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.bookingId)) {
    throw new MarketplaceError('Invalid booking ID.', 400, 'INVALID_ID');
  }
  const cleanReason = input.reason.trim().slice(0, 500);
  if (cleanReason.length < 5) {
    throw new MarketplaceError(
      'Intervention reason (at least 5 characters) is required.',
      400,
      'REASON_REQUIRED'
    );
  }

  await withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      booking_reference: string;
      customer_id: string;
      owner_id: string;
      booking_status: BookingStatus;
      payment_status: string;
      property_name: string;
    }>(
      `SELECT b.id, b.booking_reference, b.customer_id, b.owner_id,
              b.booking_status, b.payment_status,
              COALESCE(p.property_name, p.title) AS property_name
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.id = $1
       FOR UPDATE OF b`,
      [input.bookingId]
    );

    if (bRes.rows.length === 0) {
      throw new MarketplaceError('Booking not found.', 404, 'NOT_FOUND');
    }
    const b = bRes.rows[0];

    let nextStatus: BookingStatus = b.booking_status;
    if (input.action === 'cancel') {
      if (['cancelled', 'rejected', 'completed', 'expired'].includes(b.booking_status)) {
        throw new MarketplaceError(
          `Booking in state "${b.booking_status}" cannot be cancelled.`,
          409,
          'INVALID_TRANSITION'
        );
      }
      nextStatus = 'cancelled';
      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'cancelled',
             cancellation_reason = $1,
             hold_expires_at = NULL,
             updated_at = NOW()
         WHERE id = $2`,
        [`[Admin Intervention] ${cleanReason}`, b.id]
      );
      await client.query(
        `UPDATE public.inventory_holds
         SET hold_status = 'cancelled'
         WHERE booking_id = $1 AND hold_status IN ('active', 'converted')`,
        [b.id]
      );
    } else if (input.action === 'expire') {
      if (b.booking_status !== 'payment_pending' && b.booking_status !== 'pending') {
        throw new MarketplaceError(
          'Only pending or payment_pending holds can be expired.',
          409,
          'INVALID_TRANSITION'
        );
      }
      nextStatus = 'expired';
      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'expired',
             cancellation_reason = $1,
             hold_expires_at = NULL,
             updated_at = NOW()
         WHERE id = $2`,
        [`[Admin Hold Release] ${cleanReason}`, b.id]
      );
      await client.query(
        `UPDATE public.inventory_holds
         SET hold_status = 'expired'
         WHERE booking_id = $1 AND hold_status = 'active'`,
        [b.id]
      );
    } else if (input.action === 'complete') {
      if (b.booking_status !== 'confirmed') {
        throw new MarketplaceError(
          'Only confirmed bookings can be marked as completed.',
          409,
          'INVALID_TRANSITION'
        );
      }
      nextStatus = 'completed';
      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'completed',
             updated_at = NOW()
         WHERE id = $1`,
        [b.id]
      );
    }

    if (input.action === 'cancel' && b.payment_status === 'paid') {
      void recordSecurityEvent({
        severity: 'medium',
        category: 'payment_anomaly',
        eventType: 'REFUND_REVIEW_REQUIRED',
        title: `Paid booking ${b.booking_reference} cancelled by admin`,
        description: `${input.adminEmail} cancelled paid booking ${b.booking_reference} (${b.property_name}). Verify customer refund tracking in Payments & Refunds.`,
        userId: b.customer_id,
        targetEntityType: 'booking',
        targetEntityId: b.id,
        ipAddress: input.ipAddress,
      });
    }

    await insertNotificationTx(client, {
      userId: b.customer_id,
      type: 'booking',
      title: `Booking Update · ${b.booking_reference}`,
      message: `StayFinder admin updated booking ${b.booking_reference} (${b.property_name}) to ${nextStatus}. Reason: ${cleanReason}`,
      relatedBookingId: b.id,
    });
    await insertNotificationTx(client, {
      userId: b.owner_id,
      type: 'owner',
      title: `Booking Admin Update · ${b.booking_reference}`,
      message: `Booking ${b.booking_reference} (${b.property_name}) updated to ${nextStatus}. Reason: ${cleanReason}`,
      relatedBookingId: b.id,
    });

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: `booking.${input.action}`,
      entityType: 'booking',
      entityId: b.id,
      previousState: { bookingStatus: b.booking_status, paymentStatus: b.payment_status },
      newState: { bookingStatus: nextStatus },
      reason: cleanReason,
      ipAddress: input.ipAddress,
    });
  });

  invalidateAdminAnalyticsCache();
  const detail = await getAdminBookingDetail(input.bookingId);
  if (!detail) {
    throw new MarketplaceError('Booking not found after intervention.', 404, 'NOT_FOUND');
  }
  return detail;
}

// --- PAYMENTS & REFUND TRACKING ---

export async function listAdminPayments(filters: {
  q?: string;
  paymentStatus?: string;
  refundStatus?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminPaymentItem>> {
  await ensurePhase5Schema();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    conds.push(`pay.payment_status = ${addParam(filters.paymentStatus)}`);
  }
  if (filters.refundStatus && filters.refundStatus !== 'all') {
    conds.push(`COALESCE(pay.refund_status, 'none') = ${addParam(filters.refundStatus)}`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(COALESCE(pay.transaction_reference, '') ILIKE ${idx} OR b.booking_reference ILIKE ${idx} OR u.full_name ILIKE ${idx} OR u.email ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.payments pay
     JOIN public.bookings b ON b.id = pay.booking_id
     JOIN public.users u ON u.id = pay.customer_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    booking_id: string;
    booking_reference: string;
    property_name: string;
    customer_id: string;
    customer_name: string;
    customer_email: string;
    amount: string | number;
    refund_amount: string | number | null;
    refund_status: string | null;
    refund_notes: string | null;
    refunded_at: string | Date | null;
    currency: string;
    payment_method: string | null;
    payment_provider: string | null;
    transaction_reference: string | null;
    payment_status: string;
    paid_at: string | Date | null;
    created_at: string | Date;
  }>(
    `SELECT
       pay.*,
       b.booking_reference,
       COALESCE(p.property_name, p.title) AS property_name,
       u.full_name AS customer_name,
       u.email AS customer_email
     FROM public.payments pay
     JOIN public.bookings b ON b.id = pay.booking_id
     JOIN public.properties p ON p.id = b.property_id
     JOIN public.users u ON u.id = pay.customer_id
     ${whereSql}
     ORDER BY pay.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((p) => ({
      id: p.id,
      bookingId: p.booking_id,
      bookingReference: p.booking_reference,
      propertyName: p.property_name,
      customerId: p.customer_id,
      customerName: p.customer_name,
      customerEmail: p.customer_email,
      amount: Number(p.amount),
      refundAmount: Number(p.refund_amount || 0),
      refundStatus: p.refund_status || 'none',
      refundNotes: p.refund_notes,
      refundedAt: toIsoOrNull(p.refunded_at),
      currency: p.currency,
      paymentMethod: p.payment_method,
      paymentProvider: p.payment_provider,
      transactionReference: p.transaction_reference,
      paymentStatus: p.payment_status,
      paidAt: toIsoOrNull(p.paid_at),
      createdAt: toIso(p.created_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function updateAdminPaymentRefund(input: {
  adminUserId: string;
  adminEmail: string;
  paymentId: string;
  refundStatus: 'requested' | 'approved' | 'refunded' | 'partially_refunded' | 'rejected';
  refundAmount?: number;
  notes: string;
  ipAddress?: string;
}): Promise<AdminPaymentItem> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.paymentId)) {
    throw new MarketplaceError('Invalid payment ID.', 400, 'INVALID_ID');
  }
  const cleanNotes = input.notes.trim().slice(0, 500);
  if (cleanNotes.length < 4) {
    throw new MarketplaceError('Refund tracking notes are required.', 400, 'NOTES_REQUIRED');
  }

  const updatedId = await withTransaction(async (client) => {
    const pRes = await client.query<{
      id: string;
      booking_id: string;
      customer_id: string;
      amount: string | number;
      refund_amount: string | number | null;
      refund_status: string | null;
      payment_status: string;
      booking_reference: string;
    }>(
      `SELECT pay.*, b.booking_reference
       FROM public.payments pay
       JOIN public.bookings b ON b.id = pay.booking_id
       WHERE pay.id = $1
       FOR UPDATE OF pay`,
      [input.paymentId]
    );
    if (pRes.rows.length === 0) {
      throw new MarketplaceError('Payment record not found.', 404, 'NOT_FOUND');
    }
    const pay = pRes.rows[0];
    const paidAmount = Number(pay.amount);
    const existingRefunded = Number(pay.refund_amount || 0);

    // Reject refunds on non-settled or already fully refunded payments
    if (pay.payment_status === 'refunded' || pay.refund_status === 'refunded') {
      throw new MarketplaceError(
        'This payment has already been fully refunded and cannot be refunded again.',
        409,
        'ALREADY_REFUNDED'
      );
    }
    if (pay.payment_status !== 'successful' && pay.payment_status !== 'paid') {
      throw new MarketplaceError(
        `Only successful/paid payments are eligible for refunds (current status: ${pay.payment_status}).`,
        409,
        'PAYMENT_NOT_ELIGIBLE_FOR_REFUND'
      );
    }

    let nextRefundAmount = existingRefunded;
    if (typeof input.refundAmount === 'number' && Number.isFinite(input.refundAmount)) {
      if (input.refundAmount < 0 || input.refundAmount > paidAmount) {
        throw new MarketplaceError(
          `Refund amount must be between ₹0 and ₹${paidAmount}.`,
          400,
          'INVALID_REFUND_AMOUNT'
        );
      }
      if (input.refundAmount < existingRefunded) {
        throw new MarketplaceError(
          `Cumulative refund amount cannot be reduced below already-recorded ₹${existingRefunded}.`,
          409,
          'REFUND_UNDERFLOW'
        );
      }
      nextRefundAmount = Math.round(input.refundAmount);
    } else if (input.refundStatus === 'refunded') {
      nextRefundAmount = paidAmount;
    }

    const nextPaymentStatus =
      input.refundStatus === 'refunded' || nextRefundAmount >= paidAmount
        ? 'refunded'
        : pay.payment_status;
    const isCompletedRefund =
      input.refundStatus === 'refunded' || input.refundStatus === 'partially_refunded';

    await client.query(
      `UPDATE public.payments
       SET refund_amount = $1,
           refund_status = $2,
           refund_notes = $3,
           refunded_at = CASE WHEN $4 THEN NOW() ELSE refunded_at END,
           payment_status = $5,
           updated_by = $6,
           updated_at = NOW()
       WHERE id = $7`,
      [
        nextRefundAmount,
        input.refundStatus,
        cleanNotes,
        isCompletedRefund,
        nextPaymentStatus,
        input.adminUserId,
        pay.id,
      ]
    );

    if (input.refundStatus === 'refunded' || input.refundStatus === 'partially_refunded') {
      const bookingPayStatus =
        input.refundStatus === 'refunded' || nextRefundAmount >= paidAmount
          ? 'refunded'
          : 'partially_refunded';
      await client.query(
        `UPDATE public.bookings
         SET payment_status = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [bookingPayStatus, pay.booking_id]
      );
    }

    await insertNotificationTx(client, {
      userId: pay.customer_id,
      type: 'payment',
      title: `Refund Update · ${pay.booking_reference}`,
      message: `Payment refund status updated to ${input.refundStatus.replace('_', ' ')} (${nextRefundAmount > 0 ? `₹${nextRefundAmount.toLocaleString('en-IN')}` : 'reviewed'}). Note: ${cleanNotes}`,
      relatedBookingId: pay.booking_id,
    });

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'payment.refund_update',
      entityType: 'payment',
      entityId: pay.id,
      previousState: {
        paymentStatus: pay.payment_status,
        refundStatus: pay.refund_status || 'none',
        refundAmount: Number(pay.refund_amount || 0),
      },
      newState: {
        paymentStatus: nextPaymentStatus,
        refundStatus: input.refundStatus,
        refundAmount: nextRefundAmount,
      },
      reason: cleanNotes,
      ipAddress: input.ipAddress,
    });

    return pay.id;
  });

  invalidateAdminAnalyticsCache();
  const list = await listAdminPayments({ page: 1, limit: 50 });
  const item = list.items.find((p) => p.id === updatedId);
  if (!item) {
    throw new MarketplaceError('Payment not found after update.', 404, 'NOT_FOUND');
  }
  return item;
}

// --- PLATFORM NOTIFICATIONS & ANNOUNCEMENTS ---

export async function sendAdminBroadcastNotification(input: {
  adminUserId: string;
  adminEmail: string;
  audience: 'all' | 'customers' | 'owners' | 'neighborhood' | 'user';
  targetValue?: string;
  type: 'booking' | 'owner' | 'payment' | 'security' | 'support';
  title: string;
  message: string;
  ipAddress?: string;
}): Promise<{ recipientCount: number }> {
  await ensurePhase5Schema();

  const title = input.title.trim().slice(0, 140);
  const message = input.message.trim().slice(0, 1000);
  if (title.length < 3 || message.length < 5) {
    throw new MarketplaceError(
      'Notification title (min 3 chars) and message (min 5 chars) are required.',
      400,
      'INVALID_NOTIFICATION'
    );
  }

  const recipientCount = await withTransaction(async (client) => {
    let userIds: string[] = [];

    if (input.audience === 'all') {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE account_status = 'active'`
      );
      userIds = r.rows.map((x) => x.id);
    } else if (input.audience === 'customers') {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE account_status = 'active' AND role = 'customer'`
      );
      userIds = r.rows.map((x) => x.id);
    } else if (input.audience === 'owners') {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE account_status = 'active' AND role = 'owner'`
      );
      userIds = r.rows.map((x) => x.id);
    } else if (input.audience === 'neighborhood') {
      const hood = (input.targetValue || '').trim();
      if (!hood) {
        throw new MarketplaceError('Neighborhood name is required.', 400, 'TARGET_REQUIRED');
      }
      const r = await client.query<{ id: string }>(
        `SELECT DISTINCT u.id
         FROM public.users u
         JOIN public.properties p ON p.owner_id = u.id
         WHERE u.account_status = 'active' AND LOWER(p.neighborhood) = LOWER($1)`,
        [hood]
      );
      userIds = r.rows.map((x) => x.id);
    } else if (input.audience === 'user') {
      const target = (input.targetValue || '').trim();
      if (!target) {
        throw new MarketplaceError('Target user email or ID is required.', 400, 'TARGET_REQUIRED');
      }
      const r = isValidUuid(target)
        ? await client.query<{ id: string }>(
            `SELECT id FROM public.users WHERE id = $1 AND account_status = 'active' LIMIT 1`,
            [target]
          )
        : await client.query<{ id: string }>(
            `SELECT id FROM public.users WHERE LOWER(email) = LOWER($1) AND account_status = 'active' LIMIT 1`,
            [target]
          );
      userIds = r.rows.map((x) => x.id);
    }

    if (userIds.length === 0) {
      throw new MarketplaceError('No matching active recipients found for this target.', 404, 'NO_RECIPIENTS');
    }

    await client.query(
      `INSERT INTO public.notifications (user_id, title, message, notification_type, is_read)
       SELECT UNNEST($1::uuid[]), $2, $3, $4, false`,
      [userIds, title, message, input.type]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'notification.broadcast',
      entityType: 'notification',
      entityId: input.audience,
      newState: {
        audience: input.audience,
        targetValue: input.targetValue || null,
        type: input.type,
        title,
        recipientCount: userIds.length,
      },
      reason: message.slice(0, 200),
      ipAddress: input.ipAddress,
    });

    return userIds.length;
  });

  return { recipientCount };
}

// --- PLATFORM SETTINGS, CATEGORIES & NEIGHBORHOODS ---

const DEFAULT_SETTINGS_MAP: PlatformSettingsMap = {
  service_fee_percent: 3,
  gst_percent: 18,
  hold_minutes: 15,
  min_nights: 1,
  max_nights: 365,
  maintenance_mode: { enabled: false, message: '' },
  featured_neighborhoods: ['Beach Road', 'Rushikonda', 'MVP Colony', 'Madhurawada'],
  support_contact: {
    email: 'support@stayfinder.in',
    phone: '+91 891 270 4400',
    office: 'Sector 4, MVP Colony, Visakhapatnam 530017',
  },
  booking_policies: {
    instantHoldMinutes: 15,
    ownerApprovalWindowHours: 24,
    cancellationPolicy:
      'Pending holds can be cancelled free of charge. Confirmed bookings follow host cancellation and deposit terms.',
  },
};

export async function getPlatformSettings(): Promise<PlatformSettingsMap> {
  await ensurePhase5Schema();
  const res = await query<{ key: string; value: unknown }>(
    `SELECT key, value FROM public.platform_settings`
  );
  const map: PlatformSettingsMap = { ...DEFAULT_SETTINGS_MAP };
  for (const row of res.rows) {
    if (row.key === 'service_fee_percent' && typeof row.value === 'number') {
      map.service_fee_percent = row.value;
    } else if (row.key === 'gst_percent' && typeof row.value === 'number') {
      map.gst_percent = row.value;
    } else if (row.key === 'hold_minutes' && typeof row.value === 'number') {
      map.hold_minutes = row.value;
    } else if (row.key === 'min_nights' && typeof row.value === 'number') {
      map.min_nights = row.value;
    } else if (row.key === 'max_nights' && typeof row.value === 'number') {
      map.max_nights = row.value;
    } else if (row.key === 'maintenance_mode' && row.value && typeof row.value === 'object') {
      map.maintenance_mode = row.value as PlatformSettingsMap['maintenance_mode'];
    } else if (row.key === 'featured_neighborhoods' && Array.isArray(row.value)) {
      map.featured_neighborhoods = row.value.map(String);
    } else if (row.key === 'support_contact' && row.value && typeof row.value === 'object') {
      map.support_contact = row.value as PlatformSettingsMap['support_contact'];
    } else if (row.key === 'booking_policies' && row.value && typeof row.value === 'object') {
      map.booking_policies = row.value as PlatformSettingsMap['booking_policies'];
    }
  }
  return map;
}

export async function updatePlatformSettings(input: {
  adminUserId: string;
  adminEmail: string;
  updates: Partial<PlatformSettingsMap>;
  ipAddress?: string;
}): Promise<PlatformSettingsMap> {
  await ensurePhase5Schema();
  const current = await getPlatformSettings();

  const validatedUpdates: Record<string, unknown> = {};
  if (input.updates.service_fee_percent !== undefined) {
    const v = Number(input.updates.service_fee_percent);
    if (!Number.isFinite(v) || v < 0 || v > 30) {
      throw new MarketplaceError('Service fee percent must be between 0 and 30.', 400, 'INVALID_SETTING');
    }
    validatedUpdates.service_fee_percent = Number(v.toFixed(2));
  }
  if (input.updates.gst_percent !== undefined) {
    const v = Number(input.updates.gst_percent);
    if (!Number.isFinite(v) || v < 0 || v > 30) {
      throw new MarketplaceError('GST percent must be between 0 and 30.', 400, 'INVALID_SETTING');
    }
    validatedUpdates.gst_percent = Number(v.toFixed(2));
  }
  if (input.updates.hold_minutes !== undefined) {
    const v = Math.round(Number(input.updates.hold_minutes));
    if (!Number.isFinite(v) || v < 5 || v > 120) {
      throw new MarketplaceError('Hold minutes must be between 5 and 120.', 400, 'INVALID_SETTING');
    }
    validatedUpdates.hold_minutes = v;
  }
  if (input.updates.min_nights !== undefined) {
    const v = Math.round(Number(input.updates.min_nights));
    if (!Number.isFinite(v) || v < 1 || v > 90) {
      throw new MarketplaceError('Min nights must be between 1 and 90.', 400, 'INVALID_SETTING');
    }
    validatedUpdates.min_nights = v;
  }
  if (input.updates.max_nights !== undefined) {
    const v = Math.round(Number(input.updates.max_nights));
    if (!Number.isFinite(v) || v < 1 || v > 730) {
      throw new MarketplaceError('Max nights must be between 1 and 730.', 400, 'INVALID_SETTING');
    }
    validatedUpdates.max_nights = v;
  }
  if (input.updates.maintenance_mode !== undefined) {
    validatedUpdates.maintenance_mode = {
      enabled: Boolean(input.updates.maintenance_mode.enabled),
      message: String(input.updates.maintenance_mode.message || '').trim().slice(0, 400),
    };
  }
  if (Array.isArray(input.updates.featured_neighborhoods)) {
    validatedUpdates.featured_neighborhoods = input.updates.featured_neighborhoods
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  if (input.updates.support_contact !== undefined) {
    validatedUpdates.support_contact = {
      email: String(input.updates.support_contact.email || '').trim().slice(0, 120),
      phone: String(input.updates.support_contact.phone || '').trim().slice(0, 40),
      office: String(input.updates.support_contact.office || '').trim().slice(0, 200),
    };
  }
  if (input.updates.booking_policies !== undefined) {
    validatedUpdates.booking_policies = {
      instantHoldMinutes: Number(input.updates.booking_policies.instantHoldMinutes) || current.hold_minutes,
      ownerApprovalWindowHours: Number(input.updates.booking_policies.ownerApprovalWindowHours) || 24,
      cancellationPolicy: String(input.updates.booking_policies.cancellationPolicy || '')
        .trim()
        .slice(0, 800),
    };
  }

  await withTransaction(async (client) => {
    for (const [key, value] of Object.entries(validatedUpdates)) {
      await client.query(
        `INSERT INTO public.platform_settings (key, value, updated_by, updated_at)
         VALUES ($1, $2::jsonb, $3, NOW())
         ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
        [key, JSON.stringify(value), input.adminUserId]
      );
    }

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'settings.update',
      entityType: 'platform_settings',
      entityId: 'global',
      previousState: current as unknown as Record<string, unknown>,
      newState: validatedUpdates,
      ipAddress: input.ipAddress,
    });
  });

  invalidateAdminAnalyticsCache();
  return getPlatformSettings();
}

export async function createAdminCategory(input: {
  adminUserId: string;
  adminEmail: string;
  name: string;
  description?: string;
  icon?: string;
  ipAddress?: string;
}): Promise<PropertyCategoryOption> {
  await ensurePhase5Schema();
  const name = input.name.trim().slice(0, 60);
  if (name.length < 2) {
    throw new MarketplaceError('Category name must be at least 2 characters.', 400, 'INVALID_NAME');
  }
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return withTransaction(async (client) => {
    const dup = await client.query<{ id: string }>(
      `SELECT id FROM public.property_categories WHERE LOWER(name) = LOWER($1) OR LOWER(slug) = LOWER($2) LIMIT 1`,
      [name, slug]
    );
    if (dup.rows.length > 0) {
      throw new MarketplaceError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
    }
    const ins = await client.query<PropertyCategoryOption>(
      `INSERT INTO public.property_categories (name, slug, description, icon)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, slug, description, icon`,
      [
        name,
        slug,
        input.description?.trim().slice(0, 200) || null,
        input.icon?.trim().slice(0, 40) || null,
      ]
    );
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'category.create',
      entityType: 'property_category',
      entityId: ins.rows[0].id,
      newState: { name, slug },
      ipAddress: input.ipAddress,
    });
    return ins.rows[0];
  });
}

export async function deleteAdminCategory(input: {
  adminUserId: string;
  adminEmail: string;
  categoryId: string;
  ipAddress?: string;
}): Promise<void> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.categoryId)) {
    throw new MarketplaceError('Invalid category ID.', 400, 'INVALID_ID');
  }
  await withTransaction(async (client) => {
    const used = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM public.properties WHERE category_id = $1`,
      [input.categoryId]
    );
    if (Number(used.rows[0]?.cnt || 0) > 0) {
      throw new MarketplaceError(
        'Cannot remove category because existing properties reference it.',
        409,
        'CATEGORY_IN_USE'
      );
    }
    const del = await client.query<{ id: string; name: string }>(
      `DELETE FROM public.property_categories WHERE id = $1 RETURNING id, name`,
      [input.categoryId]
    );
    if (del.rows.length === 0) {
      throw new MarketplaceError('Category not found.', 404, 'NOT_FOUND');
    }
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'category.delete',
      entityType: 'property_category',
      entityId: del.rows[0].id,
      previousState: { name: del.rows[0].name },
      ipAddress: input.ipAddress,
    });
  });
}

export async function createAdminNeighborhood(input: {
  adminUserId: string;
  adminEmail: string;
  name: string;
  city?: string;
  state?: string;
  ipAddress?: string;
}): Promise<NeighborhoodOption> {
  await ensurePhase5Schema();
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) {
    throw new MarketplaceError('Neighborhood name must be at least 2 characters.', 400, 'INVALID_NAME');
  }
  const city = (input.city || 'Visakhapatnam').trim().slice(0, 80);
  const state = (input.state || 'Andhra Pradesh').trim().slice(0, 80);

  return withTransaction(async (client) => {
    const dup = await client.query<{ id: string }>(
      `SELECT id FROM public.neighborhoods WHERE LOWER(name) = LOWER($1) LIMIT 1`,
      [name]
    );
    if (dup.rows.length > 0) {
      throw new MarketplaceError('Neighborhood already exists.', 409, 'DUPLICATE_NEIGHBORHOOD');
    }
    const ins = await client.query<NeighborhoodOption>(
      `INSERT INTO public.neighborhoods (name, city, state)
       VALUES ($1, $2, $3)
       RETURNING id, name, city, state`,
      [name, city, state]
    );
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'neighborhood.create',
      entityType: 'neighborhood',
      entityId: ins.rows[0].id,
      newState: { name, city, state },
      ipAddress: input.ipAddress,
    });
    return ins.rows[0];
  });
}

export async function deleteAdminNeighborhood(input: {
  adminUserId: string;
  adminEmail: string;
  neighborhoodId: string;
  ipAddress?: string;
}): Promise<void> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.neighborhoodId)) {
    throw new MarketplaceError('Invalid neighborhood ID.', 400, 'INVALID_ID');
  }
  await withTransaction(async (client) => {
    const hoodRes = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM public.neighborhoods WHERE id = $1 LIMIT 1`,
      [input.neighborhoodId]
    );
    if (hoodRes.rows.length === 0) {
      throw new MarketplaceError('Neighborhood not found.', 404, 'NOT_FOUND');
    }
    const used = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM public.properties WHERE LOWER(neighborhood) = LOWER($1)`,
      [hoodRes.rows[0].name]
    );
    if (Number(used.rows[0]?.cnt || 0) > 0) {
      throw new MarketplaceError(
        'Cannot remove neighborhood while existing properties are listed in it.',
        409,
        'NEIGHBORHOOD_IN_USE'
      );
    }
    await client.query(`DELETE FROM public.neighborhoods WHERE id = $1`, [input.neighborhoodId]);
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'neighborhood.delete',
      entityType: 'neighborhood',
      entityId: hoodRes.rows[0].id,
      previousState: { name: hoodRes.rows[0].name },
      ipAddress: input.ipAddress,
    });
  });
}
