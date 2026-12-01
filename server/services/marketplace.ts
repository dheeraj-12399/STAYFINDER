import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { getStorageBucketName, query, withTransaction } from '../db.ts';
import type {
  AppNotification,
  BookingMode,
  BookingRecord,
  BookingStatus,
  MessageItem,
  PlatformStats,
  Property,
  PropertyReview,
  RoomInventory,
  SavedSearch,
  UserRole,
  VizagArea,
} from '../../src/types/stayfinder.ts';

import { MarketplaceError } from '../utils/errors.ts';
import { invalidateAdminAnalyticsCache } from './adminAnalytics.ts';
import { recordSecurityEvent } from './securityCenter.ts';
export { MarketplaceError };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function resolveStorageImageUrl(rawUrl: string | null | undefined): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return '/src/assets/images/stay_coastal_apartment_1795456434049.jpg';
  }
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const bucket = getStorageBucketName();
  const cleanKey = trimmed.startsWith(`${bucket}/`)
    ? trimmed.slice(bucket.length + 1)
    : trimmed.replace(/^\/+/, '');
  if (!supabaseUrl) {
    return trimmed;
  }
  const encodedPath = cleanKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
}

export interface PropertyCategoryOption {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
}

export interface NeighborhoodOption {
  id: string;
  name: string;
  city: string;
  state: string;
}

export interface PropertySearchFilters {
  city?: string;
  neighborhood?: string;
  category?: string;
  propertyType?: string;
  q?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  quantity?: number;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  amenities?: string[];
  bookingMode?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

export interface PriceQuoteBreakdown {
  propertyId: string;
  roomId: string;
  billingUnit: 'night' | 'month';
  checkIn: string;
  checkOut: string;
  nights: number;
  durationUnits: number;
  quantity: number;
  guests: number;
  unitPrice: number;
  originalUnitPrice: number;
  discountPerUnit: number;
  baseAmount: number;
  serviceFee: number;
  gstAmount: number;
  depositAmount: number;
  totalAmount: number;
  availableUnits: number;
  isAvailableForDates: boolean;
}

interface RawPropertyRow {
  id: string;
  owner_id: string;
  owner_name: string | null;
  category_id: string | null;
  category_name: string | null;
  category_slug: string | null;
  title: string;
  description: string | null;
  property_name: string | null;
  property_type: string | null;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  country: string;
  postal_code: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  cover_image_url: string | null;
  amenities: string[] | null;
  verification_status: string;
  listing_status: string;
  average_rating: string | number | null;
  review_count: number | null;
  booking_mode: string | null;
  security_deposit: string | number | null;
  rules: string[] | null;
  policies: string[] | null;
  created_at: string | Date;
}

interface RawRoomRow {
  id: string;
  property_id: string;
  room_name: string;
  description: string | null;
  room_type: string | null;
  capacity: number;
  total_units: number;
  price_per_night: string | number;
  discount_price: string | number | null;
  amenities: string[] | null;
  is_available: boolean;
  billing_unit: string | null;
  booked_units: number;
  standalone_held_units: number;
}

interface RawImageRow {
  entity_id: string;
  image_url: string;
  caption: string | null;
  display_order: number;
  is_cover: boolean;
}

interface RawRoomAmenityRow {
  room_id: string;
  label: string;
}

function parseIsoDateOnly(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return trimmed;
}

export function validateDateRange(
  checkInInput: unknown,
  checkOutInput: unknown
): { checkIn: string; checkOut: string; nights: number } {
  const checkIn = parseIsoDateOnly(checkInInput);
  const checkOut = parseIsoDateOnly(checkOutInput);
  if (!checkIn || !checkOut) {
    throw new MarketplaceError(
      'Valid check-in and check-out dates (YYYY-MM-DD) are required.',
      400,
      'INVALID_DATES'
    );
  }
  const inMs = Date.parse(`${checkIn}T00:00:00Z`);
  const outMs = Date.parse(`${checkOut}T00:00:00Z`);
  if (outMs <= inMs) {
    throw new MarketplaceError(
      'Check-out date must be after check-in date.',
      400,
      'INVALID_DATE_RANGE'
    );
  }
  const nights = Math.max(1, Math.round((outMs - inMs) / 86400000));
  return { checkIn, checkOut, nights };
}

export async function expireStaleHoldsAndPendingPayments(client?: PoolClient): Promise<void> {
  const run = client
    ? (sql: string, params?: unknown[]) => client.query(sql, params)
    : (sql: string, params?: unknown[]) => query(sql, params);

  await run(
    `UPDATE public.inventory_holds
     SET hold_status = 'expired'
     WHERE hold_status = 'active' AND expires_at <= NOW()`
  );

  await run(
    `UPDATE public.bookings
     SET booking_status = 'expired',
         hold_expires_at = NULL,
         updated_at = NOW()
     WHERE booking_status = 'payment_pending'
       AND hold_expires_at IS NOT NULL
       AND hold_expires_at <= NOW()`
  );
}

function getEffectiveRoomPricing(row: {
  price_per_night: string | number;
  discount_price: string | number | null;
}): { unitPrice: number; originalUnitPrice: number; discountPerUnit: number } {
  const basePrice = Math.max(0, Number(row.price_per_night) || 0);
  const discountCandidate =
    row.discount_price !== null && row.discount_price !== undefined
      ? Number(row.discount_price)
      : null;
  if (
    discountCandidate !== null &&
    Number.isFinite(discountCandidate) &&
    discountCandidate > 0 &&
    discountCandidate < basePrice
  ) {
    return {
      unitPrice: discountCandidate,
      originalUnitPrice: basePrice,
      discountPerUnit: basePrice - discountCandidate,
    };
  }
  return {
    unitPrice: basePrice,
    originalUnitPrice: basePrice,
    discountPerUnit: 0,
  };
}

export async function getRuntimePlatformRules(): Promise<{
  serviceFeePercent: number;
  gstPercent: number;
  holdMinutes: number;
  minNights: number;
  maxNights: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}> {
  const defaults = {
    serviceFeePercent: 3,
    gstPercent: 18,
    holdMinutes: 15,
    minNights: 1,
    maxNights: 365,
    maintenanceMode: false,
    maintenanceMessage: '',
  };
  try {
    const res = await query<{ key: string; value: unknown }>(
      `SELECT key, value FROM public.platform_settings
       WHERE key = ANY($1::text[])`,
      [['service_fee_percent', 'gst_percent', 'hold_minutes', 'min_nights', 'max_nights', 'maintenance_mode']]
    );
    for (const r of res.rows) {
      if (r.key === 'service_fee_percent' && typeof r.value === 'number') {
        defaults.serviceFeePercent = Math.max(0, Math.min(30, r.value));
      } else if (r.key === 'gst_percent' && typeof r.value === 'number') {
        defaults.gstPercent = Math.max(0, Math.min(30, r.value));
      } else if (r.key === 'hold_minutes' && typeof r.value === 'number') {
        defaults.holdMinutes = Math.max(5, Math.min(120, Math.round(r.value)));
      } else if (r.key === 'min_nights' && typeof r.value === 'number') {
        defaults.minNights = Math.max(1, Math.min(90, Math.round(r.value)));
      } else if (r.key === 'max_nights' && typeof r.value === 'number') {
        defaults.maxNights = Math.max(1, Math.min(730, Math.round(r.value)));
      } else if (r.key === 'maintenance_mode' && r.value && typeof r.value === 'object') {
        const mm = r.value as { enabled?: unknown; message?: unknown };
        defaults.maintenanceMode = Boolean(mm.enabled);
        defaults.maintenanceMessage = typeof mm.message === 'string' ? mm.message : '';
      }
    }
  } catch {
    // Graceful fallback when platform_settings is not yet initialized
  }
  return defaults;
}

export function calculateAuthoritativeQuote(params: {
  propertyId: string;
  roomId: string;
  billingUnit: 'night' | 'month';
  checkIn: string;
  checkOut: string;
  nights: number;
  quantity: number;
  guests: number;
  unitPrice: number;
  originalUnitPrice: number;
  discountPerUnit: number;
  securityDeposit: number;
  availableUnits: number;
  serviceFeePercent?: number;
  gstPercent?: number;
}): PriceQuoteBreakdown {
  const durationUnits =
    params.billingUnit === 'month'
      ? Math.max(1, Math.round(params.nights / 30))
      : Math.max(1, params.nights);
  const feeRate = (params.serviceFeePercent ?? 3) / 100;
  const gstRate = (params.gstPercent ?? 18) / 100;
  const baseAmount = Math.round(params.unitPrice * durationUnits * params.quantity);
  const serviceFee = Math.round(baseAmount * feeRate);
  const gstAmount = Math.round(serviceFee * gstRate);
  const depositAmount =
    params.billingUnit === 'month'
      ? Math.round(Math.max(0, params.securityDeposit) * params.quantity)
      : 0;
  const totalAmount = baseAmount + serviceFee + gstAmount + depositAmount;

  return {
    propertyId: params.propertyId,
    roomId: params.roomId,
    billingUnit: params.billingUnit,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    nights: params.nights,
    durationUnits,
    quantity: params.quantity,
    guests: params.guests,
    unitPrice: params.unitPrice,
    originalUnitPrice: params.originalUnitPrice,
    discountPerUnit: params.discountPerUnit,
    baseAmount,
    serviceFee,
    gstAmount,
    depositAmount,
    totalAmount,
    availableUnits: params.availableUnits,
    isAvailableForDates: params.availableUnits >= params.quantity,
  };
}

export function buildOccupancySqlClause(hasDates: boolean): string {
  if (!hasDates) {
    return `
      COALESCE((
        SELECT SUM(b.quantity)::int
        FROM public.bookings b
        WHERE b.room_id = r.id
          AND (
            (b.booking_status = 'confirmed' AND b.check_out >= CURRENT_DATE)
            OR (b.booking_status = 'payment_pending' AND (b.hold_expires_at IS NULL OR b.hold_expires_at > NOW()))
          )
      ), 0) AS booked_units,
      COALESCE((
        SELECT SUM(h.quantity)::int
        FROM public.inventory_holds h
        WHERE h.room_id = r.id
          AND h.hold_status = 'active'
          AND h.expires_at > NOW()
          AND (
            h.booking_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM public.bookings b2
              WHERE b2.id = h.booking_id
                AND b2.booking_status IN ('confirmed', 'payment_pending')
            )
          )
      ), 0) AS standalone_held_units
    `;
  }

  return `
    COALESCE((
      SELECT SUM(b.quantity)::int
      FROM public.bookings b
      WHERE b.room_id = r.id
        AND b.check_in < $2::date
        AND b.check_out > $1::date
        AND (
          b.booking_status = 'confirmed'
          OR (b.booking_status = 'payment_pending' AND (b.hold_expires_at IS NULL OR b.hold_expires_at > NOW()))
        )
    ), 0) AS booked_units,
    COALESCE((
      SELECT SUM(h.quantity)::int
      FROM public.inventory_holds h
      WHERE h.room_id = r.id
        AND h.hold_status = 'active'
        AND h.expires_at > NOW()
        AND h.check_in < $2::date
        AND h.check_out > $1::date
        AND (
          h.booking_id IS NULL
          OR NOT EXISTS (
            SELECT 1 FROM public.bookings b2
            WHERE b2.id = h.booking_id
              AND b2.booking_status IN ('confirmed', 'payment_pending')
          )
        )
    ), 0) AS standalone_held_units
  `;
}

async function hydrateProperties(
  propRows: RawPropertyRow[],
  dateRange?: { checkIn: string; checkOut: string } | null
): Promise<Property[]> {
  if (propRows.length === 0) return [];
  const propertyIds = propRows.map((p) => p.id);

  const occupancySql = buildOccupancySqlClause(Boolean(dateRange));
  const roomQueryParams: unknown[] = dateRange
    ? [dateRange.checkIn, dateRange.checkOut, propertyIds]
    : [propertyIds];
  const propertyArrayParamIdx = dateRange ? '$3' : '$1';

  const [propImagesRes, roomsRes] = await Promise.all([
    query<RawImageRow>(
      `SELECT property_id AS entity_id, image_url, caption, display_order, is_cover
       FROM public.property_images
       WHERE property_id = ANY($1::uuid[])
       ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
      [propertyIds]
    ),
    query<RawRoomRow>(
      `SELECT
         r.id, r.property_id, r.room_name, r.description, r.room_type,
         r.capacity, r.total_units, r.price_per_night, r.discount_price,
         r.amenities, r.is_available, r.billing_unit,
         ${occupancySql}
       FROM public.rooms r
       WHERE r.property_id = ANY(${propertyArrayParamIdx}::uuid[])
       ORDER BY COALESCE(r.discount_price, r.price_per_night) ASC, r.created_at ASC`,
      roomQueryParams
    ),
  ]);

  const roomIds = roomsRes.rows.map((r) => r.id);
  const [roomImagesRes, roomAmenitiesRes] =
    roomIds.length > 0
      ? await Promise.all([
          query<RawImageRow>(
            `SELECT room_id AS entity_id, image_url, caption, display_order, is_cover
             FROM public.room_images
             WHERE room_id = ANY($1::uuid[])
             ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
            [roomIds]
          ),
          query<RawRoomAmenityRow>(
            `SELECT room_id, label
             FROM public.room_amenities
             WHERE room_id = ANY($1::uuid[])`,
            [roomIds]
          ),
        ])
      : [{ rows: [] as RawImageRow[] }, { rows: [] as RawRoomAmenityRow[] }];

  const propImagesMap = new Map<string, string[]>();
  for (const img of propImagesRes.rows) {
    const resolved = resolveStorageImageUrl(img.image_url);
    const list = propImagesMap.get(img.entity_id) || [];
    if (!list.includes(resolved)) list.push(resolved);
    propImagesMap.set(img.entity_id, list);
  }

  const roomImagesMap = new Map<string, string[]>();
  for (const img of roomImagesRes.rows) {
    const resolved = resolveStorageImageUrl(img.image_url);
    const list = roomImagesMap.get(img.entity_id) || [];
    if (!list.includes(resolved)) list.push(resolved);
    roomImagesMap.set(img.entity_id, list);
  }

  const roomAmenitiesMap = new Map<string, string[]>();
  for (const am of roomAmenitiesRes.rows) {
    const list = roomAmenitiesMap.get(am.room_id) || [];
    if (am.label && !list.includes(am.label)) list.push(am.label);
    roomAmenitiesMap.set(am.room_id, list);
  }

  const roomsByProp = new Map<string, RoomInventory[]>();
  for (const r of roomsRes.rows) {
    const pricing = getEffectiveRoomPricing(r);
    const totalUnits = Math.max(1, Number(r.total_units) || 1);
    const occupied = Math.max(0, Number(r.booked_units || 0) + Number(r.standalone_held_units || 0));
    const availableUnits = r.is_available ? Math.max(0, totalUnits - occupied) : 0;
    const billingUnit: 'night' | 'month' = r.billing_unit === 'month' ? 'month' : 'night';
    const mergedHighlights = Array.from(
      new Set([
        ...(Array.isArray(r.amenities) ? r.amenities : []),
        ...(roomAmenitiesMap.get(r.id) || []),
      ])
    ).filter(Boolean);

    const room: RoomInventory = {
      id: r.id,
      title: r.room_name,
      description: r.description || undefined,
      roomType: r.room_type || undefined,
      occupancyLabel: `Up to ${r.capacity} ${r.capacity === 1 ? 'Guest' : 'Guests'}`,
      maxGuests: Math.max(1, Number(r.capacity) || 1),
      price: pricing.unitPrice,
      originalPrice: pricing.discountPerUnit > 0 ? pricing.originalUnitPrice : undefined,
      discountPrice: pricing.discountPerUnit > 0 ? pricing.unitPrice : null,
      billingUnit,
      availableUnits,
      totalUnits,
      highlights: mergedHighlights.length > 0 ? mergedHighlights : ['Verified room unit'],
      images: roomImagesMap.get(r.id) || [],
    };

    const existing = roomsByProp.get(r.property_id) || [];
    existing.push(room);
    roomsByProp.set(r.property_id, existing);
  }

  return propRows.map((p) => {
    const propRooms = roomsByProp.get(p.id) || [];
    const availableRooms = propRooms.filter((r) => r.availableUnits > 0);
    const referenceRooms = availableRooms.length > 0 ? availableRooms : propRooms;
    const minRoom =
      referenceRooms.length > 0
        ? referenceRooms.reduce((min, cur) => (cur.price < min.price ? cur : min), referenceRooms[0])
        : null;
    const maxGuests =
      propRooms.length > 0
        ? Math.max(...propRooms.map((r) => r.maxGuests))
        : 2;

    const images: string[] = [];
    if (p.cover_image_url) {
      images.push(resolveStorageImageUrl(p.cover_image_url));
    }
    for (const img of propImagesMap.get(p.id) || []) {
      if (!images.includes(img)) images.push(img);
    }
    if (images.length === 0) {
      images.push(resolveStorageImageUrl(null));
    }

    const bookingMode: BookingMode =
      p.booking_mode === 'instant' ? 'instant' : 'owner_approval';
    const categoryName = p.category_name || p.property_type || 'Rooms';

    return {
      id: p.id,
      ownerId: '', // Kept private on public property objects; backend resolves owner_id from DB
      ownerName: p.owner_name || 'Verified Host',
      name: p.property_name || p.title,
      area: p.neighborhood as VizagArea,
      city: (p.city || 'Visakhapatnam') as 'Visakhapatnam',
      address: p.address,
      coordinates: {
        lat: Number(p.latitude) || 17.7368,
        lng: Number(p.longitude) || 83.3185,
      },
      category: categoryName as Property['category'],
      propertyType: p.property_type || categoryName,
      status:
        p.listing_status === 'published'
          ? 'published'
          : p.listing_status === 'draft'
            ? 'draft'
            : 'paused',
      verified: p.verification_status === 'verified',
      bookingMode,
      price: minRoom ? minRoom.price : 0,
      originalPrice: minRoom?.originalPrice,
      billingUnit: minRoom ? minRoom.billingUnit : 'night',
      securityDeposit: Math.max(0, Number(p.security_deposit) || 0),
      maxGuests,
      description: p.description || `${categoryName} in ${p.neighborhood}, ${p.city}.`,
      amenities: Array.isArray(p.amenities) ? p.amenities : [],
      rules: Array.isArray(p.rules) ? p.rules : [],
      policies: Array.isArray(p.policies) ? p.policies : [],
      images,
      rooms: propRooms,
      rating: Number(p.average_rating || 0),
      reviewCount: Number(p.review_count || 0),
      createdAt:
        p.created_at instanceof Date ? p.created_at.toISOString() : String(p.created_at),
    };
  });
}

export async function getCategoriesFromSupabase(): Promise<PropertyCategoryOption[]> {
  const res = await query<PropertyCategoryOption>(
    `SELECT id, name, slug, description, icon
     FROM public.property_categories
     ORDER BY name ASC`
  );
  return res.rows;
}

export async function getNeighborhoodsFromSupabase(): Promise<NeighborhoodOption[]> {
  const res = await query<NeighborhoodOption>(
    `SELECT id, name, city, state
     FROM public.neighborhoods
     ORDER BY name ASC`
  );
  return res.rows;
}

export async function getPlatformStatsFromSupabase(): Promise<PlatformStats> {
  await expireStaleHoldsAndPendingPayments();

  const [propsRes, hoodsRes, catsRes, reviewsRes, bookingsRes] = await Promise.all([
    query<{
      id: string;
      neighborhood: string;
      category_name: string | null;
      property_type: string | null;
      average_rating: string | number | null;
    }>(
      `SELECT p.id, p.neighborhood, pc.name AS category_name, p.property_type, p.average_rating
       FROM public.properties p
       LEFT JOIN public.property_categories pc ON pc.id = p.category_id
       WHERE p.listing_status = 'published'
         AND p.verification_status = 'verified'
         AND EXISTS (
           SELECT 1 FROM public.rooms r
           WHERE r.property_id = p.id AND r.is_available = true AND r.total_units > 0
         )`
    ),
    query<{ name: string }>(`SELECT name FROM public.neighborhoods ORDER BY name ASC`),
    query<{ name: string }>(`SELECT name FROM public.property_categories ORDER BY name ASC`),
    query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM public.reviews WHERE COALESCE(is_hidden, false) = false`),
    query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM public.bookings
       WHERE booking_status IN ('confirmed', 'completed')`
    ),
  ]);

  const areaCounts: Record<string, number> = {};
  for (const h of hoodsRes.rows) {
    areaCounts[h.name] = 0;
  }
  const categoryCounts: Record<string, number> = {};
  for (const c of catsRes.rows) {
    categoryCounts[c.name] = 0;
  }

  let ratingSum = 0;
  let ratedCount = 0;
  for (const p of propsRes.rows) {
    areaCounts[p.neighborhood] = (areaCounts[p.neighborhood] || 0) + 1;
    const cat = p.category_name || p.property_type || 'Rooms';
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    const r = Number(p.average_rating || 0);
    if (r > 0) {
      ratingSum += r;
      ratedCount += 1;
    }
  }

  const eligibleCount = propsRes.rows.length;
  return {
    publishedProperties: eligibleCount,
    verifiedProperties: eligibleCount,
    totalReviews: Number(reviewsRes.rows[0]?.total || 0),
    averageRating: ratedCount > 0 ? Number((ratingSum / ratedCount).toFixed(1)) : 0,
    completedAndConfirmedBookings: Number(bookingsRes.rows[0]?.total || 0),
    areaCounts,
    categoryCounts,
  };
}

export async function searchPublishedPropertiesFromSupabase(
  filters: PropertySearchFilters
): Promise<{
  properties: Property[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  await expireStaleHoldsAndPendingPayments();

  let dateRange: { checkIn: string; checkOut: string; nights: number } | null = null;
  if (filters.checkIn && filters.checkOut) {
    dateRange = validateDateRange(filters.checkIn, filters.checkOut);
  } else if (filters.checkIn || filters.checkOut) {
    throw new MarketplaceError(
      'Both check-in and check-out dates are required to check date availability.',
      400,
      'INCOMPLETE_DATES'
    );
  }

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(filters.limit) || 24));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conditions: string[] = [
    `p.listing_status = 'published'`,
    `p.verification_status = 'verified'`,
  ];

  const addParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (filters.city && filters.city.trim() && filters.city.trim().toLowerCase() !== 'all') {
    const pIdx = addParam(filters.city.trim());
    conditions.push(`LOWER(p.city) = LOWER(${pIdx})`);
  }

  if (
    filters.neighborhood &&
    filters.neighborhood.trim() &&
    filters.neighborhood !== 'Visakhapatnam' &&
    filters.neighborhood !== 'All Areas'
  ) {
    const pIdx = addParam(filters.neighborhood.trim());
    conditions.push(`LOWER(p.neighborhood) = LOWER(${pIdx})`);
  }

  if (
    filters.category &&
    filters.category.trim() &&
    filters.category !== 'All Types'
  ) {
    const cat = filters.category.trim();
    if (cat.toLowerCase() === 'pgs & hostels') {
      conditions.push(
        `(LOWER(COALESCE(pc.name, '')) IN ('pgs', 'hostels') OR LOWER(COALESCE(pc.slug, '')) IN ('pgs', 'hostels') OR LOWER(COALESCE(p.property_type, '')) IN ('pgs', 'hostels', 'pg'))`
      );
    } else {
      const pIdx = addParam(cat);
      conditions.push(
        `(LOWER(COALESCE(pc.name, '')) = LOWER(${pIdx}) OR LOWER(COALESCE(pc.slug, '')) = LOWER(${pIdx}) OR LOWER(COALESCE(p.property_type, '')) = LOWER(${pIdx}))`
      );
    }
  }

  if (filters.propertyType && filters.propertyType.trim() && filters.propertyType !== 'All Types') {
    const pIdx = addParam(filters.propertyType.trim());
    conditions.push(
      `(LOWER(COALESCE(p.property_type, '')) = LOWER(${pIdx}) OR LOWER(COALESCE(pc.name, '')) = LOWER(${pIdx}))`
    );
  }

  if (filters.q && filters.q.trim()) {
    const pIdx = addParam(`%${filters.q.trim()}%`);
    conditions.push(
      `(p.title ILIKE ${pIdx} OR COALESCE(p.property_name, '') ILIKE ${pIdx} OR COALESCE(p.description, '') ILIKE ${pIdx} OR p.neighborhood ILIKE ${pIdx} OR p.address ILIKE ${pIdx} OR COALESCE(pc.name, '') ILIKE ${pIdx})`
    );
  }

  if (filters.bookingMode === 'instant' || filters.bookingMode === 'owner_approval') {
    const pIdx = addParam(filters.bookingMode);
    conditions.push(`p.booking_mode = ${pIdx}`);
  }

  if (typeof filters.minRating === 'number' && filters.minRating > 0) {
    const pIdx = addParam(filters.minRating);
    conditions.push(`COALESCE(p.average_rating, 0) >= ${pIdx}`);
  }

  if (Array.isArray(filters.amenities) && filters.amenities.length > 0) {
    const normalizedAmenities = filters.amenities.map((a) => a.trim().toLowerCase()).filter(Boolean);
    if (normalizedAmenities.length > 0) {
      const pIdx = addParam(normalizedAmenities);
      conditions.push(
        `EXISTS (
          SELECT 1 FROM unnest(p.amenities) AS pa
          WHERE LOWER(pa) = ANY(${pIdx}::text[])
        )`
      );
    }
  }

  // Room-level eligibility (guests, quantity, price range, date availability)
  const requestedGuests = Math.max(1, Number(filters.guests) || 1);
  const requestedQty = Math.max(1, Number(filters.quantity) || 1);
  const roomConds: string[] = [
    `r.property_id = p.id`,
    `r.is_available = true`,
    `r.capacity >= ${addParam(requestedGuests)}`,
    `r.total_units >= ${addParam(requestedQty)}`,
  ];

  if (typeof filters.minPrice === 'number' && filters.minPrice > 0) {
    roomConds.push(`COALESCE(NULLIF(r.discount_price, 0), r.price_per_night) >= ${addParam(filters.minPrice)}`);
  }
  if (typeof filters.maxPrice === 'number' && filters.maxPrice > 0) {
    roomConds.push(`COALESCE(NULLIF(r.discount_price, 0), r.price_per_night) <= ${addParam(filters.maxPrice)}`);
  }

  if (dateRange) {
    const inIdx = addParam(dateRange.checkIn);
    const outIdx = addParam(dateRange.checkOut);
    const qtyIdx = addParam(requestedQty);
    roomConds.push(`(
      r.total_units - COALESCE((
        SELECT SUM(b.quantity)::int
        FROM public.bookings b
        WHERE b.room_id = r.id
          AND b.check_in < ${outIdx}::date
          AND b.check_out > ${inIdx}::date
          AND (
            b.booking_status = 'confirmed'
            OR (b.booking_status = 'payment_pending' AND (b.hold_expires_at IS NULL OR b.hold_expires_at > NOW()))
          )
      ), 0) - COALESCE((
        SELECT SUM(h.quantity)::int
        FROM public.inventory_holds h
        WHERE h.room_id = r.id
          AND h.hold_status = 'active'
          AND h.expires_at > NOW()
          AND h.check_in < ${outIdx}::date
          AND h.check_out > ${inIdx}::date
          AND (
            h.booking_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM public.bookings b2
              WHERE b2.id = h.booking_id
                AND b2.booking_status IN ('confirmed', 'payment_pending')
            )
          )
      ), 0)
    ) >= ${qtyIdx}`);
  }

  conditions.push(`EXISTS (SELECT 1 FROM public.rooms r WHERE ${roomConds.join(' AND ')})`);

  let orderBy = `COALESCE(p.average_rating, 0) DESC, COALESCE(p.review_count, 0) DESC, p.created_at DESC`;
  if (filters.sort === 'price_asc') {
    orderBy = `min_room_price ASC, COALESCE(p.average_rating, 0) DESC`;
  } else if (filters.sort === 'price_desc') {
    orderBy = `min_room_price DESC, COALESCE(p.average_rating, 0) DESC`;
  } else if (filters.sort === 'rating') {
    orderBy = `COALESCE(p.average_rating, 0) DESC, COALESCE(p.review_count, 0) DESC`;
  } else if (filters.sort === 'most_reviewed') {
    orderBy = `COALESCE(p.review_count, 0) DESC, COALESCE(p.average_rating, 0) DESC`;
  }

  const whereClause = conditions.join(' AND ');

  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.properties p
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     WHERE ${whereClause}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<RawPropertyRow & { min_room_price: string | number | null }>(
    `SELECT
       p.id, p.owner_id, u.full_name AS owner_name, p.category_id,
       pc.name AS category_name, pc.slug AS category_slug,
       p.title, p.description, p.property_name, p.property_type,
       p.address, p.neighborhood, p.city, p.state, p.country, p.postal_code,
       p.latitude, p.longitude, p.cover_image_url, p.amenities,
       p.verification_status, p.listing_status, p.average_rating, p.review_count,
       p.booking_mode, p.security_deposit, p.rules, p.policies, p.created_at,
       (
         SELECT MIN(COALESCE(NULLIF(r2.discount_price, 0), r2.price_per_night))
         FROM public.rooms r2
         WHERE r2.property_id = p.id AND r2.is_available = true
       ) AS min_room_price
     FROM public.properties p
     LEFT JOIN public.users u ON u.id = p.owner_id
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     WHERE ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  const properties = await hydrateProperties(listRes.rows, dateRange);
  return {
    properties,
    pagination: { page, limit, total, totalPages },
  };
}

export async function getPublishedPropertyDetailsFromSupabase(
  propertyId: string,
  dateInput?: { checkIn?: string; checkOut?: string }
): Promise<{ property: Property; reviews: PropertyReview[] } | null> {
  if (!isValidUuid(propertyId)) return null;
  await expireStaleHoldsAndPendingPayments();

  let dateRange: { checkIn: string; checkOut: string } | null = null;
  if (dateInput?.checkIn && dateInput?.checkOut) {
    const validated = validateDateRange(dateInput.checkIn, dateInput.checkOut);
    dateRange = { checkIn: validated.checkIn, checkOut: validated.checkOut };
  }

  const propRes = await query<RawPropertyRow>(
    `SELECT
       p.id, p.owner_id, u.full_name AS owner_name, p.category_id,
       pc.name AS category_name, pc.slug AS category_slug,
       p.title, p.description, p.property_name, p.property_type,
       p.address, p.neighborhood, p.city, p.state, p.country, p.postal_code,
       p.latitude, p.longitude, p.cover_image_url, p.amenities,
       p.verification_status, p.listing_status, p.average_rating, p.review_count,
       p.booking_mode, p.security_deposit, p.rules, p.policies, p.created_at
     FROM public.properties p
     LEFT JOIN public.users u ON u.id = p.owner_id
     LEFT JOIN public.property_categories pc ON pc.id = p.category_id
     WHERE p.id = $1
       AND p.listing_status = 'published'
       AND p.verification_status = 'verified'
     LIMIT 1`,
    [propertyId]
  );

  if (propRes.rows.length === 0) return null;

  const [hydrated, reviews] = await Promise.all([
    hydrateProperties(propRes.rows, dateRange),
    getPropertyReviewsFromSupabase(propertyId),
  ]);

  return {
    property: hydrated[0],
    reviews,
  };
}

export async function getPropertyReviewsFromSupabase(
  propertyId: string
): Promise<PropertyReview[]> {
  if (!isValidUuid(propertyId)) return [];
  const res = await query<{
    id: string;
    property_id: string;
    booking_id: string | null;
    customer_id: string;
    author_name: string | null;
    rating: number;
    review_text: string | null;
    is_verified_guest: boolean;
    created_at: string | Date;
  }>(
    `SELECT
       rv.id, rv.property_id, rv.booking_id, rv.customer_id,
       u.full_name AS author_name, rv.rating, rv.review_text,
       rv.is_verified_guest, rv.created_at
     FROM public.reviews rv
     LEFT JOIN public.users u ON u.id = rv.customer_id
     WHERE rv.property_id = $1
       AND COALESCE(rv.is_hidden, false) = false
     ORDER BY rv.created_at DESC`,
    [propertyId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    propertyId: r.property_id,
    bookingId: r.booking_id || undefined,
    userId: r.customer_id,
    authorName: r.author_name || 'Verified Guest',
    rating: Number(r.rating),
    comment: r.review_text || '',
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    verifiedStay: Boolean(r.is_verified_guest),
  }));
}

export async function checkAvailabilityAndQuote(params: {
  propertyId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  quantity: number;
}): Promise<PriceQuoteBreakdown> {
  if (!isValidUuid(params.propertyId) || !isValidUuid(params.roomId)) {
    throw new MarketplaceError('Invalid property or room identifier.', 400, 'INVALID_ID');
  }
  const { checkIn, checkOut, nights } = validateDateRange(params.checkIn, params.checkOut);
  const guests = Math.max(1, Math.floor(Number(params.guests) || 1));
  const quantity = Math.max(1, Math.floor(Number(params.quantity) || 1));

  await expireStaleHoldsAndPendingPayments();

  const res = await query<{
    room_id: string;
    capacity: number;
    total_units: number;
    price_per_night: string | number;
    discount_price: string | number | null;
    is_available: boolean;
    billing_unit: string | null;
    security_deposit: string | number | null;
    booked_units: number;
    standalone_held_units: number;
  }>(
    `SELECT
       r.id AS room_id, r.capacity, r.total_units, r.price_per_night,
       r.discount_price, r.is_available, r.billing_unit,
       p.security_deposit,
       ${buildOccupancySqlClause(true)}
     FROM public.rooms r
     JOIN public.properties p ON p.id = r.property_id
     WHERE r.id = $3
       AND p.id = $4
       AND p.listing_status = 'published'
       AND p.verification_status = 'verified'
     LIMIT 1`,
    [checkIn, checkOut, params.roomId, params.propertyId]
  );

  if (res.rows.length === 0) {
    throw new MarketplaceError('Property or room not found.', 404, 'NOT_FOUND');
  }

  const row = res.rows[0];
  if (guests > row.capacity * quantity) {
    throw new MarketplaceError(
      `Selected room configuration supports up to ${row.capacity * quantity} guests (${row.capacity} per unit).`,
      400,
      'CAPACITY_EXCEEDED'
    );
  }

  const occupied = Number(row.booked_units || 0) + Number(row.standalone_held_units || 0);
  const availableUnits = row.is_available
    ? Math.max(0, Number(row.total_units) - occupied)
    : 0;
  const pricing = getEffectiveRoomPricing(row);
  const billingUnit: 'night' | 'month' = row.billing_unit === 'month' ? 'month' : 'night';
  const rules = await getRuntimePlatformRules();

  return calculateAuthoritativeQuote({
    propertyId: params.propertyId,
    roomId: params.roomId,
    billingUnit,
    checkIn,
    checkOut,
    nights,
    quantity,
    guests,
    unitPrice: pricing.unitPrice,
    originalUnitPrice: pricing.originalUnitPrice,
    discountPerUnit: pricing.discountPerUnit,
    securityDeposit: Number(row.security_deposit || 0),
    availableUnits,
    serviceFeePercent: rules.serviceFeePercent,
    gstPercent: rules.gstPercent,
  });
}

// --- FAVORITES ---
export async function getCustomerFavorites(customerId: string): Promise<{
  favoriteIds: string[];
  properties: Property[];
  savedSearches: SavedSearch[];
}> {
  await expireStaleHoldsAndPendingPayments();

  const [favRes, savedSearches] = await Promise.all([
    query<RawPropertyRow>(
      `SELECT
         p.id, p.owner_id, u.full_name AS owner_name, p.category_id,
         pc.name AS category_name, pc.slug AS category_slug,
         p.title, p.description, p.property_name, p.property_type,
         p.address, p.neighborhood, p.city, p.state, p.country, p.postal_code,
         p.latitude, p.longitude, p.cover_image_url, p.amenities,
         p.verification_status, p.listing_status, p.average_rating, p.review_count,
         p.booking_mode, p.security_deposit, p.rules, p.policies, p.created_at
       FROM public.favorites f
       JOIN public.properties p ON p.id = f.property_id
       LEFT JOIN public.users u ON u.id = p.owner_id
       LEFT JOIN public.property_categories pc ON pc.id = p.category_id
       WHERE f.customer_id = $1
         AND p.listing_status = 'published'
         AND p.verification_status = 'verified'
       ORDER BY f.created_at DESC`,
      [customerId]
    ),
    getCustomerSavedSearches(customerId),
  ]);

  const properties = await hydrateProperties(favRes.rows, null);
  return {
    favoriteIds: properties.map((p) => p.id),
    properties,
    savedSearches,
  };
}

export async function isPropertyFavorited(
  customerId: string,
  propertyId: string
): Promise<boolean> {
  if (!isValidUuid(propertyId)) return false;
  const res = await query<{ id: string }>(
    `SELECT id FROM public.favorites WHERE customer_id = $1 AND property_id = $2 LIMIT 1`,
    [customerId, propertyId]
  );
  return res.rows.length > 0;
}

export async function toggleCustomerFavorite(
  customerId: string,
  propertyId: string
): Promise<{ favoriteIds: string[]; saved: boolean }> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Valid propertyId is required.', 400, 'INVALID_ID');
  }

  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM public.favorites WHERE customer_id = $1 AND property_id = $2 LIMIT 1`,
      [customerId, propertyId]
    );

    let saved = false;
    if (existing.rows.length > 0) {
      await client.query(`DELETE FROM public.favorites WHERE id = $1 AND customer_id = $2`, [
        existing.rows[0].id,
        customerId,
      ]);
      saved = false;
    } else {
      const propCheck = await client.query<{ id: string }>(
        `SELECT id FROM public.properties
         WHERE id = $1 AND listing_status = 'published' AND verification_status = 'verified'
         LIMIT 1`,
        [propertyId]
      );
      if (propCheck.rows.length === 0) {
        throw new MarketplaceError('Property not found or unavailable.', 404, 'NOT_FOUND');
      }
      await client.query(
        `INSERT INTO public.favorites (customer_id, property_id)
         VALUES ($1, $2)
         ON CONFLICT (customer_id, property_id) DO NOTHING`,
        [customerId, propertyId]
      );
      saved = true;
    }

    const listRes = await client.query<{ property_id: string }>(
      `SELECT property_id FROM public.favorites WHERE customer_id = $1 ORDER BY created_at DESC`,
      [customerId]
    );
    return {
      favoriteIds: listRes.rows.map((r) => r.property_id),
      saved,
    };
  });
}

// --- SAVED SEARCHES ---
function mapSavedSearchRow(row: {
  id: string;
  customer_id: string;
  search_name: string | null;
  search_filters: Record<string, unknown> | null;
  created_at: string | Date;
  updated_at: string | Date;
}): SavedSearch {
  const f = (row.search_filters && typeof row.search_filters === 'object'
    ? row.search_filters
    : {}) as Record<string, unknown>;
  const area = typeof f.area === 'string' && f.area ? f.area : 'Visakhapatnam';
  const category = typeof f.category === 'string' && f.category ? f.category : 'All Types';
  const maxBudget = Number(f.maxBudget) > 0 ? Number(f.maxBudget) : 40000;
  const guests = Number(f.guests) > 0 ? Number(f.guests) : 1;

  return {
    id: row.id,
    userId: row.customer_id,
    label: row.search_name || `${area} · ${category}`,
    area,
    category,
    maxBudget,
    guests,
    filters: f,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function getCustomerSavedSearches(customerId: string): Promise<SavedSearch[]> {
  const res = await query<{
    id: string;
    customer_id: string;
    search_name: string | null;
    search_filters: Record<string, unknown>;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT id, customer_id, search_name, search_filters, created_at, updated_at
     FROM public.saved_searches
     WHERE customer_id = $1
     ORDER BY updated_at DESC, created_at DESC`,
    [customerId]
  );
  return res.rows.map(mapSavedSearchRow);
}

export async function createCustomerSavedSearch(
  customerId: string,
  input: {
    label?: unknown;
    searchName?: unknown;
    area?: unknown;
    category?: unknown;
    maxBudget?: unknown;
    minPrice?: unknown;
    minRating?: unknown;
    guests?: unknown;
    quantity?: unknown;
    checkIn?: unknown;
    checkOut?: unknown;
    query?: unknown;
    bookingMode?: unknown;
    sort?: unknown;
    amenities?: unknown;
    filters?: unknown;
  }
): Promise<SavedSearch> {
  const rawFilters =
    input.filters && typeof input.filters === 'object'
      ? (input.filters as Record<string, unknown>)
      : {};
  const area =
    typeof (input.area ?? rawFilters.area) === 'string' && String(input.area ?? rawFilters.area).trim()
      ? String(input.area ?? rawFilters.area).trim()
      : 'Visakhapatnam';
  const category =
    typeof (input.category ?? rawFilters.category) === 'string' &&
    String(input.category ?? rawFilters.category).trim()
      ? String(input.category ?? rawFilters.category).trim()
      : 'All Types';
  const maxBudget = Number(input.maxBudget ?? rawFilters.maxBudget) || 40000;
  const guests = Math.max(1, Number(input.guests ?? rawFilters.guests) || 1);
  const quantity = Math.max(1, Number(input.quantity ?? rawFilters.quantity) || 1);

  const filtersJson: Record<string, unknown> = {
    area,
    category,
    maxBudget,
    guests,
    quantity,
    ...(typeof (input.minPrice ?? rawFilters.minPrice) === 'number'
      ? { minPrice: Number(input.minPrice ?? rawFilters.minPrice) }
      : {}),
    ...(typeof (input.minRating ?? rawFilters.minRating) === 'number'
      ? { minRating: Number(input.minRating ?? rawFilters.minRating) }
      : {}),
    ...(typeof (input.checkIn ?? rawFilters.checkIn) === 'string'
      ? { checkIn: String(input.checkIn ?? rawFilters.checkIn) }
      : {}),
    ...(typeof (input.checkOut ?? rawFilters.checkOut) === 'string'
      ? { checkOut: String(input.checkOut ?? rawFilters.checkOut) }
      : {}),
    ...(typeof (input.query ?? rawFilters.query) === 'string'
      ? { query: String(input.query ?? rawFilters.query) }
      : {}),
    ...(typeof (input.bookingMode ?? rawFilters.bookingMode) === 'string'
      ? { bookingMode: String(input.bookingMode ?? rawFilters.bookingMode) }
      : {}),
    ...(typeof (input.sort ?? rawFilters.sort) === 'string'
      ? { sort: String(input.sort ?? rawFilters.sort) }
      : {}),
    ...(Array.isArray(input.amenities ?? rawFilters.amenities)
      ? { amenities: input.amenities ?? rawFilters.amenities }
      : {}),
  };

  const nameRaw = input.searchName ?? input.label;
  const searchName =
    typeof nameRaw === 'string' && nameRaw.trim()
      ? nameRaw.trim().slice(0, 120)
      : `${area} · ${category}`;

  const res = await query<{
    id: string;
    customer_id: string;
    search_name: string | null;
    search_filters: Record<string, unknown>;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `INSERT INTO public.saved_searches (customer_id, search_name, search_filters)
     VALUES ($1, $2, $3::jsonb)
     RETURNING id, customer_id, search_name, search_filters, created_at, updated_at`,
    [customerId, searchName, JSON.stringify(filtersJson)]
  );

  return mapSavedSearchRow(res.rows[0]);
}

export async function updateCustomerSavedSearch(
  customerId: string,
  searchId: string,
  input: { label?: unknown; searchName?: unknown; filters?: unknown }
): Promise<SavedSearch | null> {
  if (!isValidUuid(searchId)) return null;
  const existing = await query<{
    id: string;
    search_name: string | null;
    search_filters: Record<string, unknown>;
  }>(
    `SELECT id, search_name, search_filters
     FROM public.saved_searches
     WHERE id = $1 AND customer_id = $2
     LIMIT 1`,
    [searchId, customerId]
  );
  if (existing.rows.length === 0) return null;

  const rawName = input.searchName ?? input.label;
  const nextName =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim().slice(0, 120)
      : existing.rows[0].search_name;
  const nextFilters =
    input.filters && typeof input.filters === 'object'
      ? { ...existing.rows[0].search_filters, ...(input.filters as Record<string, unknown>) }
      : existing.rows[0].search_filters;

  const res = await query<{
    id: string;
    customer_id: string;
    search_name: string | null;
    search_filters: Record<string, unknown>;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `UPDATE public.saved_searches
     SET search_name = $1,
         search_filters = $2::jsonb,
         updated_at = NOW()
     WHERE id = $3 AND customer_id = $4
     RETURNING id, customer_id, search_name, search_filters, created_at, updated_at`,
    [nextName, JSON.stringify(nextFilters), searchId, customerId]
  );

  return res.rows[0] ? mapSavedSearchRow(res.rows[0]) : null;
}

export async function deleteCustomerSavedSearch(
  customerId: string,
  searchId: string
): Promise<boolean> {
  if (!isValidUuid(searchId)) return false;
  const res = await query<{ id: string }>(
    `DELETE FROM public.saved_searches
     WHERE id = $1 AND customer_id = $2
     RETURNING id`,
    [searchId, customerId]
  );
  return res.rows.length > 0;
}

// --- BOOKINGS, RECEIPTS, NOTIFICATIONS ---
export interface RawBookingRow {
  id: string;
  booking_reference: string;
  customer_id: string;
  owner_id: string;
  property_id: string;
  room_id: string;
  check_in: string | Date;
  check_out: string | Date;
  quantity: number;
  guests: number;
  nights: number;
  price_per_night: string | number;
  subtotal: string | number;
  taxes: string | number;
  total_amount: string | number;
  booking_status: string;
  payment_status: string;
  approval_required: boolean;
  cancellation_reason: string | null;
  booking_mode: string | null;
  billing_unit: string | null;
  service_fee: string | number | null;
  deposit_amount: string | number | null;
  gst_amount: string | number | null;
  hold_expires_at: string | Date | null;
  payment_method: string | null;
  paid_at: string | Date | null;
  notes: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  property_name: string | null;
  property_cover: string | null;
  property_area: string | null;
  room_title: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  receipt_number: string | null;
  receipt_data: Record<string, unknown> | null;
  receipt_generated_at: string | Date | null;
  transaction_reference: string | null;
}

function toIsoDate(val: string | Date): string {
  if (val instanceof Date) return val.toISOString().split('T')[0];
  return String(val).split('T')[0];
}

function toIsoTimestamp(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function mapBookingRow(row: RawBookingRow): BookingRecord {
  const billingUnit: 'night' | 'month' = row.billing_unit === 'month' ? 'month' : 'night';
  const durationUnits =
    billingUnit === 'month'
      ? Math.max(1, Math.round(Number(row.nights) / 30))
      : Math.max(1, Number(row.nights) || 1);
  const serviceFee = Number(row.service_fee || 0);
  const gstAmount = Number(row.gst_amount ?? row.taxes ?? 0);
  const depositAmount = Number(row.deposit_amount || 0);

  return {
    id: row.id,
    referenceCode: row.booking_reference,
    propertyId: row.property_id,
    propertyName: row.property_name || 'Visakhapatnam Stay',
    propertyImage: resolveStorageImageUrl(row.property_cover),
    propertyArea: (row.property_area || 'Visakhapatnam') as VizagArea,
    roomId: row.room_id,
    roomTitle: row.room_title || 'Standard Unit',
    customerId: row.customer_id,
    customerName: row.customer_name || 'Guest',
    customerEmail: row.customer_email || '',
    customerPhone: row.customer_phone || '',
    ownerId: row.owner_id,
    checkIn: toIsoDate(row.check_in),
    checkOut: toIsoDate(row.check_out),
    guests: Number(row.guests) || 1,
    quantity: Number(row.quantity) || 1,
    stayUnits: durationUnits,
    nights: Number(row.nights) || 1,
    billingUnit,
    baseAmount: Number(row.subtotal) || 0,
    serviceFee,
    depositAmount,
    gstAmount,
    totalAmount: Number(row.total_amount) || 0,
    bookingMode: row.booking_mode === 'instant' ? 'instant' : 'owner_approval',
    status: row.booking_status as BookingStatus,
    paymentStatus: row.payment_status,
    approvalRequired: Boolean(row.approval_required),
    cancellationReason: row.cancellation_reason || null,
    holdExpiresAt: toIsoTimestamp(row.hold_expires_at),
    paymentId: row.transaction_reference || row.receipt_number || null,
    paymentMethod: row.payment_method || null,
    paidAt: toIsoTimestamp(row.paid_at),
    notes: row.notes || '',
    receipt: row.receipt_number
      ? {
          receiptNumber: row.receipt_number,
          generatedAt: toIsoTimestamp(row.receipt_generated_at) || new Date().toISOString(),
          data: row.receipt_data || {},
        }
      : null,
    createdAt: toIsoTimestamp(row.created_at) || new Date().toISOString(),
    updatedAt: toIsoTimestamp(row.updated_at) || new Date().toISOString(),
  };
}

export const BOOKING_SELECT_SQL = `
  SELECT
    b.*,
    COALESCE(p.property_name, p.title) AS property_name,
    COALESCE(
      p.cover_image_url,
      (SELECT pi.image_url FROM public.property_images pi WHERE pi.property_id = p.id ORDER BY pi.is_cover DESC, pi.display_order ASC LIMIT 1)
    ) AS property_cover,
    p.neighborhood AS property_area,
    r.room_name AS room_title,
    u.full_name AS customer_name,
    u.email AS customer_email,
    u.phone AS customer_phone,
    br.receipt_number,
    br.receipt_data,
    br.generated_at AS receipt_generated_at,
    pay.transaction_reference
  FROM public.bookings b
  JOIN public.properties p ON p.id = b.property_id
  JOIN public.rooms r ON r.id = b.room_id
  JOIN public.users u ON u.id = b.customer_id
  LEFT JOIN public.booking_receipts br ON br.booking_id = b.id
  LEFT JOIN LATERAL (
    SELECT transaction_reference
    FROM public.payments
    WHERE booking_id = b.id AND payment_status = 'successful'
    ORDER BY paid_at DESC NULLS LAST, created_at DESC
    LIMIT 1
  ) pay ON true
`;

export async function insertNotificationTx(
  client: PoolClient,
  input: {
    userId: string;
    type: string;
    title: string;
    message: string;
    relatedBookingId?: string | null;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO public.notifications (user_id, title, message, notification_type, related_booking_id, is_read)
     VALUES ($1, $2, $3, $4, $5, false)`,
    [
      input.userId,
      input.title,
      input.message,
      input.type,
      input.relatedBookingId || null,
    ]
  );
}

export async function getCustomerBookings(customerId: string): Promise<BookingRecord[]> {
  await expireStaleHoldsAndPendingPayments();
  const res = await query<RawBookingRow>(
    `${BOOKING_SELECT_SQL}
     WHERE b.customer_id = $1
     ORDER BY b.created_at DESC`,
    [customerId]
  );
  return res.rows.map(mapBookingRow);
}

export async function getCustomerBookingById(
  customerId: string,
  bookingId: string
): Promise<BookingRecord | null> {
  if (!isValidUuid(bookingId)) return null;
  await expireStaleHoldsAndPendingPayments();
  const res = await query<RawBookingRow>(
    `${BOOKING_SELECT_SQL}
     WHERE b.id = $1 AND b.customer_id = $2
     LIMIT 1`,
    [bookingId, customerId]
  );
  return res.rows[0] ? mapBookingRow(res.rows[0]) : null;
}

export async function createCustomerBooking(input: {
  customerId: string;
  propertyId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  quantity?: number;
  notes?: string;
}): Promise<BookingRecord> {
  if (!isValidUuid(input.propertyId) || !isValidUuid(input.roomId)) {
    throw new MarketplaceError('Invalid property or room ID.', 400, 'INVALID_ID');
  }
  const { checkIn, checkOut, nights } = validateDateRange(input.checkIn, input.checkOut);
  const guests = Math.max(1, Math.floor(Number(input.guests) || 1));
  const quantity = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 500) : '';

  const bookingId = await withTransaction(async (client) => {
    // Lock room row to prevent concurrent overbooking
    const roomLockRes = await client.query<{
      room_id: string;
      room_name: string;
      capacity: number;
      total_units: number;
      price_per_night: string | number;
      discount_price: string | number | null;
      is_available: boolean;
      billing_unit: string | null;
      property_id: string;
      owner_id: string;
      owner_name: string | null;
      property_title: string;
      property_name: string | null;
      booking_mode: string | null;
      security_deposit: string | number | null;
      listing_status: string;
      verification_status: string;
    }>(
      `SELECT
         r.id AS room_id, r.room_name, r.capacity, r.total_units,
         r.price_per_night, r.discount_price, r.is_available, r.billing_unit,
         p.id AS property_id, p.owner_id, u.full_name AS owner_name,
         p.title AS property_title, p.property_name, p.booking_mode,
         p.security_deposit, p.listing_status, p.verification_status
       FROM public.rooms r
       JOIN public.properties p ON p.id = r.property_id
       LEFT JOIN public.users u ON u.id = p.owner_id
       WHERE r.id = $1 AND p.id = $2
       FOR UPDATE OF r`,
      [input.roomId, input.propertyId]
    );

    if (roomLockRes.rows.length === 0) {
      throw new MarketplaceError('Property or room not found.', 404, 'NOT_FOUND');
    }

    const row = roomLockRes.rows[0];
    if (row.listing_status !== 'published' || row.verification_status !== 'verified') {
      throw new MarketplaceError('This property is not currently available for booking.', 409, 'PROPERTY_UNAVAILABLE');
    }
    if (!row.is_available) {
      throw new MarketplaceError('Selected room is currently paused by the host.', 409, 'ROOM_UNAVAILABLE');
    }
    if (guests > row.capacity * quantity) {
      throw new MarketplaceError(
        `Selected room unit supports up to ${row.capacity * quantity} guests.`,
        400,
        'CAPACITY_EXCEEDED'
      );
    }

    await expireStaleHoldsAndPendingPayments(client);

    // Prevent inventory hold starvation: limit concurrent active unpaid holds per customer
    const activeHoldsRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM public.bookings
       WHERE customer_id = $1
         AND booking_status = 'payment_pending'
         AND (hold_expires_at IS NULL OR hold_expires_at > NOW())`,
      [input.customerId]
    );
    if (Number(activeHoldsRes.rows[0]?.cnt || 0) >= 5) {
      void recordSecurityEvent({
        severity: 'medium',
        category: 'booking_fraud',
        eventType: 'EXCESSIVE_HOLDS_BLOCKED',
        title: 'Blocked excessive concurrent unpaid inventory holds',
        description: `Customer reached the maximum cap of 5 concurrent active payment_pending holds while booking room ${row.room_name}.`,
        userId: input.customerId,
        targetEntityType: 'property',
        targetEntityId: row.property_id,
      });
      throw new MarketplaceError(
        'You already have 5 active unpaid room holds. Complete or cancel an existing hold before creating another.',
        429,
        'HOLD_LIMIT_EXCEEDED'
      );
    }

    const occRes = await client.query<{ booked_units: number; standalone_held_units: number }>(
      `SELECT ${buildOccupancySqlClause(true)}
       FROM public.rooms r
       WHERE r.id = $3`,
      [checkIn, checkOut, row.room_id]
    );
    const occupied =
      Number(occRes.rows[0]?.booked_units || 0) +
      Number(occRes.rows[0]?.standalone_held_units || 0);
    const availableUnits = Math.max(0, Number(row.total_units) - occupied);

    if (availableUnits < quantity) {
      throw new MarketplaceError(
        availableUnits === 0
          ? 'Selected room is sold out for those dates.'
          : `Only ${availableUnits} unit(s) available for the selected dates.`,
        409,
        'INSUFFICIENT_INVENTORY'
      );
    }

    const rules = await getRuntimePlatformRules();
    if (rules.maintenanceMode) {
      throw new MarketplaceError(
        rules.maintenanceMessage || 'New bookings are temporarily paused for platform maintenance.',
        503,
        'MAINTENANCE_MODE'
      );
    }
    if (nights < rules.minNights || nights > rules.maxNights) {
      throw new MarketplaceError(
        `Stay duration must be between ${rules.minNights} and ${rules.maxNights} nights.`,
        400,
        'INVALID_STAY_DURATION'
      );
    }

    const pricing = getEffectiveRoomPricing(row);
    const billingUnit: 'night' | 'month' = row.billing_unit === 'month' ? 'month' : 'night';
    const quote = calculateAuthoritativeQuote({
      propertyId: row.property_id,
      roomId: row.room_id,
      billingUnit,
      checkIn,
      checkOut,
      nights,
      quantity,
      guests,
      unitPrice: pricing.unitPrice,
      originalUnitPrice: pricing.originalUnitPrice,
      discountPerUnit: pricing.discountPerUnit,
      securityDeposit: Number(row.security_deposit || 0),
      availableUnits,
      serviceFeePercent: rules.serviceFeePercent,
      gstPercent: rules.gstPercent,
    });

    const isInstant = row.booking_mode === 'instant';
    const bookingReference = `SF-VIZ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const holdExpiresAt = isInstant ? new Date(Date.now() + rules.holdMinutes * 60 * 1000) : null;
    const bookingStatus = isInstant ? 'payment_pending' : 'pending';
    const propertyDisplayName = row.property_name || row.property_title;

    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO public.bookings (
         booking_reference, customer_id, owner_id, property_id, room_id,
         check_in, check_out, quantity, guests, nights,
         price_per_night, subtotal, taxes, total_amount,
         booking_status, payment_status, approval_required,
         booking_mode, billing_unit, service_fee, deposit_amount, gst_amount,
         hold_expires_at, notes
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6::date, $7::date, $8, $9, $10,
         $11, $12, $13, $14,
         $15, 'unpaid', $16,
         $17, $18, $19, $20, $21,
         $22, $23
       )
       RETURNING id`,
      [
        bookingReference,
        input.customerId,
        row.owner_id,
        row.property_id,
        row.room_id,
        checkIn,
        checkOut,
        quantity,
        guests,
        nights,
        quote.unitPrice,
        quote.baseAmount,
        quote.gstAmount,
        quote.totalAmount,
        bookingStatus,
        !isInstant,
        isInstant ? 'instant' : 'owner_approval',
        billingUnit,
        quote.serviceFee,
        quote.depositAmount,
        quote.gstAmount,
        holdExpiresAt ? holdExpiresAt.toISOString() : null,
        notes || null,
      ]
    );

    const createdId = insertRes.rows[0].id;

    if (isInstant && holdExpiresAt) {
      await client.query(
        `INSERT INTO public.inventory_holds (
           customer_id, property_id, room_id, check_in, check_out,
           quantity, hold_status, expires_at, booking_id
         ) VALUES ($1, $2, $3, $4::date, $5::date, $6, 'active', $7, $8)`,
        [
          input.customerId,
          row.property_id,
          row.room_id,
          checkIn,
          checkOut,
          quantity,
          holdExpiresAt.toISOString(),
          createdId,
        ]
      );

      await insertNotificationTx(client, {
        userId: input.customerId,
        type: 'payment',
        title: `15-Min Hold Active · ${bookingReference}`,
        message: `Complete payment of ₹${quote.totalAmount.toLocaleString('en-IN')} to confirm ${propertyDisplayName}.`,
        relatedBookingId: createdId,
      });
    } else {
      await insertNotificationTx(client, {
        userId: input.customerId,
        type: 'booking',
        title: `Request Sent · ${bookingReference}`,
        message: `Awaiting owner response from ${row.owner_name || 'Host'} for ${propertyDisplayName}.`,
        relatedBookingId: createdId,
      });
      await insertNotificationTx(client, {
        userId: row.owner_id,
        type: 'owner',
        title: `New Booking Request · ${bookingReference}`,
        message: `New booking request for ${row.room_name} at ${propertyDisplayName}.`,
        relatedBookingId: createdId,
      });
    }

    return createdId;
  });

  invalidateAdminAnalyticsCache();
  const booking = await getCustomerBookingById(input.customerId, bookingId);
  if (!booking) {
    throw new MarketplaceError('Booking created but could not be reloaded.', 500, 'RELOAD_FAILED');
  }
  return booking;
}

export async function payCustomerBooking(input: {
  customerId: string;
  bookingId: string;
  paymentMethod?: string;
  idempotencyKey?: string;
  ipAddress?: string;
}): Promise<BookingRecord> {
  if (!isValidUuid(input.bookingId)) {
    throw new MarketplaceError('Invalid booking ID.', 400, 'INVALID_ID');
  }
  const paymentMethod =
    typeof input.paymentMethod === 'string' && input.paymentMethod.trim()
      ? input.paymentMethod.trim().slice(0, 60)
      : 'UPI Instant';
  const idempotencyKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim().slice(0, 120)
      : null;

  await withTransaction(async (client) => {
    if (idempotencyKey) {
      const idemRes = await client.query<{ id: string }>(
        `SELECT id FROM public.payments
         WHERE booking_id = $1 AND customer_id = $2 AND idempotency_key = $3
           AND payment_status IN ('successful', 'paid')
         LIMIT 1`,
        [input.bookingId, input.customerId, idempotencyKey]
      );
      if (idemRes.rows.length > 0) {
        return;
      }
    }

    const bRes = await client.query<{
      id: string;
      booking_reference: string;
      customer_id: string;
      owner_id: string;
      property_id: string;
      room_id: string;
      check_in: string | Date;
      check_out: string | Date;
      quantity: number;
      guests: number;
      nights: number;
      subtotal: string | number;
      service_fee: string | number | null;
      gst_amount: string | number | null;
      deposit_amount: string | number | null;
      total_amount: string | number;
      booking_status: string;
      hold_expires_at: string | Date | null;
      property_name: string | null;
      room_name: string | null;
      customer_name: string | null;
    }>(
      `SELECT
         b.*, COALESCE(p.property_name, p.title) AS property_name,
         r.room_name, u.full_name AS customer_name
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       JOIN public.rooms r ON r.id = b.room_id
       JOIN public.users u ON u.id = b.customer_id
       WHERE b.id = $1 AND b.customer_id = $2
       FOR UPDATE OF b`,
      [input.bookingId, input.customerId]
    );

    if (bRes.rows.length === 0) {
      throw new MarketplaceError('Booking not found.', 404, 'NOT_FOUND');
    }

    const bkg = bRes.rows[0];
    if (bkg.booking_status === 'cancelled' || bkg.booking_status === 'expired') {
      throw new MarketplaceError(
        'This hold expired or was cancelled. Please initiate a new booking.',
        409,
        'BOOKING_INACTIVE'
      );
    }
    if (bkg.booking_status !== 'payment_pending') {
      throw new MarketplaceError(
        `Booking is currently ${bkg.booking_status} and cannot accept payment.`,
        409,
        'INVALID_STATUS'
      );
    }
    if (bkg.hold_expires_at && new Date(bkg.hold_expires_at).getTime() <= Date.now()) {
      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'expired', hold_expires_at = NULL, updated_at = NOW()
         WHERE id = $1`,
        [bkg.id]
      );
      await client.query(
        `UPDATE public.inventory_holds
         SET hold_status = 'expired'
         WHERE booking_id = $1 AND hold_status = 'active'`,
        [bkg.id]
      );
      throw new MarketplaceError('Inventory hold expired. Please re-book.', 409, 'HOLD_EXPIRED');
    }

    const existingPaid = await client.query<{ id: string }>(
      `SELECT id FROM public.payments
       WHERE booking_id = $1 AND payment_status IN ('successful', 'paid')
       LIMIT 1`,
      [bkg.id]
    );
    if (existingPaid.rows.length > 0) {
      void recordSecurityEvent({
        severity: 'high',
        category: 'payment_anomaly',
        eventType: 'DUPLICATE_PAYMENT_ATTEMPT',
        title: `Blocked duplicate payment attempt for ${bkg.booking_reference}`,
        description: `Rejected secondary payment attempt on already-paid booking ${bkg.booking_reference}.`,
        userId: input.customerId,
        targetEntityType: 'booking',
        targetEntityId: bkg.id,
        ipAddress: input.ipAddress,
      });
      throw new MarketplaceError('Booking has already been paid.', 409, 'ALREADY_PAID');
    }

    const txRef = `PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const receiptNo = `RCPT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    await client.query(
      `UPDATE public.bookings
       SET booking_status = 'confirmed',
           payment_status = 'paid',
           payment_method = $1,
           paid_at = $2,
           hold_expires_at = NULL,
           updated_at = $2
       WHERE id = $3`,
      [paymentMethod, nowIso, bkg.id]
    );

    await client.query(
      `UPDATE public.inventory_holds
       SET hold_status = 'converted'
       WHERE booking_id = $1 AND hold_status = 'active'`,
      [bkg.id]
    );

    await client.query(
      `INSERT INTO public.payments (
         booking_id, customer_id, amount, currency,
         payment_method, payment_provider, transaction_reference,
         payment_status, idempotency_key, paid_at
       ) VALUES ($1, $2, $3, 'INR', $4, 'StayFinder Pay', $5, 'successful', $6, $7)`,
      [
        bkg.id,
        input.customerId,
        Number(bkg.total_amount),
        paymentMethod,
        txRef,
        idempotencyKey,
        nowIso,
      ]
    );

    const receiptData = {
      receiptNumber: receiptNo,
      transactionReference: txRef,
      bookingReference: bkg.booking_reference,
      propertyName: bkg.property_name,
      roomName: bkg.room_name,
      customerName: bkg.customer_name,
      checkIn: toIsoDate(bkg.check_in),
      checkOut: toIsoDate(bkg.check_out),
      quantity: bkg.quantity,
      guests: bkg.guests,
      nights: bkg.nights,
      baseAmount: Number(bkg.subtotal),
      serviceFee: Number(bkg.service_fee || 0),
      gstAmount: Number(bkg.gst_amount || 0),
      depositAmount: Number(bkg.deposit_amount || 0),
      totalAmount: Number(bkg.total_amount),
      currency: 'INR',
      paymentMethod,
      paidAt: nowIso,
    };

    await client.query(
      `INSERT INTO public.booking_receipts (booking_id, receipt_number, receipt_data, generated_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (booking_id) DO UPDATE
       SET receipt_data = EXCLUDED.receipt_data, generated_at = EXCLUDED.generated_at`,
      [bkg.id, receiptNo, JSON.stringify(receiptData), nowIso]
    );

    await insertNotificationTx(client, {
      userId: input.customerId,
      type: 'payment',
      title: `Booking Confirmed · ${bkg.booking_reference}`,
      message: `Payment of ₹${Number(bkg.total_amount).toLocaleString('en-IN')} verified. Receipt ${receiptNo} issued.`,
      relatedBookingId: bkg.id,
    });

    await insertNotificationTx(client, {
      userId: bkg.owner_id,
      type: 'owner',
      title: `Payment Verified · ${bkg.booking_reference}`,
      message: `${bkg.customer_name || 'Guest'} confirmed ${bkg.property_name} (${bkg.room_name}).`,
      relatedBookingId: bkg.id,
    });
  });

  invalidateAdminAnalyticsCache();
  const updated = await getCustomerBookingById(input.customerId, input.bookingId);
  if (!updated) {
    throw new MarketplaceError('Booking not found after payment.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function cancelCustomerBooking(input: {
  customerId: string;
  bookingId: string;
  reason?: string;
}): Promise<BookingRecord> {
  if (!isValidUuid(input.bookingId)) {
    throw new MarketplaceError('Invalid booking ID.', 400, 'INVALID_ID');
  }
  const reason =
    typeof input.reason === 'string' && input.reason.trim()
      ? input.reason.trim().slice(0, 300)
      : 'Cancelled by guest';

  await withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      booking_reference: string;
      customer_id: string;
      owner_id: string;
      booking_status: string;
      payment_status: string;
      property_name: string | null;
    }>(
      `SELECT b.id, b.booking_reference, b.customer_id, b.owner_id,
              b.booking_status, b.payment_status,
              COALESCE(p.property_name, p.title) AS property_name
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.id = $1 AND b.customer_id = $2
       FOR UPDATE OF b`,
      [input.bookingId, input.customerId]
    );

    if (bRes.rows.length === 0) {
      throw new MarketplaceError('Booking not found.', 404, 'NOT_FOUND');
    }

    const bkg = bRes.rows[0];
    if (['cancelled', 'rejected', 'completed', 'expired'].includes(bkg.booking_status)) {
      throw new MarketplaceError('Booking can no longer be cancelled.', 409, 'CANNOT_CANCEL');
    }

    await client.query(
      `UPDATE public.bookings
       SET booking_status = 'cancelled',
           cancellation_reason = $1,
           hold_expires_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [reason, bkg.id]
    );

    await client.query(
      `UPDATE public.inventory_holds
       SET hold_status = 'cancelled'
       WHERE booking_id = $1 AND hold_status IN ('active', 'converted')`,
      [bkg.id]
    );

    await insertNotificationTx(client, {
      userId: input.customerId,
      type: 'booking',
      title: `Booking Cancelled · ${bkg.booking_reference}`,
      message: `Your reservation for ${bkg.property_name || 'your stay'} has been cancelled.`,
      relatedBookingId: bkg.id,
    });

    await insertNotificationTx(client, {
      userId: bkg.owner_id,
      type: 'owner',
      title: `Booking Cancelled · ${bkg.booking_reference}`,
      message: `Guest cancelled reservation at ${bkg.property_name || 'your property'}.`,
      relatedBookingId: bkg.id,
    });
  });

  const updated = await getCustomerBookingById(input.customerId, input.bookingId);
  if (!updated) {
    throw new MarketplaceError('Booking not found after cancellation.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function getCustomerBookingReceipt(
  customerId: string,
  bookingId: string
): Promise<{
  booking: BookingRecord;
  receipt: { receiptNumber: string; generatedAt: string; data: Record<string, unknown> } | null;
  payments: Array<{
    id: string;
    amount: number;
    currency: string;
    paymentMethod: string | null;
    paymentProvider: string | null;
    transactionReference: string | null;
    paymentStatus: string;
    paidAt: string | null;
  }>;
}> {
  const booking = await getCustomerBookingById(customerId, bookingId);
  if (!booking) {
    throw new MarketplaceError('Booking not found.', 404, 'NOT_FOUND');
  }

  const paymentsRes = await query<{
    id: string;
    amount: string | number;
    currency: string;
    payment_method: string | null;
    payment_provider: string | null;
    transaction_reference: string | null;
    payment_status: string;
    paid_at: string | Date | null;
  }>(
    `SELECT id, amount, currency, payment_method, payment_provider,
            transaction_reference, payment_status, paid_at
     FROM public.payments
     WHERE booking_id = $1 AND customer_id = $2
     ORDER BY created_at DESC`,
    [bookingId, customerId]
  );

  return {
    booking,
    receipt: booking.receipt || null,
    payments: paymentsRes.rows.map((p) => ({
      id: p.id,
      amount: Number(p.amount),
      currency: p.currency,
      paymentMethod: p.payment_method,
      paymentProvider: p.payment_provider,
      transactionReference: p.transaction_reference,
      paymentStatus: p.payment_status,
      paidAt: toIsoTimestamp(p.paid_at),
    })),
  };
}

// --- REVIEWS ---
export async function submitCustomerReview(input: {
  customerId: string;
  propertyId: string;
  rating: unknown;
  comment: unknown;
  bookingId?: unknown;
}): Promise<{ review: PropertyReview; averageRating: number; reviewCount: number }> {
  if (!isValidUuid(input.propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }
  const numRating = Math.round(Number(input.rating));
  if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    throw new MarketplaceError('Rating must be an integer between 1 and 5.', 400, 'INVALID_RATING');
  }
  if (typeof input.comment !== 'string' || input.comment.trim().length < 8) {
    throw new MarketplaceError(
      'Review comment must be at least 8 characters.',
      400,
      'INVALID_COMMENT'
    );
  }
  const commentText = input.comment.trim().slice(0, 2000);
  const requestedBookingId = isValidUuid(input.bookingId) ? input.bookingId : null;

  return withTransaction(async (client) => {
    const propRes = await client.query<{ id: string }>(
      `SELECT id FROM public.properties WHERE id = $1 FOR UPDATE`,
      [input.propertyId]
    );
    if (propRes.rows.length === 0) {
      throw new MarketplaceError('Property not found.', 404, 'NOT_FOUND');
    }

    const eligibleBookingsRes = await client.query<{ id: string; already_reviewed: boolean }>(
      `SELECT
         b.id,
         EXISTS (SELECT 1 FROM public.reviews rv WHERE rv.booking_id = b.id) AS already_reviewed
       FROM public.bookings b
       WHERE b.property_id = $1
         AND b.customer_id = $2
         AND b.booking_status IN ('confirmed', 'completed')
         ${requestedBookingId ? 'AND b.id = $3' : ''}
       ORDER BY b.check_out DESC, b.created_at DESC`,
      requestedBookingId
        ? [input.propertyId, input.customerId, requestedBookingId]
        : [input.propertyId, input.customerId]
    );

    if (eligibleBookingsRes.rows.length === 0) {
      throw new MarketplaceError(
        'Only guests with a confirmed or completed stay at this property can leave a review.',
        403,
        'ELIGIBLE_BOOKING_REQUIRED'
      );
    }

    const unreviewedBooking = eligibleBookingsRes.rows.find((b) => !b.already_reviewed);
    if (!unreviewedBooking) {
      throw new MarketplaceError(
        'You have already submitted a review for your eligible booking at this property.',
        409,
        'DUPLICATE_REVIEW'
      );
    }

    const insRes = await client.query<{
      id: string;
      property_id: string;
      booking_id: string | null;
      customer_id: string;
      rating: number;
      review_text: string | null;
      is_verified_guest: boolean;
      created_at: string | Date;
    }>(
      `INSERT INTO public.reviews (
         customer_id, property_id, booking_id, rating, review_text, is_verified_guest
       ) VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, property_id, booking_id, customer_id, rating, review_text, is_verified_guest, created_at`,
      [input.customerId, input.propertyId, unreviewedBooking.id, numRating, commentText]
    );

    const authorRes = await client.query<{ full_name: string }>(
      `SELECT full_name FROM public.users WHERE id = $1 LIMIT 1`,
      [input.customerId]
    );

    const aggRes = await client.query<{ avg_rating: string | number; total: number }>(
      `SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating,
              COUNT(*)::int AS total
       FROM public.reviews
       WHERE property_id = $1 AND COALESCE(is_hidden, false) = false`,
      [input.propertyId]
    );

    const avgRating = Number(aggRes.rows[0]?.avg_rating || 0);
    const totalReviews = Number(aggRes.rows[0]?.total || 0);

    await client.query(
      `UPDATE public.properties
       SET average_rating = $1,
           review_count = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [avgRating, totalReviews, input.propertyId]
    );

    const r = insRes.rows[0];
    return {
      review: {
        id: r.id,
        propertyId: r.property_id,
        bookingId: r.booking_id || undefined,
        userId: r.customer_id,
        authorName: authorRes.rows[0]?.full_name || 'Verified Guest',
        rating: Number(r.rating),
        comment: r.review_text || '',
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        verifiedStay: Boolean(r.is_verified_guest),
      },
      averageRating: avgRating,
      reviewCount: totalReviews,
    };
  });
}

// --- NOTIFICATIONS ---
export async function getUserNotifications(userId: string): Promise<{
  notifications: AppNotification[];
  unreadCount: number;
}> {
  const res = await query<{
    id: string;
    user_id: string;
    title: string;
    message: string;
    notification_type: string | null;
    related_booking_id: string | null;
    is_read: boolean;
    created_at: string | Date;
  }>(
    `SELECT id, user_id, title, message, notification_type,
            related_booking_id, is_read, created_at
     FROM public.notifications
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [userId]
  );

  const notifications: AppNotification[] = res.rows.map((n) => ({
    id: n.id,
    userId: n.user_id,
    type: (['booking', 'owner', 'payment', 'security', 'support'].includes(
      n.notification_type || ''
    )
      ? n.notification_type
      : 'booking') as AppNotification['type'],
    title: n.title,
    body: n.message,
    bookingId: n.related_booking_id || undefined,
    read: Boolean(n.is_read),
    createdAt: n.created_at instanceof Date ? n.created_at.toISOString() : String(n.created_at),
  }));

  return {
    notifications,
    unreadCount: notifications.filter((n) => !n.read).length,
  };
}

export async function markSingleNotificationRead(
  userId: string,
  notificationId: string
): Promise<boolean> {
  if (!isValidUuid(notificationId)) return false;
  const res = await query<{ id: string }>(
    `UPDATE public.notifications
     SET is_read = true
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [notificationId, userId]
  );
  return res.rows.length > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await query(
    `UPDATE public.notifications
     SET is_read = true
     WHERE user_id = $1 AND is_read = false`,
    [userId]
  );
}

// --- MESSAGES ---
export async function getUserMessages(
  userId: string,
  threadId?: string
): Promise<MessageItem[]> {
  const params: unknown[] = [userId];
  let threadClause = '';
  if (threadId && threadId.trim()) {
    params.push(threadId.trim());
    threadClause = `AND m.thread_id = $2`;
  }

  const res = await query<{
    id: string;
    thread_id: string | null;
    property_id: string | null;
    booking_id: string | null;
    sender_id: string;
    receiver_id: string;
    message_text: string;
    created_at: string | Date;
    sender_name: string | null;
    sender_role: string | null;
    property_owner_id: string | null;
  }>(
    `SELECT
       m.id, m.thread_id, m.property_id, m.booking_id,
       m.sender_id, m.receiver_id, m.message_text, m.created_at,
       su.full_name AS sender_name, su.role AS sender_role,
       p.owner_id AS property_owner_id
     FROM public.messages m
     JOIN public.users su ON su.id = m.sender_id
     LEFT JOIN public.properties p ON p.id = m.property_id
     WHERE (m.sender_id = $1 OR m.receiver_id = $1)
       ${threadClause}
     ORDER BY m.created_at ASC`,
    params
  );

  return res.rows.map((m) => {
    const ownerId = m.property_owner_id || m.receiver_id;
    const customerId = m.sender_id === ownerId ? m.receiver_id : m.sender_id;
    return {
      id: m.id,
      threadId: m.thread_id || `${m.property_id || 'direct'}_${customerId}`,
      propertyId: m.property_id || '',
      bookingId: m.booking_id || undefined,
      customerId,
      ownerId,
      senderId: m.sender_id,
      senderName: m.sender_name || 'User',
      senderRole: (m.sender_role === 'owner' ? 'owner' : 'customer') as UserRole,
      text: m.message_text,
      createdAt: m.created_at instanceof Date ? m.created_at.toISOString() : String(m.created_at),
    };
  });
}

export async function sendUserMessage(input: {
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  propertyId: string;
  bookingId?: string;
  threadId?: string;
  customerId?: string;
  text: string;
}): Promise<MessageItem> {
  if (!isValidUuid(input.propertyId)) {
    throw new MarketplaceError('Valid propertyId is required.', 400, 'INVALID_ID');
  }
  const text = input.text.trim();
  if (!text) {
    throw new MarketplaceError('Message text is required.', 400, 'EMPTY_MESSAGE');
  }
  if (text.length > 2000) {
    throw new MarketplaceError('Message text cannot exceed 2000 characters.', 400, 'MESSAGE_TOO_LONG');
  }

  return withTransaction(async (client) => {
    const propRes = await client.query<{
      id: string;
      owner_id: string;
      property_display_name: string;
    }>(
      `SELECT id, owner_id, COALESCE(property_name, title) AS property_display_name
       FROM public.properties
       WHERE id = $1
       LIMIT 1`,
      [input.propertyId]
    );
    if (propRes.rows.length === 0) {
      throw new MarketplaceError('Property not found.', 404, 'NOT_FOUND');
    }
    const prop = propRes.rows[0];

    let customerId = input.senderId;
    const ownerId = prop.owner_id;
    let receiverId = ownerId;
    let validBookingId: string | null = null;

    if (input.bookingId && isValidUuid(input.bookingId)) {
      const bRes = await client.query<{ id: string; customer_id: string; owner_id: string }>(
        `SELECT id, customer_id, owner_id
         FROM public.bookings
         WHERE id = $1 AND property_id = $2
         LIMIT 1`,
        [input.bookingId, prop.id]
      );
      if (bRes.rows.length === 0) {
        throw new MarketplaceError('Booking not found for this property.', 404, 'NOT_FOUND');
      }
      const b = bRes.rows[0];
      if (input.senderId !== b.customer_id && input.senderId !== b.owner_id) {
        throw new MarketplaceError('Unauthorized booking thread.', 403, 'FORBIDDEN');
      }
      validBookingId = b.id;
      customerId = b.customer_id;
      receiverId = input.senderId === b.customer_id ? b.owner_id : b.customer_id;
    } else if (input.senderId === ownerId) {
      const targetThreadId =
        typeof input.threadId === 'string' && input.threadId.trim() ? input.threadId.trim() : null;
      const explicitCustId = isValidUuid(input.customerId) ? input.customerId : null;

      if (!targetThreadId && !explicitCustId) {
        throw new MarketplaceError(
          'bookingId or existing inquiry thread is required when an owner replies.',
          400,
          'THREAD_REQUIRED'
        );
      }

      const existingThreadRes = await client.query<{
        sender_id: string;
        receiver_id: string;
        booking_id: string | null;
      }>(
        `SELECT sender_id, receiver_id, booking_id
         FROM public.messages
         WHERE property_id = $1
           AND (sender_id = $2 OR receiver_id = $2)
           ${targetThreadId ? 'AND thread_id = $3' : 'AND (sender_id = $3 OR receiver_id = $3)'}
         ORDER BY created_at DESC
         LIMIT 1`,
        [prop.id, ownerId, targetThreadId || explicitCustId]
      );

      if (existingThreadRes.rows.length === 0) {
        throw new MarketplaceError(
          'No authorized guest inquiry thread found for this property.',
          403,
          'FORBIDDEN'
        );
      }
      const existing = existingThreadRes.rows[0];
      customerId = existing.sender_id === ownerId ? existing.receiver_id : existing.sender_id;
      validBookingId = existing.booking_id || null;
      receiverId = customerId;
    }

    const threadId = validBookingId || `${prop.id}_${customerId}`;
    const insRes = await client.query<{ id: string; created_at: string | Date }>(
      `INSERT INTO public.messages (
         sender_id, receiver_id, property_id, booking_id, message_text, is_read, thread_id
       ) VALUES ($1, $2, $3, $4, $5, false, $6)
       RETURNING id, created_at`,
      [input.senderId, receiverId, prop.id, validBookingId, text, threadId]
    );

    if (receiverId !== input.senderId) {
      await insertNotificationTx(client, {
        userId: receiverId,
        type: 'support',
        title: `New Message · ${prop.property_display_name}`,
        message: `${input.senderName}: ${text.slice(0, 80)}`,
        relatedBookingId: validBookingId,
      });
    }

    return {
      id: insRes.rows[0].id,
      threadId,
      propertyId: prop.id,
      bookingId: validBookingId || undefined,
      customerId,
      ownerId,
      senderId: input.senderId,
      senderName: input.senderName,
      senderRole: input.senderRole,
      text,
      createdAt:
        insRes.rows[0].created_at instanceof Date
          ? insRes.rows[0].created_at.toISOString()
          : String(insRes.rows[0].created_at),
    };
  });
}
