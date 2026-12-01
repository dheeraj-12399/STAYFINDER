import { query, withTransaction } from '../db.ts';
import { invalidateAdminAnalyticsCache } from './adminAnalytics.ts';
import { ensurePhase5Schema } from './adminSchema.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import {
  MarketplaceError,
  insertNotificationTx,
  isValidUuid,
  resolveStorageImageUrl,
} from './marketplace.ts';
import type {
  AdminPropertyDetail,
  AdminPropertyListItem,
  AdminReviewItem,
  PaginatedResult,
} from '../../src/types/admin.ts';
import type { OwnerListingStatus, OwnerVerificationStatus } from '../../src/types/stayfinder.ts';

function toIso(val: string | Date | null | undefined): string {
  if (!val) return new Date().toISOString();
  return val instanceof Date ? val.toISOString() : String(val);
}

function toIsoOrNull(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

export async function listAdminProperties(filters: {
  q?: string;
  verificationStatus?: string;
  listingStatus?: string;
  neighborhood?: string;
  category?: string;
  bookingMode?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminPropertyListItem>> {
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

  if (filters.verificationStatus && filters.verificationStatus !== 'all') {
    conds.push(`p.verification_status = ${addParam(filters.verificationStatus)}`);
  }
  if (filters.listingStatus && filters.listingStatus !== 'all') {
    conds.push(`p.listing_status = ${addParam(filters.listingStatus)}`);
  }
  if (filters.neighborhood && filters.neighborhood !== 'all') {
    conds.push(`LOWER(p.neighborhood) = LOWER(${addParam(filters.neighborhood)})`);
  }
  if (filters.category && filters.category !== 'all') {
    const idx = addParam(filters.category);
    conds.push(
      `(LOWER(COALESCE(pc.name, '')) = LOWER(${idx}) OR LOWER(COALESCE(p.property_type, '')) = LOWER(${idx}))`
    );
  }
  if (filters.bookingMode === 'instant' || filters.bookingMode === 'owner_approval') {
    conds.push(`p.booking_mode = ${addParam(filters.bookingMode)}`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(p.title ILIKE ${idx} OR COALESCE(p.property_name, '') ILIKE ${idx} OR p.neighborhood ILIKE ${idx} OR p.address ILIKE ${idx} OR u.full_name ILIKE ${idx} OR u.email ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.properties p
     JOIN public.users u ON u.id = p.owner_id
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    owner_id: string;
    owner_name: string;
    owner_email: string;
    owner_phone: string | null;
    title: string;
    property_name: string | null;
    property_type: string | null;
    category_name: string | null;
    neighborhood: string;
    city: string;
    address: string;
    cover_image_url: string | null;
    listing_status: string;
    verification_status: string;
    rejection_reason: string | null;
    suspension_reason: string | null;
    moderation_notes: string | null;
    moderated_at: string | Date | null;
    booking_mode: string | null;
    security_deposit: string | number | null;
    average_rating: string | number | null;
    review_count: number | null;
    rooms_count: number;
    total_units: number;
    min_price: string | number | null;
    bookings_count: number;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT
       p.id, p.owner_id, u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
       p.title, p.property_name, p.property_type, pc.name AS category_name,
       p.neighborhood, p.city, p.address,
       COALESCE(
         p.cover_image_url,
         (SELECT pi.image_url FROM public.property_images pi WHERE pi.property_id = p.id ORDER BY pi.is_cover DESC, pi.display_order ASC LIMIT 1)
       ) AS cover_image_url,
       p.listing_status, p.verification_status,
       p.rejection_reason, p.suspension_reason, p.moderation_notes, p.moderated_at,
       p.booking_mode, p.security_deposit, p.average_rating, p.review_count,
       p.created_at, p.updated_at,
       COALESCE((SELECT COUNT(*)::int FROM public.rooms r WHERE r.property_id = p.id), 0) AS rooms_count,
       COALESCE((SELECT SUM(r.total_units)::int FROM public.rooms r WHERE r.property_id = p.id), 0) AS total_units,
       (SELECT MIN(COALESCE(NULLIF(r.discount_price, 0), r.price_per_night)) FROM public.rooms r WHERE r.property_id = p.id) AS min_price,
       COALESCE((SELECT COUNT(*)::int FROM public.bookings b WHERE b.property_id = p.id), 0) AS bookings_count
     FROM public.properties p
     JOIN public.users u ON u.id = p.owner_id
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     ${whereSql}
     ORDER BY
       CASE WHEN p.verification_status = 'pending' AND p.listing_status <> 'draft' THEN 0 ELSE 1 END ASC,
       p.updated_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((r) => ({
      id: r.id,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      ownerPhone: r.owner_phone,
      title: r.title,
      propertyName: r.property_name || r.title,
      propertyType: r.property_type || r.category_name || 'Rooms',
      categoryName: r.category_name || r.property_type || 'Rooms',
      neighborhood: r.neighborhood,
      city: r.city,
      address: r.address,
      coverImageUrl: resolveStorageImageUrl(r.cover_image_url),
      listingStatus: r.listing_status as OwnerListingStatus,
      verificationStatus: r.verification_status as OwnerVerificationStatus,
      rejectionReason: r.rejection_reason,
      suspensionReason: r.suspension_reason,
      moderationNotes: r.moderation_notes,
      moderatedAt: toIsoOrNull(r.moderated_at),
      bookingMode: r.booking_mode === 'instant' ? 'instant' : 'owner_approval',
      securityDeposit: Number(r.security_deposit || 0),
      averageRating: Number(r.average_rating || 0),
      reviewCount: Number(r.review_count || 0),
      roomsCount: Number(r.rooms_count || 0),
      totalUnits: Number(r.total_units || 0),
      minPrice: Number(r.min_price || 0),
      bookingsCount: Number(r.bookings_count || 0),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function getAdminPropertyDetail(
  propertyId: string
): Promise<AdminPropertyDetail | null> {
  await ensurePhase5Schema();
  if (!isValidUuid(propertyId)) return null;

  const propRes = await query<{
    id: string;
    owner_id: string;
    owner_name: string;
    owner_email: string;
    owner_phone: string | null;
    title: string;
    property_name: string | null;
    property_type: string | null;
    category_name: string | null;
    description: string | null;
    neighborhood: string;
    city: string;
    address: string;
    cover_image_url: string | null;
    amenities: string[] | null;
    rules: string[] | null;
    policies: string[] | null;
    listing_status: string;
    verification_status: string;
    rejection_reason: string | null;
    suspension_reason: string | null;
    moderation_notes: string | null;
    moderated_at: string | Date | null;
    booking_mode: string | null;
    security_deposit: string | number | null;
    average_rating: string | number | null;
    review_count: number | null;
    created_at: string | Date;
    updated_at: string | Date;
    bookings_count: number;
  }>(
    `SELECT
       p.*, u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
       pc.name AS category_name,
       COALESCE((SELECT COUNT(*)::int FROM public.bookings b WHERE b.property_id = p.id), 0) AS bookings_count
     FROM public.properties p
     JOIN public.users u ON u.id = p.owner_id
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     WHERE p.id = $1
     LIMIT 1`,
    [propertyId]
  );

  if (propRes.rows.length === 0) return null;
  const p = propRes.rows[0];

  const [imagesRes, roomsRes, historyRes] = await Promise.all([
    query<{
      id: string;
      image_url: string;
      caption: string | null;
      display_order: number;
      is_cover: boolean;
    }>(
      `SELECT id, image_url, caption, display_order, is_cover
       FROM public.property_images
       WHERE property_id = $1
       ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
      [propertyId]
    ),
    query<{
      id: string;
      room_name: string;
      room_type: string | null;
      capacity: number;
      total_units: number;
      price_per_night: string | number;
      discount_price: string | number | null;
      billing_unit: string | null;
      is_available: boolean;
      amenities: string[] | null;
    }>(
      `SELECT id, room_name, room_type, capacity, total_units, price_per_night,
              discount_price, billing_unit, is_available, amenities
       FROM public.rooms
       WHERE property_id = $1
       ORDER BY created_at ASC`,
      [propertyId]
    ),
    query<{
      id: string;
      action: string;
      previous_verification_status: string | null;
      new_verification_status: string | null;
      previous_listing_status: string | null;
      new_listing_status: string | null;
      reason: string | null;
      notes: string | null;
      admin_name: string | null;
      created_at: string | Date;
    }>(
      `SELECT h.*, u.full_name AS admin_name
       FROM public.property_moderation_history h
       LEFT JOIN public.users u ON u.id = h.admin_user_id
       WHERE h.property_id = $1
       ORDER BY h.created_at DESC
       LIMIT 30`,
      [propertyId]
    ),
  ]);

  const roomIds = roomsRes.rows.map((r) => r.id);
  const roomImgsRes =
    roomIds.length > 0
      ? await query<{ room_id: string; image_url: string }>(
          `SELECT room_id, image_url FROM public.room_images WHERE room_id = ANY($1::uuid[]) ORDER BY is_cover DESC, display_order ASC`,
          [roomIds]
        )
      : { rows: [] as Array<{ room_id: string; image_url: string }> };

  const roomImgMap = new Map<string, string[]>();
  for (const ri of roomImgsRes.rows) {
    const arr = roomImgMap.get(ri.room_id) || [];
    arr.push(resolveStorageImageUrl(ri.image_url));
    roomImgMap.set(ri.room_id, arr);
  }

  const rooms = roomsRes.rows.map((r) => ({
    id: r.id,
    roomName: r.room_name,
    roomType: r.room_type,
    capacity: Number(r.capacity),
    totalUnits: Number(r.total_units),
    pricePerNight: Number(r.price_per_night),
    discountPrice: r.discount_price !== null ? Number(r.discount_price) : null,
    billingUnit: r.billing_unit || 'night',
    isAvailable: Boolean(r.is_available),
    amenities: Array.isArray(r.amenities) ? r.amenities : [],
    images: roomImgMap.get(r.id) || [],
  }));

  const minPrice =
    rooms.length > 0
      ? Math.min(...rooms.map((r) => r.discountPrice || r.pricePerNight))
      : 0;
  const totalUnits = rooms.reduce((sum, r) => sum + r.totalUnits, 0);

  return {
    id: p.id,
    ownerId: p.owner_id,
    ownerName: p.owner_name,
    ownerEmail: p.owner_email,
    ownerPhone: p.owner_phone,
    title: p.title,
    propertyName: p.property_name || p.title,
    propertyType: p.property_type || p.category_name || 'Rooms',
    categoryName: p.category_name || p.property_type || 'Rooms',
    description: p.description || '',
    neighborhood: p.neighborhood,
    city: p.city,
    address: p.address,
    coverImageUrl: resolveStorageImageUrl(p.cover_image_url || imagesRes.rows[0]?.image_url),
    amenities: Array.isArray(p.amenities) ? p.amenities : [],
    rules: Array.isArray(p.rules) ? p.rules : [],
    policies: Array.isArray(p.policies) ? p.policies : [],
    listingStatus: p.listing_status as OwnerListingStatus,
    verificationStatus: p.verification_status as OwnerVerificationStatus,
    rejectionReason: p.rejection_reason,
    suspensionReason: p.suspension_reason,
    moderationNotes: p.moderation_notes,
    moderatedAt: toIsoOrNull(p.moderated_at),
    bookingMode: p.booking_mode === 'instant' ? 'instant' : 'owner_approval',
    securityDeposit: Number(p.security_deposit || 0),
    averageRating: Number(p.average_rating || 0),
    reviewCount: Number(p.review_count || 0),
    roomsCount: rooms.length,
    totalUnits,
    minPrice,
    bookingsCount: Number(p.bookings_count || 0),
    createdAt: toIso(p.created_at),
    updatedAt: toIso(p.updated_at),
    images: imagesRes.rows.map((im) => ({
      id: im.id,
      imageUrl: resolveStorageImageUrl(im.image_url),
      caption: im.caption,
      displayOrder: Number(im.display_order || 0),
      isCover: Boolean(im.is_cover),
    })),
    rooms,
    moderationHistory: historyRes.rows.map((h) => ({
      id: h.id,
      action: h.action,
      previousVerificationStatus: h.previous_verification_status,
      newVerificationStatus: h.new_verification_status,
      previousListingStatus: h.previous_listing_status,
      newListingStatus: h.new_listing_status,
      reason: h.reason,
      notes: h.notes,
      adminName: h.admin_name || 'Platform Admin',
      createdAt: toIso(h.created_at),
    })),
  };
}

export async function moderateAdminProperty(input: {
  adminUserId: string;
  adminEmail: string;
  propertyId: string;
  action: 'approve' | 'reject' | 'suspend' | 'restore';
  reason?: string;
  notes?: string;
  ipAddress?: string;
}): Promise<AdminPropertyDetail> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const cleanReason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  const cleanNotes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 1000) : '';

  if ((input.action === 'reject' || input.action === 'suspend') && cleanReason.length < 5) {
    throw new MarketplaceError(
      `A clear ${input.action === 'reject' ? 'rejection' : 'suspension'} reason (at least 5 characters) is required.`,
      400,
      'REASON_REQUIRED'
    );
  }

  await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      owner_id: string;
      title: string;
      property_name: string | null;
      listing_status: OwnerListingStatus;
      verification_status: OwnerVerificationStatus;
    }>(
      `SELECT id, owner_id, title, property_name, listing_status, verification_status
       FROM public.properties
       WHERE id = $1
       FOR UPDATE`,
      [input.propertyId]
    );

    if (res.rows.length === 0) {
      throw new MarketplaceError('Property not found.', 404, 'NOT_FOUND');
    }

    const prop = res.rows[0];
    const displayName = prop.property_name || prop.title;

    let nextVerification = prop.verification_status;
    let nextListing = prop.listing_status;
    let nextRejectionReason: string | null = null;
    let nextSuspensionReason: string | null = null;
    let notifTitle = '';
    let notifMessage = '';

    if (input.action === 'approve') {
      const roomCheck = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.rooms WHERE property_id = $1`,
        [prop.id]
      );
      if (Number(roomCheck.rows[0]?.cnt || 0) === 0) {
        throw new MarketplaceError(
          'Property must have at least one room configured before approval.',
          400,
          'ROOMS_REQUIRED'
        );
      }
      nextVerification = 'verified';
      nextListing = prop.listing_status === 'unpublished' ? 'unpublished' : 'published';
      nextRejectionReason = null;
      nextSuspensionReason = null;
      notifTitle = `Property Approved · ${displayName}`;
      notifMessage =
        nextListing === 'published'
          ? `${displayName} passed verification and is now live on the StayFinder Visakhapatnam marketplace.`
          : `${displayName} passed verification.`;
    } else if (input.action === 'reject') {
      nextVerification = 'rejected';
      nextListing = 'unpublished';
      nextRejectionReason = cleanReason;
      nextSuspensionReason = null;
      notifTitle = `Verification Update · ${displayName}`;
      notifMessage = `${displayName} requires updates before publishing. Reason: ${cleanReason}`;
    } else if (input.action === 'suspend') {
      nextListing = 'suspended';
      nextSuspensionReason = cleanReason;
      notifTitle = `Listing Suspended · ${displayName}`;
      notifMessage = `${displayName} has been temporarily suspended from public discovery. Reason: ${cleanReason}`;
    } else if (input.action === 'restore') {
      if (prop.verification_status === 'rejected') {
        nextVerification = 'verified';
      }
      nextListing = nextVerification === 'verified' ? 'published' : 'unpublished';
      nextSuspensionReason = null;
      nextRejectionReason = null;
      notifTitle = `Listing Restored · ${displayName}`;
      notifMessage = `${displayName} has been restored by StayFinder administration.`;
    }

    await client.query(
      `UPDATE public.properties
       SET verification_status = $1,
           listing_status = $2,
           rejection_reason = $3,
           suspension_reason = $4,
           moderation_notes = COALESCE(NULLIF($5, ''), moderation_notes),
           moderated_by = $6,
           moderated_at = NOW(),
           updated_at = NOW()
       WHERE id = $7`,
      [
        nextVerification,
        nextListing,
        nextRejectionReason,
        nextSuspensionReason,
        cleanNotes,
        input.adminUserId,
        prop.id,
      ]
    );

    await client.query(
      `INSERT INTO public.property_moderation_history (
         property_id, admin_user_id, action,
         previous_verification_status, new_verification_status,
         previous_listing_status, new_listing_status,
         reason, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        prop.id,
        input.adminUserId,
        input.action,
        prop.verification_status,
        nextVerification,
        prop.listing_status,
        nextListing,
        cleanReason || null,
        cleanNotes || null,
      ]
    );

    await insertNotificationTx(client, {
      userId: prop.owner_id,
      type: 'owner',
      title: notifTitle,
      message: notifMessage,
    });

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: `property.${input.action}`,
      entityType: 'property',
      entityId: prop.id,
      previousState: {
        verificationStatus: prop.verification_status,
        listingStatus: prop.listing_status,
      },
      newState: {
        verificationStatus: nextVerification,
        listingStatus: nextListing,
      },
      reason: cleanReason || cleanNotes || null,
      ipAddress: input.ipAddress,
    });
  });

  invalidateAdminAnalyticsCache();
  const detail = await getAdminPropertyDetail(input.propertyId);
  if (!detail) {
    throw new MarketplaceError('Property not found after update.', 404, 'NOT_FOUND');
  }
  return detail;
}

export async function listAdminReviews(filters: {
  q?: string;
  visibility?: string;
  rating?: number;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminReviewItem>> {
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

  if (filters.visibility === 'hidden') {
    conds.push(`COALESCE(rv.is_hidden, false) = true`);
  } else if (filters.visibility === 'visible') {
    conds.push(`COALESCE(rv.is_hidden, false) = false`);
  }

  if (typeof filters.rating === 'number' && filters.rating >= 1 && filters.rating <= 5) {
    conds.push(`rv.rating = ${addParam(filters.rating)}`);
  }

  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(COALESCE(rv.review_text, '') ILIKE ${idx} OR COALESCE(p.property_name, p.title) ILIKE ${idx} OR u.full_name ILIKE ${idx} OR u.email ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.reviews rv
     JOIN public.properties p ON p.id = rv.property_id
     JOIN public.users u ON u.id = rv.customer_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<{
    id: string;
    property_id: string;
    property_name: string;
    neighborhood: string;
    customer_id: string;
    customer_name: string;
    customer_email: string;
    booking_id: string | null;
    rating: number;
    review_text: string | null;
    is_verified_guest: boolean;
    is_hidden: boolean;
    moderation_reason: string | null;
    moderated_at: string | Date | null;
    created_at: string | Date;
  }>(
    `SELECT
       rv.id, rv.property_id,
       COALESCE(p.property_name, p.title) AS property_name,
       p.neighborhood,
       rv.customer_id, u.full_name AS customer_name, u.email AS customer_email,
       rv.booking_id, rv.rating, rv.review_text, rv.is_verified_guest,
       COALESCE(rv.is_hidden, false) AS is_hidden,
       rv.moderation_reason, rv.moderated_at, rv.created_at
     FROM public.reviews rv
     JOIN public.properties p ON p.id = rv.property_id
     JOIN public.users u ON u.id = rv.customer_id
     ${whereSql}
     ORDER BY rv.created_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map((r) => ({
      id: r.id,
      propertyId: r.property_id,
      propertyName: r.property_name,
      neighborhood: r.neighborhood,
      customerId: r.customer_id,
      customerName: r.customer_name,
      customerEmail: r.customer_email,
      bookingId: r.booking_id,
      rating: Number(r.rating),
      comment: r.review_text || '',
      isVerifiedGuest: Boolean(r.is_verified_guest),
      isHidden: Boolean(r.is_hidden),
      moderationReason: r.moderation_reason,
      moderatedAt: toIsoOrNull(r.moderated_at),
      createdAt: toIso(r.created_at),
    })),
    pagination: { page, limit, total, totalPages },
  };
}

export async function moderateAdminReview(input: {
  adminUserId: string;
  adminEmail: string;
  reviewId: string;
  action: 'hide' | 'restore';
  reason?: string;
  ipAddress?: string;
}): Promise<{ id: string; isHidden: boolean; averageRating: number; reviewCount: number }> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.reviewId)) {
    throw new MarketplaceError('Invalid review ID.', 400, 'INVALID_ID');
  }
  const cleanReason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (input.action === 'hide' && cleanReason.length < 4) {
    throw new MarketplaceError(
      'Moderation reason (at least 4 characters) is required when hiding a review.',
      400,
      'REASON_REQUIRED'
    );
  }

  return withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      property_id: string;
      is_hidden: boolean;
      rating: number;
    }>(
      `SELECT id, property_id, COALESCE(is_hidden, false) AS is_hidden, rating
       FROM public.reviews
       WHERE id = $1
       FOR UPDATE`,
      [input.reviewId]
    );

    if (res.rows.length === 0) {
      throw new MarketplaceError('Review not found.', 404, 'NOT_FOUND');
    }

    const rev = res.rows[0];
    const nextHidden = input.action === 'hide';

    await client.query(
      `UPDATE public.reviews
       SET is_hidden = $1,
           moderation_reason = $2,
           moderated_by = $3,
           moderated_at = NOW(),
           updated_at = NOW()
       WHERE id = $4`,
      [nextHidden, nextHidden ? cleanReason : null, input.adminUserId, rev.id]
    );

    const aggRes = await client.query<{ avg_rating: string | number; total: number }>(
      `SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating,
              COUNT(*)::int AS total
       FROM public.reviews
       WHERE property_id = $1 AND COALESCE(is_hidden, false) = false`,
      [rev.property_id]
    );
    const avgRating = Number(aggRes.rows[0]?.avg_rating || 0);
    const reviewCount = Number(aggRes.rows[0]?.total || 0);

    await client.query(
      `UPDATE public.properties
       SET average_rating = $1,
           review_count = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [avgRating, reviewCount, rev.property_id]
    );

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: `review.${input.action}`,
      entityType: 'review',
      entityId: rev.id,
      previousState: { isHidden: rev.is_hidden },
      newState: { isHidden: nextHidden, propertyAverageRating: avgRating, propertyReviewCount: reviewCount },
      reason: cleanReason || null,
      ipAddress: input.ipAddress,
    });

    invalidateAdminAnalyticsCache();
    return {
      id: rev.id,
      isHidden: nextHidden,
      averageRating: avgRating,
      reviewCount,
    };
  });
}
