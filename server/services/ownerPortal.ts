import crypto from 'crypto';
import type { PoolClient } from 'pg';
import {
  getStorageBucketName,
  getSupabaseAdminClient,
  query,
  withTransaction,
} from '../db.ts';
import {
  BOOKING_SELECT_SQL,
  MarketplaceError,
  buildOccupancySqlClause,
  expireStaleHoldsAndPendingPayments,
  getUserNotifications,
  insertNotificationTx,
  isValidUuid,
  mapBookingRow,
  resolveStorageImageUrl,
  sendUserMessage,
  type RawBookingRow,
} from './marketplace.ts';
import type {
  BookingMode,
  BookingRecord,
  MessageItem,
  OwnerBillingUnit,
  OwnerConversationSummary,
  OwnerDashboardData,
  OwnerImageRecord,
  OwnerListingStatus,
  OwnerPropertyRecord,
  OwnerRoomRecord,
  OwnerVerificationStatus,
} from '../../src/types/stayfinder.ts';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB bucket limit
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function sanitizeStringArray(input: unknown, maxItems = 30, maxLen = 120): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

function toIsoString(val: string | Date | null | undefined): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function validateImageSignature(buffer: Buffer, declaredMime: string): 'jpg' | 'png' | 'webp' {
  if (declaredMime === 'image/jpeg') {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'jpg';
    }
    throw new MarketplaceError('File bytes do not match a valid JPEG image.', 400, 'INVALID_IMAGE_BYTES');
  }
  if (declaredMime === 'image/png') {
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'png';
    }
    throw new MarketplaceError('File bytes do not match a valid PNG image.', 400, 'INVALID_IMAGE_BYTES');
  }
  if (declaredMime === 'image/webp') {
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'webp';
    }
    throw new MarketplaceError('File bytes do not match a valid WebP image.', 400, 'INVALID_IMAGE_BYTES');
  }
  throw new MarketplaceError(
    'Unsupported image format. Allowed formats: JPEG, PNG, and WebP.',
    400,
    'UNSUPPORTED_IMAGE_TYPE'
  );
}

export function decodeAndValidateImageUpload(input: {
  fileBase64?: unknown;
  mimeType?: unknown;
}): { buffer: Buffer; mimeType: string; ext: 'jpg' | 'png' | 'webp' } {
  const rawMime = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : '';
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new MarketplaceError(
      'Unsupported image format. Only JPEG, PNG, and WebP images are allowed.',
      400,
      'UNSUPPORTED_IMAGE_TYPE'
    );
  }

  if (typeof input.fileBase64 !== 'string' || !input.fileBase64.trim()) {
    throw new MarketplaceError('Image file data is required.', 400, 'MISSING_FILE');
  }

  let base64Body = input.fileBase64.trim();
  const dataUriPrefix = /^data:([^;]+);base64,/i.exec(base64Body);
  if (dataUriPrefix) {
    const uriMime = dataUriPrefix[1].trim().toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : dataUriPrefix[1].trim().toLowerCase();
    if (uriMime !== normalizedMime) {
      throw new MarketplaceError('Image MIME type mismatch.', 400, 'MIME_MISMATCH');
    }
    base64Body = base64Body.slice(dataUriPrefix[0].length);
  }

  // Approximate byte check prior to full buffer conversion
  const estimatedBytes = Math.ceil((base64Body.length * 3) / 4);
  if (estimatedBytes > MAX_IMAGE_BYTES + 1024) {
    throw new MarketplaceError(
      'Image exceeds the 10 MB maximum file size limit.',
      413,
      'IMAGE_TOO_LARGE'
    );
  }

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    throw new MarketplaceError('Uploaded image file is empty.', 400, 'EMPTY_IMAGE');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new MarketplaceError(
      'Image exceeds the 10 MB maximum file size limit.',
      413,
      'IMAGE_TOO_LARGE'
    );
  }

  const ext = validateImageSignature(buffer, normalizedMime);
  return { buffer, mimeType: normalizedMime, ext };
}

export async function uploadImageToStayFinderStorage(params: {
  objectPath: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<string> {
  const sb = getSupabaseAdminClient();
  if (!sb) {
    throw new MarketplaceError(
      'Supabase Storage client is not configured on the server.',
      503,
      'STORAGE_UNAVAILABLE'
    );
  }

  const bucket = getStorageBucketName();
  const { error } = await sb.storage
    .from(bucket)
    .upload(params.objectPath, params.buffer, {
      contentType: params.mimeType,
      cacheControl: '3600',
      upsert: false,
    });

  if (error) {
    throw new MarketplaceError(
      `Storage upload failed: ${error.message}`,
      502,
      'STORAGE_UPLOAD_FAILED'
    );
  }

  const { data: pub } = sb.storage.from(bucket).getPublicUrl(params.objectPath);
  if (!pub?.publicUrl) {
    throw new MarketplaceError('Failed to resolve uploaded image URL.', 500, 'STORAGE_URL_FAILED');
  }
  return pub.publicUrl;
}

export async function deleteImageFromStayFinderStorage(imageUrl: string): Promise<void> {
  const sb = getSupabaseAdminClient();
  if (!sb || !imageUrl) return;
  const bucket = getStorageBucketName();
  const marker = `/storage/v1/object/public/${encodeURIComponent(bucket)}/`;
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return;
  const rawKey = imageUrl.slice(idx + marker.length).split('?')[0];
  const objectPath = decodeURIComponent(rawKey);
  if (!objectPath) return;
  await sb.storage.from(bucket).remove([objectPath]).catch(() => {});
}

// --- HYDRATING OWNER PROPERTIES & ROOMS ---
interface RawOwnerPropertyRow {
  id: string;
  owner_id: string;
  category_id: string | null;
  category_name: string | null;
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
  verification_status: OwnerVerificationStatus;
  listing_status: OwnerListingStatus;
  rejection_reason?: string | null;
  suspension_reason?: string | null;
  moderation_notes?: string | null;
  moderated_at?: string | Date | null;
  average_rating: string | number | null;
  review_count: number | null;
  booking_mode: string | null;
  security_deposit: string | number | null;
  rules: string[] | null;
  policies: string[] | null;
  created_at: string | Date;
  updated_at: string | Date;
  bookings_count: number;
}

interface RawOwnerRoomRow {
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
  created_at: string | Date;
  updated_at: string | Date;
  active_bookings_count: number;
}

interface RawOwnerImageRow {
  id: string;
  entity_id: string;
  image_url: string;
  caption: string | null;
  display_order: number;
  is_cover: boolean;
  created_at: string | Date;
}

async function hydrateOwnerProperties(rows: RawOwnerPropertyRow[]): Promise<OwnerPropertyRecord[]> {
  if (rows.length === 0) return [];
  const propIds = rows.map((r) => r.id);

  const [propImagesRes, roomsRes] = await Promise.all([
    query<RawOwnerImageRow>(
      `SELECT id, property_id AS entity_id, image_url, caption, display_order, is_cover, created_at
       FROM public.property_images
       WHERE property_id = ANY($1::uuid[])
       ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
      [propIds]
    ),
    query<RawOwnerRoomRow>(
      `SELECT
         r.id, r.property_id, r.room_name, r.description, r.room_type,
         r.capacity, r.total_units, r.price_per_night, r.discount_price,
         r.amenities, r.is_available, r.billing_unit, r.created_at, r.updated_at,
         (
           SELECT COUNT(*)::int FROM public.bookings b
           WHERE b.room_id = r.id AND b.booking_status IN ('pending', 'payment_pending', 'confirmed')
         ) AS active_bookings_count
       FROM public.rooms r
       WHERE r.property_id = ANY($1::uuid[])
       ORDER BY r.created_at ASC`,
      [propIds]
    ),
  ]);

  const roomIds = roomsRes.rows.map((r) => r.id);
  const [roomImagesRes, roomAmenitiesRes] =
    roomIds.length > 0
      ? await Promise.all([
          query<RawOwnerImageRow>(
            `SELECT id, room_id AS entity_id, image_url, caption, display_order, is_cover, created_at
             FROM public.room_images
             WHERE room_id = ANY($1::uuid[])
             ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
            [roomIds]
          ),
          query<{ room_id: string; label: string }>(
            `SELECT room_id, label FROM public.room_amenities WHERE room_id = ANY($1::uuid[])`,
            [roomIds]
          ),
        ])
      : [{ rows: [] as RawOwnerImageRow[] }, { rows: [] as { room_id: string; label: string }[] }];

  const propImagesMap = new Map<string, OwnerImageRecord[]>();
  for (const img of propImagesRes.rows) {
    const list = propImagesMap.get(img.entity_id) || [];
    list.push({
      id: img.id,
      imageUrl: resolveStorageImageUrl(img.image_url),
      caption: img.caption || null,
      displayOrder: Number(img.display_order) || 0,
      isCover: Boolean(img.is_cover),
      createdAt: toIsoString(img.created_at),
    });
    propImagesMap.set(img.entity_id, list);
  }

  const roomImagesMap = new Map<string, OwnerImageRecord[]>();
  for (const img of roomImagesRes.rows) {
    const list = roomImagesMap.get(img.entity_id) || [];
    list.push({
      id: img.id,
      imageUrl: resolveStorageImageUrl(img.image_url),
      caption: img.caption || null,
      displayOrder: Number(img.display_order) || 0,
      isCover: Boolean(img.is_cover),
      createdAt: toIsoString(img.created_at),
    });
    roomImagesMap.set(img.entity_id, list);
  }

  const roomAmenitiesMap = new Map<string, string[]>();
  for (const am of roomAmenitiesRes.rows) {
    const list = roomAmenitiesMap.get(am.room_id) || [];
    if (am.label && !list.includes(am.label)) list.push(am.label);
    roomAmenitiesMap.set(am.room_id, list);
  }

  const roomsByProp = new Map<string, OwnerRoomRecord[]>();
  for (const r of roomsRes.rows) {
    const mergedAmenities = Array.from(
      new Set([...(Array.isArray(r.amenities) ? r.amenities : []), ...(roomAmenitiesMap.get(r.id) || [])])
    ).filter(Boolean);
    const billingUnit: OwnerBillingUnit =
      r.billing_unit === 'month' || r.billing_unit === 'day' || r.billing_unit === 'hour'
        ? r.billing_unit
        : 'night';
    const roomObj: OwnerRoomRecord = {
      id: r.id,
      propertyId: r.property_id,
      roomName: r.room_name,
      description: r.description || '',
      roomType: r.room_type || 'Standard Room',
      capacity: Math.max(1, Number(r.capacity) || 1),
      totalUnits: Math.max(1, Number(r.total_units) || 1),
      pricePerNight: Math.max(0, Number(r.price_per_night) || 0),
      discountPrice:
        r.discount_price !== null && r.discount_price !== undefined
          ? Number(r.discount_price)
          : null,
      billingUnit,
      amenities: mergedAmenities,
      isAvailable: Boolean(r.is_available),
      images: roomImagesMap.get(r.id) || [],
      activeBookingsCount: Number(r.active_bookings_count) || 0,
      createdAt: toIsoString(r.created_at),
      updatedAt: toIsoString(r.updated_at),
    };
    const list = roomsByProp.get(r.property_id) || [];
    list.push(roomObj);
    roomsByProp.set(r.property_id, list);
  }

  return rows.map((p) => {
    const rooms = roomsByProp.get(p.id) || [];
    const totalUnits = rooms.reduce((sum, r) => sum + r.totalUnits, 0);
    const images = propImagesMap.get(p.id) || [];
    const coverImg =
      images.find((i) => i.isCover)?.imageUrl ||
      (p.cover_image_url ? resolveStorageImageUrl(p.cover_image_url) : images[0]?.imageUrl || null);

    return {
      id: p.id,
      ownerId: p.owner_id,
      categoryId: p.category_id,
      categoryName: p.category_name || p.property_type || 'Apartments',
      title: p.title,
      propertyName: p.property_name || p.title,
      description: p.description || '',
      propertyType: p.property_type || p.category_name || 'Apartments',
      address: p.address,
      neighborhood: p.neighborhood,
      city: p.city || 'Visakhapatnam',
      state: p.state || 'Andhra Pradesh',
      country: p.country || 'India',
      postalCode: p.postal_code || '',
      latitude: p.latitude !== null && p.latitude !== undefined ? Number(p.latitude) : null,
      longitude: p.longitude !== null && p.longitude !== undefined ? Number(p.longitude) : null,
      coverImageUrl: coverImg,
      amenities: Array.isArray(p.amenities) ? p.amenities : [],
      rules: Array.isArray(p.rules) ? p.rules : [],
      policies: Array.isArray(p.policies) ? p.policies : [],
      securityDeposit: Math.max(0, Number(p.security_deposit) || 0),
      bookingMode: (p.booking_mode === 'instant' ? 'instant' : 'owner_approval') as BookingMode,
      listingStatus: p.listing_status,
      verificationStatus: p.verification_status,
      rejectionReason: p.rejection_reason ?? null,
      suspensionReason: p.suspension_reason ?? null,
      moderationNotes: p.moderation_notes ?? null,
      moderatedAt: p.moderated_at ? toIsoString(p.moderated_at) : null,
      averageRating: Number(p.average_rating || 0),
      reviewCount: Number(p.review_count || 0),
      images,
      rooms,
      totalUnits,
      bookingsCount: Number(p.bookings_count) || 0,
      createdAt: toIsoString(p.created_at),
      updatedAt: toIsoString(p.updated_at),
    };
  });
}

const OWNER_PROPERTY_SELECT_SQL = `
  SELECT
    p.*,
    pc.name AS category_name,
    (SELECT COUNT(*)::int FROM public.bookings b WHERE b.property_id = p.id) AS bookings_count
  FROM public.properties p
  LEFT JOIN public.property_categories pc ON pc.id = p.category_id
`;

export async function getOwnerProperties(ownerId: string): Promise<OwnerPropertyRecord[]> {
  const res = await query<RawOwnerPropertyRow>(
    `${OWNER_PROPERTY_SELECT_SQL}
     WHERE p.owner_id = $1
     ORDER BY p.created_at DESC`,
    [ownerId]
  );
  return hydrateOwnerProperties(res.rows);
}

export async function getOwnerPropertyById(
  ownerId: string,
  propertyId: string
): Promise<OwnerPropertyRecord | null> {
  if (!isValidUuid(propertyId)) return null;
  const res = await query<RawOwnerPropertyRow>(
    `${OWNER_PROPERTY_SELECT_SQL}
     WHERE p.id = $1 AND p.owner_id = $2
     LIMIT 1`,
    [propertyId, ownerId]
  );
  if (res.rows.length === 0) return null;
  const hydrated = await hydrateOwnerProperties(res.rows);
  return hydrated[0] || null;
}

async function resolveCategoryMatch(
  categoryIdOrName?: unknown,
  propertyType?: unknown
): Promise<{ categoryId: string | null; categoryName: string }> {
  const candidateId = isValidUuid(categoryIdOrName) ? categoryIdOrName : null;
  const candidateName =
    typeof categoryIdOrName === 'string' && !candidateId && categoryIdOrName.trim()
      ? categoryIdOrName.trim()
      : typeof propertyType === 'string' && propertyType.trim()
        ? propertyType.trim()
        : '';

  if (candidateId) {
    const res = await query<{ id: string; name: string }>(
      `SELECT id, name FROM public.property_categories WHERE id = $1 LIMIT 1`,
      [candidateId]
    );
    if (res.rows[0]) {
      return { categoryId: res.rows[0].id, categoryName: res.rows[0].name };
    }
  }

  if (candidateName) {
    const res = await query<{ id: string; name: string }>(
      `SELECT id, name FROM public.property_categories
       WHERE LOWER(name) = LOWER($1) OR LOWER(slug) = LOWER($1)
       LIMIT 1`,
      [candidateName]
    );
    if (res.rows[0]) {
      return { categoryId: res.rows[0].id, categoryName: res.rows[0].name };
    }
  }

  return {
    categoryId: null,
    categoryName: candidateName || 'Apartments',
  };
}

function validateCoordinates(latRaw: unknown, lngRaw: unknown): { lat: number | null; lng: number | null } {
  const lat =
    latRaw === null || latRaw === undefined || latRaw === '' ? null : Number(latRaw);
  const lng =
    lngRaw === null || lngRaw === undefined || lngRaw === '' ? null : Number(lngRaw);
  if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
    throw new MarketplaceError('Latitude must be between -90 and 90.', 400, 'INVALID_COORDINATES');
  }
  if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
    throw new MarketplaceError('Longitude must be between -180 and 180.', 400, 'INVALID_COORDINATES');
  }
  return { lat, lng };
}

export function validateCoverUrlInput(urlInput: unknown): string | null | undefined {
  if (urlInput === undefined) return undefined;
  if (urlInput === null || urlInput === '') return null;
  if (typeof urlInput !== 'string') {
    throw new MarketplaceError('Invalid cover image URL.', 400, 'INVALID_IMAGE_URL');
  }
  const trimmed = urlInput.trim().slice(0, 1000);
  // Allow clean relative app paths (disallow protocol-relative //evil.com)
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || /[\s<>"'`]/.test(trimmed)) {
      throw new MarketplaceError('Invalid local cover image path.', 400, 'INVALID_IMAGE_URL');
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new MarketplaceError('Cover image URL must be a valid HTTPS URL or app path.', 400, 'INVALID_IMAGE_URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new MarketplaceError(
      'External cover image URLs must use HTTPS.',
      400,
      'INSECURE_IMAGE_URL'
    );
  }

  if (parsed.username || parsed.password) {
    throw new MarketplaceError('Cover image URL must not contain embedded credentials.', 400, 'INVALID_IMAGE_URL');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isPrivateOrMetadataHost =
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '::1' ||
    hostname === '0.0.0.0' ||
    hostname === '169.254.169.254' ||
    /^127\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^169\.254\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    /^fc00:|^fd00:|^fe80:/i.test(hostname);

  if (!hostname || isPrivateOrMetadataHost) {
    throw new MarketplaceError(
      'Private, loopback, or metadata network URLs are not permitted.',
      400,
      'UNSAFE_IMAGE_URL'
    );
  }

  return parsed.toString();
}

export async function createOwnerProperty(
  ownerId: string,
  payload: Record<string, unknown>
): Promise<OwnerPropertyRecord> {
  const titleRaw =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : typeof payload.propertyName === 'string'
        ? payload.propertyName.trim()
        : '';
  const propertyNameRaw =
    typeof payload.propertyName === 'string' && payload.propertyName.trim()
      ? payload.propertyName.trim()
      : titleRaw;

  if (titleRaw.length < 3 || titleRaw.length > 140) {
    throw new MarketplaceError(
      'Property title must be between 3 and 140 characters.',
      400,
      'INVALID_TITLE'
    );
  }

  const neighborhood =
    typeof payload.neighborhood === 'string' ? payload.neighborhood.trim().slice(0, 100) : '';
  const address =
    typeof payload.address === 'string' ? payload.address.trim().slice(0, 300) : '';
  if (!neighborhood) {
    throw new MarketplaceError('Neighborhood / Vizag area is required.', 400, 'INVALID_NEIGHBORHOOD');
  }
  if (address.length < 4) {
    throw new MarketplaceError('Property street address is required.', 400, 'INVALID_ADDRESS');
  }

  const description =
    typeof payload.description === 'string' ? payload.description.trim().slice(0, 4000) : '';
  const city =
    typeof payload.city === 'string' && payload.city.trim()
      ? payload.city.trim().slice(0, 80)
      : 'Visakhapatnam';
  const state =
    typeof payload.state === 'string' && payload.state.trim()
      ? payload.state.trim().slice(0, 80)
      : 'Andhra Pradesh';
  const country =
    typeof payload.country === 'string' && payload.country.trim()
      ? payload.country.trim().slice(0, 80)
      : 'India';
  const postalCode =
    typeof payload.postalCode === 'string' ? payload.postalCode.trim().slice(0, 20) : '';

  const { lat, lng } = validateCoordinates(payload.latitude, payload.longitude);
  const { categoryId, categoryName } = await resolveCategoryMatch(
    payload.categoryId ?? payload.category,
    payload.propertyType
  );
  const propertyType =
    typeof payload.propertyType === 'string' && payload.propertyType.trim()
      ? payload.propertyType.trim().slice(0, 80)
      : categoryName;

  const bookingMode: BookingMode =
    payload.bookingMode === 'instant' ? 'instant' : 'owner_approval';
  const securityDeposit = Math.max(0, Number(payload.securityDeposit) || 0);
  const amenities = sanitizeStringArray(payload.amenities, 30, 60);
  const rules = sanitizeStringArray(payload.rules, 20, 200);
  const policies = sanitizeStringArray(payload.policies, 20, 300);
  const coverImageUrl = validateCoverUrlInput(payload.coverImageUrl) ?? null;

  // Owner cannot self-approve: verification_status always starts 'pending'.
  // listing_status can be 'draft' or 'published' (submitted for admin verification).
  const initialListingStatus: OwnerListingStatus =
    payload.submitForApproval === true || payload.listingStatus === 'published'
      ? 'published'
      : 'draft';

  const propertyId = await withTransaction(async (client) => {
    const ins = await client.query<{ id: string }>(
      `INSERT INTO public.properties (
         owner_id, category_id, title, property_name, description, property_type,
         address, neighborhood, city, state, country, postal_code,
         latitude, longitude, cover_image_url, amenities, rules, policies,
         security_deposit, booking_mode, verification_status, listing_status
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14, $15, $16::text[], $17::text[], $18::text[],
         $19, $20, 'pending', $21
       ) RETURNING id`,
      [
        ownerId,
        categoryId,
        titleRaw,
        propertyNameRaw,
        description || null,
        propertyType,
        address,
        neighborhood,
        city,
        state,
        country,
        postalCode || null,
        lat,
        lng,
        coverImageUrl,
        amenities,
        rules,
        policies,
        securityDeposit,
        bookingMode,
        initialListingStatus,
      ]
    );
    const createdPropId = ins.rows[0].id;

    if (coverImageUrl) {
      await client.query(
        `INSERT INTO public.property_images (property_id, image_url, caption, display_order, is_cover)
         VALUES ($1, $2, 'Cover photo', 0, true)`,
        [createdPropId, coverImageUrl]
      );
    }

    // Optional initial room created atomically if provided
    if (payload.initialRoom && typeof payload.initialRoom === 'object') {
      const r = payload.initialRoom as Record<string, unknown>;
      const rName =
        typeof r.roomName === 'string' && r.roomName.trim()
          ? r.roomName.trim().slice(0, 120)
          : 'Standard Room';
      const rType =
        typeof r.roomType === 'string' && r.roomType.trim()
          ? r.roomType.trim().slice(0, 80)
          : 'Standard Room';
      const rPrice = Number(r.pricePerNight);
      if (!Number.isFinite(rPrice) || rPrice <= 0) {
        throw new MarketplaceError('Room price must be greater than zero.', 400, 'INVALID_ROOM_PRICE');
      }
      const rDiscount =
        r.discountPrice !== null && r.discountPrice !== undefined && r.discountPrice !== ''
          ? Number(r.discountPrice)
          : null;
      if (rDiscount !== null && (!Number.isFinite(rDiscount) || rDiscount < 0 || rDiscount >= rPrice)) {
        throw new MarketplaceError(
          'Discount price must be non-negative and lower than base price.',
          400,
          'INVALID_DISCOUNT_PRICE'
        );
      }
      const rCap = Math.max(1, Math.floor(Number(r.capacity) || 2));
      const rUnits = Math.max(1, Math.floor(Number(r.totalUnits) || 1));
      const rBilling: OwnerBillingUnit =
        r.billingUnit === 'month' || r.billingUnit === 'day' || r.billingUnit === 'hour'
          ? r.billingUnit
          : 'night';
      const rAmenities = sanitizeStringArray(r.amenities, 25, 60);
      const rDesc = typeof r.description === 'string' ? r.description.trim().slice(0, 1500) : '';

      const roomIns = await client.query<{ id: string }>(
        `INSERT INTO public.rooms (
           property_id, room_name, description, room_type, capacity, total_units,
           price_per_night, discount_price, amenities, is_available, billing_unit
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], true, $10)
         RETURNING id`,
        [
          createdPropId,
          rName,
          rDesc || null,
          rType,
          rCap,
          rUnits,
          rPrice,
          rDiscount,
          rAmenities,
          rBilling,
        ]
      );
      await syncRoomAmenitiesTx(client, roomIns.rows[0].id, rAmenities);
    }

    return createdPropId;
  });

  const created = await getOwnerPropertyById(ownerId, propertyId);
  if (!created) {
    throw new MarketplaceError('Property created but could not be reloaded.', 500, 'RELOAD_FAILED');
  }
  return created;
}

export async function updateOwnerProperty(
  ownerId: string,
  propertyId: string,
  payload: Record<string, unknown>
): Promise<OwnerPropertyRecord> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const existing = await getOwnerPropertyById(ownerId, propertyId);
  if (!existing) {
    throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
  }

  const title =
    payload.title !== undefined
      ? String(payload.title).trim()
      : existing.title;
  const propertyName =
    payload.propertyName !== undefined
      ? String(payload.propertyName).trim() || title
      : existing.propertyName;

  if (title.length < 3 || title.length > 140) {
    throw new MarketplaceError(
      'Property title must be between 3 and 140 characters.',
      400,
      'INVALID_TITLE'
    );
  }

  const neighborhood =
    payload.neighborhood !== undefined
      ? String(payload.neighborhood).trim().slice(0, 100)
      : existing.neighborhood;
  const address =
    payload.address !== undefined
      ? String(payload.address).trim().slice(0, 300)
      : existing.address;

  if (!neighborhood || address.length < 4) {
    throw new MarketplaceError('Valid neighborhood and street address are required.', 400, 'INVALID_LOCATION');
  }

  const description =
    payload.description !== undefined
      ? String(payload.description).trim().slice(0, 4000)
      : existing.description;
  const city =
    payload.city !== undefined && String(payload.city).trim()
      ? String(payload.city).trim().slice(0, 80)
      : existing.city;
  const state =
    payload.state !== undefined && String(payload.state).trim()
      ? String(payload.state).trim().slice(0, 80)
      : existing.state;
  const country =
    payload.country !== undefined && String(payload.country).trim()
      ? String(payload.country).trim().slice(0, 80)
      : existing.country;
  const postalCode =
    payload.postalCode !== undefined
      ? String(payload.postalCode).trim().slice(0, 20)
      : existing.postalCode;

  const { lat, lng } = validateCoordinates(
    payload.latitude !== undefined ? payload.latitude : existing.latitude,
    payload.longitude !== undefined ? payload.longitude : existing.longitude
  );

  let categoryId = existing.categoryId;
  let propertyType = existing.propertyType;
  if (
    payload.categoryId !== undefined ||
    payload.category !== undefined ||
    payload.propertyType !== undefined
  ) {
    const resolved = await resolveCategoryMatch(
      payload.categoryId ?? payload.category ?? existing.categoryName,
      payload.propertyType ?? existing.propertyType
    );
    categoryId = resolved.categoryId;
    propertyType =
      typeof payload.propertyType === 'string' && payload.propertyType.trim()
        ? payload.propertyType.trim().slice(0, 80)
        : resolved.categoryName;
  }

  const bookingMode: BookingMode =
    payload.bookingMode !== undefined
      ? payload.bookingMode === 'instant'
        ? 'instant'
        : 'owner_approval'
      : existing.bookingMode;

  const securityDeposit =
    payload.securityDeposit !== undefined
      ? Math.max(0, Number(payload.securityDeposit) || 0)
      : existing.securityDeposit;

  const amenities =
    payload.amenities !== undefined
      ? sanitizeStringArray(payload.amenities, 30, 60)
      : existing.amenities;
  const rules =
    payload.rules !== undefined
      ? sanitizeStringArray(payload.rules, 20, 200)
      : existing.rules;
  const policies =
    payload.policies !== undefined
      ? sanitizeStringArray(payload.policies, 20, 300)
      : existing.policies;

  const coverImageUrl =
    payload.coverImageUrl !== undefined
      ? validateCoverUrlInput(payload.coverImageUrl) ?? null
      : existing.coverImageUrl;

  // Deliberately NEVER update verification_status, average_rating, review_count, or owner_id here.
  await query(
    `UPDATE public.properties
     SET category_id = $1,
         title = $2,
         property_name = $3,
         description = $4,
         property_type = $5,
         address = $6,
         neighborhood = $7,
         city = $8,
         state = $9,
         country = $10,
         postal_code = $11,
         latitude = $12,
         longitude = $13,
         cover_image_url = $14,
         amenities = $15::text[],
         rules = $16::text[],
         policies = $17::text[],
         security_deposit = $18,
         booking_mode = $19,
         updated_at = NOW()
     WHERE id = $20 AND owner_id = $21`,
    [
      categoryId,
      title,
      propertyName,
      description || null,
      propertyType,
      address,
      neighborhood,
      city,
      state,
      country,
      postalCode || null,
      lat,
      lng,
      coverImageUrl,
      amenities,
      rules,
      policies,
      securityDeposit,
      bookingMode,
      propertyId,
      ownerId,
    ]
  );

  const updated = await getOwnerPropertyById(ownerId, propertyId);
  if (!updated) {
    throw new MarketplaceError('Property not found after update.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function updateOwnerPropertyListingStatus(
  ownerId: string,
  propertyId: string,
  action: 'save_draft' | 'submit' | 'pause' | 'resume'
): Promise<OwnerPropertyRecord> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const existing = await getOwnerPropertyById(ownerId, propertyId);
  if (!existing) {
    throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
  }

  if (existing.listingStatus === 'suspended') {
    throw new MarketplaceError(
      'This property has been suspended by platform moderation and cannot be modified by the owner.',
      403,
      'PROPERTY_SUSPENDED'
    );
  }

  let nextListingStatus: OwnerListingStatus = existing.listingStatus;
  let nextVerificationStatus: OwnerVerificationStatus = existing.verificationStatus;

  if (action === 'save_draft') {
    nextListingStatus = 'draft';
  } else if (action === 'pause') {
    if (existing.listingStatus !== 'published') {
      throw new MarketplaceError(
        'Only published or submitted properties can be paused.',
        409,
        'INVALID_TRANSITION'
      );
    }
    nextListingStatus = 'unpublished';
  } else if (action === 'resume') {
    if (existing.listingStatus !== 'unpublished') {
      throw new MarketplaceError(
        'Only paused properties can be resumed.',
        409,
        'INVALID_TRANSITION'
      );
    }
    nextListingStatus = 'published';
  } else if (action === 'submit') {
    if (existing.rooms.length === 0) {
      throw new MarketplaceError(
        'Add at least one room or unit before submitting this property for approval.',
        400,
        'ROOM_REQUIRED'
      );
    }
    nextListingStatus = 'published';
    // If previously rejected, resubmit resets to 'pending' (never self-approves to 'verified')
    if (existing.verificationStatus === 'rejected') {
      nextVerificationStatus = 'pending';
    }
  } else {
    throw new MarketplaceError(
      'Action must be save_draft, submit, pause, or resume.',
      400,
      'INVALID_ACTION'
    );
  }

  await query(
    `UPDATE public.properties
     SET listing_status = $1,
         verification_status = $2,
         updated_at = NOW()
     WHERE id = $3 AND owner_id = $4`,
    [nextListingStatus, nextVerificationStatus, propertyId, ownerId]
  );

  const updated = await getOwnerPropertyById(ownerId, propertyId);
  if (!updated) {
    throw new MarketplaceError('Property not found.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function deleteOwnerProperty(
  ownerId: string,
  propertyId: string
): Promise<void> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const imageUrlsToRemove: string[] = [];

  await withTransaction(async (client) => {
    const propRes = await client.query<{ id: string }>(
      `SELECT id FROM public.properties WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [propertyId, ownerId]
    );
    if (propRes.rows.length === 0) {
      throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
    }

    const bkgCheck = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.bookings WHERE property_id = $1`,
      [propertyId]
    );
    if (Number(bkgCheck.rows[0]?.total || 0) > 0) {
      throw new MarketplaceError(
        'Properties with existing booking history cannot be deleted. Pause the listing instead.',
        409,
        'PROPERTY_HAS_BOOKINGS'
      );
    }

    const holdCheck = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM public.inventory_holds
       WHERE property_id = $1 AND hold_status = 'active' AND expires_at > NOW()`,
      [propertyId]
    );
    if (Number(holdCheck.rows[0]?.total || 0) > 0) {
      throw new MarketplaceError(
        'Property has active guest inventory holds and cannot be deleted right now.',
        409,
        'PROPERTY_HAS_HOLDS'
      );
    }

    const pImgs = await client.query<{ image_url: string }>(
      `SELECT image_url FROM public.property_images WHERE property_id = $1`,
      [propertyId]
    );
    const rImgs = await client.query<{ image_url: string }>(
      `SELECT ri.image_url
       FROM public.room_images ri
       JOIN public.rooms r ON r.id = ri.room_id
       WHERE r.property_id = $1`,
      [propertyId]
    );
    for (const row of [...pImgs.rows, ...rImgs.rows]) {
      imageUrlsToRemove.push(row.image_url);
    }

    await client.query(
      `DELETE FROM public.properties WHERE id = $1 AND owner_id = $2`,
      [propertyId, ownerId]
    );
  });

  await Promise.all(imageUrlsToRemove.map((u) => deleteImageFromStayFinderStorage(u)));
}

// --- OWNER ROOMS ---
async function syncRoomAmenitiesTx(
  client: PoolClient,
  roomId: string,
  amenities: string[]
): Promise<void> {
  await client.query(`DELETE FROM public.room_amenities WHERE room_id = $1`, [roomId]);
  if (amenities.length === 0) return;
  for (const label of amenities) {
    await client.query(
      `INSERT INTO public.room_amenities (room_id, label) VALUES ($1, $2)`,
      [roomId, label]
    );
  }
}

export async function getOwnerPropertyRooms(
  ownerId: string,
  propertyId: string
): Promise<OwnerRoomRecord[]> {
  const prop = await getOwnerPropertyById(ownerId, propertyId);
  if (!prop) {
    throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
  }
  return prop.rooms;
}

export async function createOwnerRoom(
  ownerId: string,
  propertyId: string,
  payload: Record<string, unknown>
): Promise<OwnerRoomRecord> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const roomName = typeof payload.roomName === 'string' ? payload.roomName.trim().slice(0, 120) : '';
  if (roomName.length < 2) {
    throw new MarketplaceError('Room name must be at least 2 characters.', 400, 'INVALID_ROOM_NAME');
  }
  const roomType =
    typeof payload.roomType === 'string' && payload.roomType.trim()
      ? payload.roomType.trim().slice(0, 80)
      : 'Standard Room';
  const description =
    typeof payload.description === 'string' ? payload.description.trim().slice(0, 1500) : '';
  const capacity = Math.floor(Number(payload.capacity));
  if (!Number.isFinite(capacity) || capacity < 1 || capacity > 30) {
    throw new MarketplaceError('Room capacity must be between 1 and 30 guests.', 400, 'INVALID_CAPACITY');
  }
  const totalUnits = Math.floor(Number(payload.totalUnits));
  if (!Number.isFinite(totalUnits) || totalUnits < 1 || totalUnits > 500) {
    throw new MarketplaceError('Total units must be between 1 and 500.', 400, 'INVALID_UNITS');
  }
  const pricePerNight = Number(payload.pricePerNight);
  if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
    throw new MarketplaceError('Price must be greater than zero.', 400, 'INVALID_PRICE');
  }

  let discountPrice: number | null = null;
  if (
    payload.discountPrice !== undefined &&
    payload.discountPrice !== null &&
    payload.discountPrice !== ''
  ) {
    discountPrice = Number(payload.discountPrice);
    if (!Number.isFinite(discountPrice) || discountPrice < 0 || discountPrice >= pricePerNight) {
      throw new MarketplaceError(
        'Discount price must be non-negative and lower than standard price.',
        400,
        'INVALID_DISCOUNT_PRICE'
      );
    }
  }

  const billingUnit: OwnerBillingUnit =
    payload.billingUnit === 'month' ||
    payload.billingUnit === 'day' ||
    payload.billingUnit === 'hour' ||
    payload.billingUnit === 'night'
      ? payload.billingUnit
      : 'night';

  const isAvailable = payload.isAvailable === undefined ? true : Boolean(payload.isAvailable);
  const amenities = sanitizeStringArray(payload.amenities, 25, 60);

  const createdRoomId = await withTransaction(async (client) => {
    const ownerCheck = await client.query<{ id: string }>(
      `SELECT id FROM public.properties WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [propertyId, ownerId]
    );
    if (ownerCheck.rows.length === 0) {
      throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
    }

    const ins = await client.query<{ id: string }>(
      `INSERT INTO public.rooms (
         property_id, room_name, description, room_type, capacity, total_units,
         price_per_night, discount_price, amenities, is_available, billing_unit
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11)
       RETURNING id`,
      [
        propertyId,
        roomName,
        description || null,
        roomType,
        capacity,
        totalUnits,
        pricePerNight,
        discountPrice,
        amenities,
        isAvailable,
        billingUnit,
      ]
    );
    const roomId = ins.rows[0].id;
    await syncRoomAmenitiesTx(client, roomId, amenities);
    return roomId;
  });

  const rooms = await getOwnerPropertyRooms(ownerId, propertyId);
  const created = rooms.find((r) => r.id === createdRoomId);
  if (!created) {
    throw new MarketplaceError('Room created but could not be reloaded.', 500, 'RELOAD_FAILED');
  }
  return created;
}

export async function updateOwnerRoom(
  ownerId: string,
  roomId: string,
  payload: Record<string, unknown>
): Promise<OwnerRoomRecord> {
  if (!isValidUuid(roomId)) {
    throw new MarketplaceError('Invalid room ID.', 400, 'INVALID_ID');
  }

  const propertyId = await withTransaction(async (client) => {
    const existingRes = await client.query<{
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
    }>(
      `SELECT r.*
       FROM public.rooms r
       JOIN public.properties p ON p.id = r.property_id
       WHERE r.id = $1 AND p.owner_id = $2
       FOR UPDATE OF r`,
      [roomId, ownerId]
    );
    if (existingRes.rows.length === 0) {
      throw new MarketplaceError('Room not found or access denied.', 404, 'NOT_FOUND');
    }
    const existing = existingRes.rows[0];

    const roomName =
      payload.roomName !== undefined
        ? String(payload.roomName).trim().slice(0, 120)
        : existing.room_name;
    if (roomName.length < 2) {
      throw new MarketplaceError('Room name must be at least 2 characters.', 400, 'INVALID_ROOM_NAME');
    }

    const roomType =
      payload.roomType !== undefined && String(payload.roomType).trim()
        ? String(payload.roomType).trim().slice(0, 80)
        : existing.room_type || 'Standard Room';
    const description =
      payload.description !== undefined
        ? String(payload.description).trim().slice(0, 1500)
        : existing.description || '';
    const capacity =
      payload.capacity !== undefined
        ? Math.floor(Number(payload.capacity))
        : Number(existing.capacity);
    if (!Number.isFinite(capacity) || capacity < 1 || capacity > 30) {
      throw new MarketplaceError('Room capacity must be between 1 and 30 guests.', 400, 'INVALID_CAPACITY');
    }
    const totalUnits =
      payload.totalUnits !== undefined
        ? Math.floor(Number(payload.totalUnits))
        : Number(existing.total_units);
    if (!Number.isFinite(totalUnits) || totalUnits < 1 || totalUnits > 500) {
      throw new MarketplaceError('Total units must be between 1 and 500.', 400, 'INVALID_UNITS');
    }
    const pricePerNight =
      payload.pricePerNight !== undefined
        ? Number(payload.pricePerNight)
        : Number(existing.price_per_night);
    if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
      throw new MarketplaceError('Price must be greater than zero.', 400, 'INVALID_PRICE');
    }

    let discountPrice: number | null =
      existing.discount_price !== null && existing.discount_price !== undefined
        ? Number(existing.discount_price)
        : null;
    if (payload.discountPrice !== undefined) {
      if (payload.discountPrice === null || payload.discountPrice === '') {
        discountPrice = null;
      } else {
        discountPrice = Number(payload.discountPrice);
        if (!Number.isFinite(discountPrice) || discountPrice < 0 || discountPrice >= pricePerNight) {
          throw new MarketplaceError(
            'Discount price must be non-negative and lower than base price.',
            400,
            'INVALID_DISCOUNT_PRICE'
          );
        }
      }
    } else if (discountPrice !== null && discountPrice >= pricePerNight) {
      discountPrice = null;
    }

    const billingUnit: OwnerBillingUnit =
      payload.billingUnit !== undefined
        ? payload.billingUnit === 'month' ||
          payload.billingUnit === 'day' ||
          payload.billingUnit === 'hour' ||
          payload.billingUnit === 'night'
          ? payload.billingUnit
          : 'night'
        : existing.billing_unit === 'month' ||
            existing.billing_unit === 'day' ||
            existing.billing_unit === 'hour'
          ? existing.billing_unit
          : 'night';

    const isAvailable =
      payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : Boolean(existing.is_available);

    const amenities =
      payload.amenities !== undefined
        ? sanitizeStringArray(payload.amenities, 25, 60)
        : Array.isArray(existing.amenities)
          ? existing.amenities
          : [];

    await client.query(
      `UPDATE public.rooms
       SET room_name = $1,
           description = $2,
           room_type = $3,
           capacity = $4,
           total_units = $5,
           price_per_night = $6,
           discount_price = $7,
           amenities = $8::text[],
           is_available = $9,
           billing_unit = $10,
           updated_at = NOW()
       WHERE id = $11`,
      [
        roomName,
        description || null,
        roomType,
        capacity,
        totalUnits,
        pricePerNight,
        discountPrice,
        amenities,
        isAvailable,
        billingUnit,
        roomId,
      ]
    );

    if (payload.amenities !== undefined) {
      await syncRoomAmenitiesTx(client, roomId, amenities);
    }

    return existing.property_id;
  });

  const rooms = await getOwnerPropertyRooms(ownerId, propertyId);
  const updated = rooms.find((r) => r.id === roomId);
  if (!updated) {
    throw new MarketplaceError('Room not found after update.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function deleteOwnerRoom(ownerId: string, roomId: string): Promise<void> {
  if (!isValidUuid(roomId)) {
    throw new MarketplaceError('Invalid room ID.', 400, 'INVALID_ID');
  }

  const imageUrlsToRemove: string[] = [];

  await withTransaction(async (client) => {
    const roomRes = await client.query<{ id: string }>(
      `SELECT r.id
       FROM public.rooms r
       JOIN public.properties p ON p.id = r.property_id
       WHERE r.id = $1 AND p.owner_id = $2
       FOR UPDATE OF r`,
      [roomId, ownerId]
    );
    if (roomRes.rows.length === 0) {
      throw new MarketplaceError('Room not found or access denied.', 404, 'NOT_FOUND');
    }

    const bkgCheck = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.bookings WHERE room_id = $1`,
      [roomId]
    );
    if (Number(bkgCheck.rows[0]?.total || 0) > 0) {
      throw new MarketplaceError(
        'Cannot delete room because booking history exists for this room. Pause room availability instead.',
        409,
        'ROOM_HAS_BOOKINGS'
      );
    }

    const holdCheck = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM public.inventory_holds
       WHERE room_id = $1 AND hold_status = 'active' AND expires_at > NOW()`,
      [roomId]
    );
    if (Number(holdCheck.rows[0]?.total || 0) > 0) {
      throw new MarketplaceError(
        'Cannot delete room while an active guest inventory hold exists.',
        409,
        'ROOM_HAS_ACTIVE_HOLD'
      );
    }

    const imgs = await client.query<{ image_url: string }>(
      `SELECT image_url FROM public.room_images WHERE room_id = $1`,
      [roomId]
    );
    for (const row of imgs.rows) {
      imageUrlsToRemove.push(row.image_url);
    }

    await client.query(`DELETE FROM public.rooms WHERE id = $1`, [roomId]);
  });

  await Promise.all(imageUrlsToRemove.map((u) => deleteImageFromStayFinderStorage(u)));
}

// --- PROPERTY & ROOM PHOTO GALLERY + SUPABASE STORAGE ---
async function syncPropertyCoverFromImagesTx(
  client: PoolClient,
  propertyId: string
): Promise<void> {
  const imgs = await client.query<{ id: string; image_url: string; is_cover: boolean }>(
    `SELECT id, image_url, is_cover
     FROM public.property_images
     WHERE property_id = $1
     ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
    [propertyId]
  );

  if (imgs.rows.length === 0) {
    await client.query(
      `UPDATE public.properties SET cover_image_url = NULL, updated_at = NOW() WHERE id = $1`,
      [propertyId]
    );
    return;
  }

  let coverRow = imgs.rows.find((r) => r.is_cover);
  if (!coverRow) {
    coverRow = imgs.rows[0];
    await client.query(
      `UPDATE public.property_images SET is_cover = (id = $1) WHERE property_id = $2`,
      [coverRow.id, propertyId]
    );
  }

  await client.query(
    `UPDATE public.properties SET cover_image_url = $1, updated_at = NOW() WHERE id = $2`,
    [coverRow.image_url, propertyId]
  );
}

export async function uploadOwnerPropertyImage(
  ownerId: string,
  propertyId: string,
  payload: {
    fileBase64?: unknown;
    mimeType?: unknown;
    caption?: unknown;
    isCover?: unknown;
  }
): Promise<OwnerImageRecord> {
  if (!isValidUuid(propertyId)) {
    throw new MarketplaceError('Invalid property ID.', 400, 'INVALID_ID');
  }

  const propCheck = await query<{ id: string }>(
    `SELECT id FROM public.properties WHERE id = $1 AND owner_id = $2 LIMIT 1`,
    [propertyId, ownerId]
  );
  if (propCheck.rows.length === 0) {
    throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
  }

  const { buffer, mimeType, ext } = decodeAndValidateImageUpload(payload);
  const objectPath = `owners/${ownerId}/properties/${propertyId}/${crypto.randomUUID()}.${ext}`;
  const publicUrl = await uploadImageToStayFinderStorage({ objectPath, buffer, mimeType });

  const caption =
    typeof payload.caption === 'string' && payload.caption.trim()
      ? payload.caption.trim().slice(0, 200)
      : null;

  try {
    const inserted = await withTransaction(async (client) => {
      const countRes = await client.query<{ count: number; max_order: number | null }>(
        `SELECT COUNT(*)::int AS count, MAX(display_order)::int AS max_order
         FROM public.property_images
         WHERE property_id = $1`,
        [propertyId]
      );
      const count = Number(countRes.rows[0]?.count || 0);
      const nextOrder = countRes.rows[0]?.max_order !== null && countRes.rows[0]?.max_order !== undefined
        ? Number(countRes.rows[0].max_order) + 1
        : 0;
      const shouldBeCover = Boolean(payload.isCover) || count === 0;

      if (shouldBeCover) {
        await client.query(
          `UPDATE public.property_images SET is_cover = false WHERE property_id = $1`,
          [propertyId]
        );
      }

      const ins = await client.query<{
        id: string;
        image_url: string;
        caption: string | null;
        display_order: number;
        is_cover: boolean;
        created_at: string | Date;
      }>(
        `INSERT INTO public.property_images (property_id, image_url, caption, display_order, is_cover)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, image_url, caption, display_order, is_cover, created_at`,
        [propertyId, publicUrl, caption, nextOrder, shouldBeCover]
      );

      await syncPropertyCoverFromImagesTx(client, propertyId);
      return ins.rows[0];
    });

    return {
      id: inserted.id,
      imageUrl: inserted.image_url,
      caption: inserted.caption,
      displayOrder: Number(inserted.display_order) || 0,
      isCover: Boolean(inserted.is_cover),
      createdAt: toIsoString(inserted.created_at),
    };
  } catch (err) {
    await deleteImageFromStayFinderStorage(publicUrl);
    throw err;
  }
}

export async function updateOwnerPropertyImage(
  ownerId: string,
  propertyId: string,
  imageId: string,
  payload: { caption?: unknown; isCover?: unknown }
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(propertyId) || !isValidUuid(imageId)) {
    throw new MarketplaceError('Invalid property or image ID.', 400, 'INVALID_ID');
  }

  await withTransaction(async (client) => {
    const check = await client.query<{ id: string }>(
      `SELECT pi.id
       FROM public.property_images pi
       JOIN public.properties p ON p.id = pi.property_id
       WHERE pi.id = $1 AND pi.property_id = $2 AND p.owner_id = $3
       FOR UPDATE OF pi`,
      [imageId, propertyId, ownerId]
    );
    if (check.rows.length === 0) {
      throw new MarketplaceError('Property image not found or access denied.', 404, 'NOT_FOUND');
    }

    if (payload.caption !== undefined) {
      const cleanCaption =
        typeof payload.caption === 'string' && payload.caption.trim()
          ? payload.caption.trim().slice(0, 200)
          : null;
      await client.query(`UPDATE public.property_images SET caption = $1 WHERE id = $2`, [
        cleanCaption,
        imageId,
      ]);
    }

    if (payload.isCover === true) {
      await client.query(
        `UPDATE public.property_images SET is_cover = (id = $1) WHERE property_id = $2`,
        [imageId, propertyId]
      );
      await syncPropertyCoverFromImagesTx(client, propertyId);
    }
  });

  const prop = await getOwnerPropertyById(ownerId, propertyId);
  return prop?.images || [];
}

export async function reorderOwnerPropertyImages(
  ownerId: string,
  propertyId: string,
  orderedImageIds: unknown
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(propertyId) || !Array.isArray(orderedImageIds)) {
    throw new MarketplaceError('Valid propertyId and imageIds array are required.', 400, 'INVALID_INPUT');
  }

  const cleanIds = orderedImageIds.filter((id): id is string => isValidUuid(id));
  await withTransaction(async (client) => {
    const ownerRes = await client.query<{ id: string }>(
      `SELECT id FROM public.properties WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [propertyId, ownerId]
    );
    if (ownerRes.rows.length === 0) {
      throw new MarketplaceError('Property not found or access denied.', 404, 'NOT_FOUND');
    }

    for (let idx = 0; idx < cleanIds.length; idx += 1) {
      await client.query(
        `UPDATE public.property_images
         SET display_order = $1
         WHERE id = $2 AND property_id = $3`,
        [idx, cleanIds[idx], propertyId]
      );
    }
  });

  const prop = await getOwnerPropertyById(ownerId, propertyId);
  return prop?.images || [];
}

export async function deleteOwnerPropertyImage(
  ownerId: string,
  propertyId: string,
  imageId: string
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(propertyId) || !isValidUuid(imageId)) {
    throw new MarketplaceError('Invalid property or image ID.', 400, 'INVALID_ID');
  }

  let deletedUrl = '';
  await withTransaction(async (client) => {
    const imgRes = await client.query<{ id: string; image_url: string }>(
      `SELECT pi.id, pi.image_url
       FROM public.property_images pi
       JOIN public.properties p ON p.id = pi.property_id
       WHERE pi.id = $1 AND pi.property_id = $2 AND p.owner_id = $3
       FOR UPDATE OF pi`,
      [imageId, propertyId, ownerId]
    );
    if (imgRes.rows.length === 0) {
      throw new MarketplaceError('Property image not found or access denied.', 404, 'NOT_FOUND');
    }
    deletedUrl = imgRes.rows[0].image_url;

    await client.query(`DELETE FROM public.property_images WHERE id = $1`, [imageId]);
    await syncPropertyCoverFromImagesTx(client, propertyId);
  });

  await deleteImageFromStayFinderStorage(deletedUrl);
  const prop = await getOwnerPropertyById(ownerId, propertyId);
  return prop?.images || [];
}

// --- ROOM PHOTO GALLERY ---
export async function uploadOwnerRoomImage(
  ownerId: string,
  roomId: string,
  payload: {
    fileBase64?: unknown;
    mimeType?: unknown;
    caption?: unknown;
    isCover?: unknown;
  }
): Promise<OwnerImageRecord> {
  if (!isValidUuid(roomId)) {
    throw new MarketplaceError('Invalid room ID.', 400, 'INVALID_ID');
  }

  const roomCheck = await query<{ id: string; property_id: string }>(
    `SELECT r.id, r.property_id
     FROM public.rooms r
     JOIN public.properties p ON p.id = r.property_id
     WHERE r.id = $1 AND p.owner_id = $2
     LIMIT 1`,
    [roomId, ownerId]
  );
  if (roomCheck.rows.length === 0) {
    throw new MarketplaceError('Room not found or access denied.', 404, 'NOT_FOUND');
  }

  const { buffer, mimeType, ext } = decodeAndValidateImageUpload(payload);
  const objectPath = `owners/${ownerId}/rooms/${roomId}/${crypto.randomUUID()}.${ext}`;
  const publicUrl = await uploadImageToStayFinderStorage({ objectPath, buffer, mimeType });

  const caption =
    typeof payload.caption === 'string' && payload.caption.trim()
      ? payload.caption.trim().slice(0, 200)
      : null;

  try {
    const inserted = await withTransaction(async (client) => {
      const countRes = await client.query<{ count: number; max_order: number | null }>(
        `SELECT COUNT(*)::int AS count, MAX(display_order)::int AS max_order
         FROM public.room_images
         WHERE room_id = $1`,
        [roomId]
      );
      const count = Number(countRes.rows[0]?.count || 0);
      const nextOrder = countRes.rows[0]?.max_order !== null && countRes.rows[0]?.max_order !== undefined
        ? Number(countRes.rows[0].max_order) + 1
        : 0;
      const shouldBeCover = Boolean(payload.isCover) || count === 0;

      if (shouldBeCover) {
        await client.query(`UPDATE public.room_images SET is_cover = false WHERE room_id = $1`, [
          roomId,
        ]);
      }

      const ins = await client.query<{
        id: string;
        image_url: string;
        caption: string | null;
        display_order: number;
        is_cover: boolean;
        created_at: string | Date;
      }>(
        `INSERT INTO public.room_images (room_id, image_url, caption, display_order, is_cover)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, image_url, caption, display_order, is_cover, created_at`,
        [roomId, publicUrl, caption, nextOrder, shouldBeCover]
      );
      return ins.rows[0];
    });

    return {
      id: inserted.id,
      imageUrl: inserted.image_url,
      caption: inserted.caption,
      displayOrder: Number(inserted.display_order) || 0,
      isCover: Boolean(inserted.is_cover),
      createdAt: toIsoString(inserted.created_at),
    };
  } catch (err) {
    await deleteImageFromStayFinderStorage(publicUrl);
    throw err;
  }
}

export async function updateOwnerRoomImage(
  ownerId: string,
  roomId: string,
  imageId: string,
  payload: { caption?: unknown; isCover?: unknown }
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(roomId) || !isValidUuid(imageId)) {
    throw new MarketplaceError('Invalid room or image ID.', 400, 'INVALID_ID');
  }

  await withTransaction(async (client) => {
    const check = await client.query<{ id: string }>(
      `SELECT ri.id
       FROM public.room_images ri
       JOIN public.rooms r ON r.id = ri.room_id
       JOIN public.properties p ON p.id = r.property_id
       WHERE ri.id = $1 AND ri.room_id = $2 AND p.owner_id = $3
       FOR UPDATE OF ri`,
      [imageId, roomId, ownerId]
    );
    if (check.rows.length === 0) {
      throw new MarketplaceError('Room image not found or access denied.', 404, 'NOT_FOUND');
    }

    if (payload.caption !== undefined) {
      const cleanCaption =
        typeof payload.caption === 'string' && payload.caption.trim()
          ? payload.caption.trim().slice(0, 200)
          : null;
      await client.query(`UPDATE public.room_images SET caption = $1 WHERE id = $2`, [
        cleanCaption,
        imageId,
      ]);
    }

    if (payload.isCover === true) {
      await client.query(`UPDATE public.room_images SET is_cover = (id = $1) WHERE room_id = $2`, [
        imageId,
        roomId,
      ]);
    }
  });

  const imgs = await query<RawOwnerImageRow>(
    `SELECT id, room_id AS entity_id, image_url, caption, display_order, is_cover, created_at
     FROM public.room_images
     WHERE room_id = $1
     ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
    [roomId]
  );
  return imgs.rows.map((img) => ({
    id: img.id,
    imageUrl: resolveStorageImageUrl(img.image_url),
    caption: img.caption || null,
    displayOrder: Number(img.display_order) || 0,
    isCover: Boolean(img.is_cover),
    createdAt: toIsoString(img.created_at),
  }));
}

export async function reorderOwnerRoomImages(
  ownerId: string,
  roomId: string,
  orderedImageIds: unknown
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(roomId) || !Array.isArray(orderedImageIds)) {
    throw new MarketplaceError('Valid roomId and imageIds array are required.', 400, 'INVALID_INPUT');
  }

  const cleanIds = orderedImageIds.filter((id): id is string => isValidUuid(id));
  await withTransaction(async (client) => {
    const ownerRes = await client.query<{ id: string }>(
      `SELECT r.id
       FROM public.rooms r
       JOIN public.properties p ON p.id = r.property_id
       WHERE r.id = $1 AND p.owner_id = $2
       FOR UPDATE OF r`,
      [roomId, ownerId]
    );
    if (ownerRes.rows.length === 0) {
      throw new MarketplaceError('Room not found or access denied.', 404, 'NOT_FOUND');
    }

    for (let idx = 0; idx < cleanIds.length; idx += 1) {
      await client.query(
        `UPDATE public.room_images SET display_order = $1 WHERE id = $2 AND room_id = $3`,
        [idx, cleanIds[idx], roomId]
      );
    }
  });

  const imgs = await query<RawOwnerImageRow>(
    `SELECT id, room_id AS entity_id, image_url, caption, display_order, is_cover, created_at
     FROM public.room_images
     WHERE room_id = $1
     ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
    [roomId]
  );
  return imgs.rows.map((img) => ({
    id: img.id,
    imageUrl: resolveStorageImageUrl(img.image_url),
    caption: img.caption || null,
    displayOrder: Number(img.display_order) || 0,
    isCover: Boolean(img.is_cover),
    createdAt: toIsoString(img.created_at),
  }));
}

export async function deleteOwnerRoomImage(
  ownerId: string,
  roomId: string,
  imageId: string
): Promise<OwnerImageRecord[]> {
  if (!isValidUuid(roomId) || !isValidUuid(imageId)) {
    throw new MarketplaceError('Invalid room or image ID.', 400, 'INVALID_ID');
  }

  let deletedUrl = '';
  await withTransaction(async (client) => {
    const imgRes = await client.query<{ id: string; image_url: string; is_cover: boolean }>(
      `SELECT ri.id, ri.image_url, ri.is_cover
       FROM public.room_images ri
       JOIN public.rooms r ON r.id = ri.room_id
       JOIN public.properties p ON p.id = r.property_id
       WHERE ri.id = $1 AND ri.room_id = $2 AND p.owner_id = $3
       FOR UPDATE OF ri`,
      [imageId, roomId, ownerId]
    );
    if (imgRes.rows.length === 0) {
      throw new MarketplaceError('Room image not found or access denied.', 404, 'NOT_FOUND');
    }
    deletedUrl = imgRes.rows[0].image_url;
    await client.query(`DELETE FROM public.room_images WHERE id = $1`, [imageId]);

    if (imgRes.rows[0].is_cover) {
      const nextImg = await client.query<{ id: string }>(
        `SELECT id FROM public.room_images WHERE room_id = $1 ORDER BY display_order ASC, created_at ASC LIMIT 1`,
        [roomId]
      );
      if (nextImg.rows[0]) {
        await client.query(`UPDATE public.room_images SET is_cover = true WHERE id = $1`, [
          nextImg.rows[0].id,
        ]);
      }
    }
  });

  await deleteImageFromStayFinderStorage(deletedUrl);
  const imgs = await query<RawOwnerImageRow>(
    `SELECT id, room_id AS entity_id, image_url, caption, display_order, is_cover, created_at
     FROM public.room_images
     WHERE room_id = $1
     ORDER BY is_cover DESC, display_order ASC, created_at ASC`,
    [roomId]
  );
  return imgs.rows.map((img) => ({
    id: img.id,
    imageUrl: resolveStorageImageUrl(img.image_url),
    caption: img.caption || null,
    displayOrder: Number(img.display_order) || 0,
    isCover: Boolean(img.is_cover),
    createdAt: toIsoString(img.created_at),
  }));
}

// --- OWNER BOOKINGS & APPROVAL WORKFLOW ---
export async function getOwnerBookings(
  ownerId: string,
  filter = 'all'
): Promise<BookingRecord[]> {
  await expireStaleHoldsAndPendingPayments();

  const clauses = [`b.owner_id = $1`];
  if (filter === 'pending') {
    clauses.push(`b.booking_status IN ('pending', 'payment_pending')`);
  } else if (filter === 'confirmed') {
    clauses.push(`b.booking_status = 'confirmed'`);
  } else if (filter === 'upcoming') {
    clauses.push(`b.booking_status IN ('confirmed', 'payment_pending') AND b.check_in >= CURRENT_DATE`);
  } else if (filter === 'in_progress') {
    clauses.push(
      `b.booking_status = 'confirmed' AND b.check_in <= CURRENT_DATE AND b.check_out > CURRENT_DATE`
    );
  } else if (filter === 'completed') {
    clauses.push(
      `(b.booking_status = 'completed' OR (b.booking_status = 'confirmed' AND b.check_out <= CURRENT_DATE))`
    );
  } else if (filter === 'cancelled') {
    clauses.push(`b.booking_status IN ('cancelled', 'rejected', 'expired')`);
  }

  const res = await query<RawBookingRow>(
    `${BOOKING_SELECT_SQL}
     WHERE ${clauses.join(' AND ')}
     ORDER BY
       CASE WHEN b.booking_status = 'pending' THEN 0 ELSE 1 END ASC,
       b.created_at DESC`,
    [ownerId]
  );
  return res.rows.map(mapBookingRow);
}

export async function getOwnerBookingById(
  ownerId: string,
  bookingId: string
): Promise<BookingRecord | null> {
  if (!isValidUuid(bookingId)) return null;
  await expireStaleHoldsAndPendingPayments();
  const res = await query<RawBookingRow>(
    `${BOOKING_SELECT_SQL}
     WHERE b.id = $1 AND b.owner_id = $2
     LIMIT 1`,
    [bookingId, ownerId]
  );
  return res.rows[0] ? mapBookingRow(res.rows[0]) : null;
}

export async function decideOwnerBooking(input: {
  ownerId: string;
  bookingId: string;
  decision: 'accept' | 'reject';
  reason?: string;
}): Promise<BookingRecord> {
  if (!isValidUuid(input.bookingId)) {
    throw new MarketplaceError('Invalid booking ID.', 400, 'INVALID_ID');
  }
  if (input.decision !== 'accept' && input.decision !== 'reject') {
    throw new MarketplaceError('Decision must be accept or reject.', 400, 'INVALID_DECISION');
  }

  await withTransaction(async (client) => {
    // Lock BOTH booking and room row in transaction to prevent duplicate or concurrent overbooking approvals
    const lockRes = await client.query<{
      id: string;
      booking_reference: string;
      customer_id: string;
      owner_id: string;
      property_id: string;
      room_id: string;
      check_in: string | Date;
      check_out: string | Date;
      quantity: number;
      total_amount: string | number;
      booking_status: string;
      room_total_units: number;
      room_is_available: boolean;
      listing_status: string;
      property_name: string | null;
      room_name: string | null;
    }>(
      `SELECT
         b.id, b.booking_reference, b.customer_id, b.owner_id,
         b.property_id, b.room_id, b.check_in, b.check_out,
         b.quantity, b.total_amount, b.booking_status,
         r.total_units AS room_total_units, r.is_available AS room_is_available,
         p.listing_status,
         COALESCE(p.property_name, p.title) AS property_name,
         r.room_name
       FROM public.bookings b
       JOIN public.rooms r ON r.id = b.room_id
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.id = $1 AND b.owner_id = $2
       FOR UPDATE OF b, r`,
      [input.bookingId, input.ownerId]
    );

    if (lockRes.rows.length === 0) {
      throw new MarketplaceError('Booking not found or access denied.', 404, 'NOT_FOUND');
    }

    const bkg = lockRes.rows[0];
    if (bkg.booking_status !== 'pending') {
      throw new MarketplaceError(
        `Booking is currently '${bkg.booking_status}' and cannot be approved or declined.`,
        409,
        'BOOKING_NOT_PENDING'
      );
    }

    const checkInStr =
      bkg.check_in instanceof Date
        ? bkg.check_in.toISOString().split('T')[0]
        : String(bkg.check_in).split('T')[0];
    const checkOutStr =
      bkg.check_out instanceof Date
        ? bkg.check_out.toISOString().split('T')[0]
        : String(bkg.check_out).split('T')[0];

    if (input.decision === 'accept') {
      if (bkg.listing_status !== 'published') {
        throw new MarketplaceError(
          'Resume or publish this property before accepting bookings.',
          409,
          'PROPERTY_NOT_PUBLISHED'
        );
      }
      if (!bkg.room_is_available) {
        throw new MarketplaceError(
          'This room is currently marked unavailable. Re-enable availability before accepting.',
          409,
          'ROOM_UNAVAILABLE'
        );
      }

      await expireStaleHoldsAndPendingPayments(client);

      const occRes = await client.query<{ booked_units: number; standalone_held_units: number }>(
        `SELECT ${buildOccupancySqlClause(true)}
         FROM public.rooms r
         WHERE r.id = $3`,
        [checkInStr, checkOutStr, bkg.room_id]
      );
      const occupied =
        Number(occRes.rows[0]?.booked_units || 0) +
        Number(occRes.rows[0]?.standalone_held_units || 0);
      const availableUnits = Math.max(0, Number(bkg.room_total_units) - occupied);

      if (availableUnits < bkg.quantity) {
        throw new MarketplaceError(
          availableUnits === 0
            ? 'Cannot accept: room inventory is sold out for these dates.'
            : `Cannot accept: only ${availableUnits} unit(s) remain available for these dates.`,
          409,
          'INSUFFICIENT_INVENTORY'
        );
      }

      const holdExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'payment_pending',
             hold_expires_at = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [holdExpiresAt, bkg.id]
      );

      await client.query(
        `INSERT INTO public.inventory_holds (
           customer_id, property_id, room_id, check_in, check_out,
           quantity, hold_status, expires_at, booking_id
         ) VALUES ($1, $2, $3, $4::date, $5::date, $6, 'active', $7, $8)`,
        [
          bkg.customer_id,
          bkg.property_id,
          bkg.room_id,
          checkInStr,
          checkOutStr,
          bkg.quantity,
          holdExpiresAt,
          bkg.id,
        ]
      );

      await insertNotificationTx(client, {
        userId: bkg.customer_id,
        type: 'booking',
        title: `Request Accepted · ${bkg.booking_reference}`,
        message: `Your request for ${bkg.property_name || 'stay'} (${bkg.room_name || 'room'}) was accepted! Complete payment of ₹${Number(bkg.total_amount).toLocaleString('en-IN')} within 30 minutes to confirm.`,
        relatedBookingId: bkg.id,
      });
    } else {
      const declineReason =
        typeof input.reason === 'string' && input.reason.trim()
          ? input.reason.trim().slice(0, 300)
          : 'Declined by property owner';

      await client.query(
        `UPDATE public.bookings
         SET booking_status = 'rejected',
             cancellation_reason = $1,
             hold_expires_at = NULL,
             updated_at = NOW()
         WHERE id = $2`,
        [declineReason, bkg.id]
      );

      await client.query(
        `UPDATE public.inventory_holds
         SET hold_status = 'cancelled'
         WHERE booking_id = $1 AND hold_status IN ('active', 'converted')`,
        [bkg.id]
      );

      await insertNotificationTx(client, {
        userId: bkg.customer_id,
        type: 'booking',
        title: `Request Declined · ${bkg.booking_reference}`,
        message: `Your booking request for ${bkg.property_name || 'stay'} was declined (${declineReason}).`,
        relatedBookingId: bkg.id,
      });
    }
  });

  const updated = await getOwnerBookingById(input.ownerId, input.bookingId);
  if (!updated) {
    throw new MarketplaceError('Booking not found after decision.', 404, 'NOT_FOUND');
  }
  return updated;
}

export async function cancelOwnerBooking(input: {
  ownerId: string;
  bookingId: string;
  reason?: string;
}): Promise<BookingRecord> {
  if (!isValidUuid(input.bookingId)) {
    throw new MarketplaceError('Invalid booking ID.', 400, 'INVALID_ID');
  }
  const cleanReason =
    typeof input.reason === 'string' && input.reason.trim()
      ? input.reason.trim().slice(0, 300)
      : 'Cancelled by property owner';

  await withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      booking_reference: string;
      customer_id: string;
      booking_status: string;
      property_name: string | null;
    }>(
      `SELECT b.id, b.booking_reference, b.customer_id, b.booking_status,
              COALESCE(p.property_name, p.title) AS property_name
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.id = $1 AND b.owner_id = $2
       FOR UPDATE OF b`,
      [input.bookingId, input.ownerId]
    );
    if (bRes.rows.length === 0) {
      throw new MarketplaceError('Booking not found or access denied.', 404, 'NOT_FOUND');
    }

    const bkg = bRes.rows[0];
    if (!['pending', 'payment_pending', 'confirmed'].includes(bkg.booking_status)) {
      throw new MarketplaceError(
        `Booking in '${bkg.booking_status}' state cannot be cancelled.`,
        409,
        'CANNOT_CANCEL'
      );
    }

    await client.query(
      `UPDATE public.bookings
       SET booking_status = 'cancelled',
           cancellation_reason = $1,
           hold_expires_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [cleanReason, bkg.id]
    );

    await client.query(
      `UPDATE public.inventory_holds
       SET hold_status = 'cancelled'
       WHERE booking_id = $1 AND hold_status IN ('active', 'converted')`,
      [bkg.id]
    );

    await insertNotificationTx(client, {
      userId: bkg.customer_id,
      type: 'booking',
      title: `Booking Cancelled by Host · ${bkg.booking_reference}`,
      message: `Your reservation at ${bkg.property_name || 'the property'} was cancelled by the host (${cleanReason}).`,
      relatedBookingId: bkg.id,
    });
  });

  const updated = await getOwnerBookingById(input.ownerId, input.bookingId);
  if (!updated) {
    throw new MarketplaceError('Booking not found after cancellation.', 404, 'NOT_FOUND');
  }
  return updated;
}

// --- OWNER MESSAGING ---
export async function getOwnerConversations(
  ownerId: string
): Promise<OwnerConversationSummary[]> {
  const res = await query<{
    thread_id: string;
    property_id: string | null;
    property_name: string | null;
    booking_id: string | null;
    booking_reference: string | null;
    customer_id: string;
    customer_name: string | null;
    customer_email: string | null;
    last_message_text: string;
    last_message_at: string | Date;
    last_sender_id: string;
    unread_count: number;
    message_count: number;
  }>(
    `WITH owner_msgs AS (
       SELECT
         m.*,
         COALESCE(m.thread_id, COALESCE(m.booking_id::text, m.property_id::text || '_' || CASE WHEN m.sender_id = $1 THEN m.receiver_id::text ELSE m.sender_id::text END)) AS eff_thread_id,
         CASE WHEN m.sender_id = $1 THEN m.receiver_id ELSE m.sender_id END AS other_user_id
       FROM public.messages m
       LEFT JOIN public.properties p ON p.id = m.property_id
       WHERE (m.sender_id = $1 OR m.receiver_id = $1)
         AND (m.property_id IS NULL OR p.owner_id = $1)
     )
     SELECT DISTINCT ON (om.eff_thread_id)
       om.eff_thread_id AS thread_id,
       om.property_id,
       COALESCE(p.property_name, p.title, 'Property Inquiry') AS property_name,
       om.booking_id,
       b.booking_reference,
       om.other_user_id AS customer_id,
       cu.full_name AS customer_name,
       cu.email AS customer_email,
       om.message_text AS last_message_text,
       om.created_at AS last_message_at,
       om.sender_id AS last_sender_id,
       (
         SELECT COUNT(*)::int FROM owner_msgs om2
         WHERE om2.eff_thread_id = om.eff_thread_id
           AND om2.receiver_id = $1
           AND om2.is_read = false
       ) AS unread_count,
       (
         SELECT COUNT(*)::int FROM owner_msgs om3
         WHERE om3.eff_thread_id = om.eff_thread_id
       ) AS message_count
     FROM owner_msgs om
     LEFT JOIN public.properties p ON p.id = om.property_id
     LEFT JOIN public.bookings b ON b.id = om.booking_id
     LEFT JOIN public.users cu ON cu.id = om.other_user_id
     ORDER BY om.eff_thread_id, om.created_at DESC`,
    [ownerId]
  );

  return res.rows
    .map((r) => ({
      threadId: r.thread_id,
      propertyId: r.property_id || '',
      propertyName: r.property_name || 'Property Inquiry',
      bookingId: r.booking_id || null,
      bookingReference: r.booking_reference || null,
      customerId: r.customer_id,
      customerName: r.customer_name || 'Guest',
      customerEmail: r.customer_email || '',
      lastMessageText: r.last_message_text,
      lastMessageAt: toIsoString(r.last_message_at),
      lastSenderId: r.last_sender_id,
      unreadCount: Number(r.unread_count) || 0,
      messageCount: Number(r.message_count) || 0,
    }))
    .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
}

export async function getOwnerThreadMessages(
  ownerId: string,
  threadId?: string
): Promise<MessageItem[]> {
  const params: unknown[] = [ownerId];
  let threadClause = '';
  if (threadId && threadId.trim()) {
    params.push(threadId.trim());
    threadClause = `AND COALESCE(m.thread_id, COALESCE(m.booking_id::text, COALESCE(m.property_id::text, 'direct') || '_' || CASE WHEN m.sender_id = $1 THEN m.receiver_id::text ELSE m.sender_id::text END)) = $2`;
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
  }>(
    `SELECT
       m.id, m.thread_id, m.property_id, m.booking_id,
       m.sender_id, m.receiver_id, m.message_text, m.created_at,
       su.full_name AS sender_name, su.role AS sender_role
     FROM public.messages m
     JOIN public.users su ON su.id = m.sender_id
     LEFT JOIN public.properties p ON p.id = m.property_id
     WHERE (m.sender_id = $1 OR m.receiver_id = $1)
       AND (m.property_id IS NULL OR p.owner_id = $1)
       ${threadClause}
     ORDER BY m.created_at ASC`,
    params
  );

  return res.rows.map((m) => {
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
      senderRole: (m.sender_role === 'owner' ? 'owner' : 'customer') as MessageItem['senderRole'],
      text: m.message_text,
      createdAt: toIsoString(m.created_at),
    };
  });
}

export async function markOwnerThreadRead(ownerId: string, threadId: string): Promise<number> {
  if (!threadId || !threadId.trim()) return 0;
  const res = await query<{ id: string }>(
    `UPDATE public.messages m
     SET is_read = true
     WHERE COALESCE(m.thread_id, COALESCE(m.booking_id::text, COALESCE(m.property_id::text, 'direct') || '_' || CASE WHEN m.sender_id = $2 THEN m.receiver_id::text ELSE m.sender_id::text END)) = $1
       AND m.receiver_id = $2
       AND m.is_read = false
       AND (
         m.property_id IS NULL
         OR EXISTS (
           SELECT 1 FROM public.properties p
           WHERE p.id = m.property_id AND p.owner_id = $2
         )
       )
     RETURNING m.id`,
    [threadId.trim(), ownerId]
  );
  return res.rows.length;
}

export async function replyOwnerMessage(input: {
  ownerId: string;
  ownerName: string;
  propertyId: string;
  bookingId?: string;
  threadId?: string;
  customerId?: string;
  text: string;
}): Promise<MessageItem> {
  const sent = await sendUserMessage({
    senderId: input.ownerId,
    senderName: input.ownerName,
    senderRole: 'owner',
    propertyId: input.propertyId,
    bookingId: input.bookingId,
    threadId: input.threadId,
    customerId: input.customerId,
    text: input.text,
  });

  await markOwnerThreadRead(input.ownerId, sent.threadId).catch(() => {});
  return sent;
}

// --- OWNER DASHBOARD AGGREGATION ---
export async function getOwnerDashboardData(ownerId: string): Promise<OwnerDashboardData> {
  await expireStaleHoldsAndPendingPayments();

  const [props, bookings, notifsRes, conversations, occRes, revenueMonthsRes] = await Promise.all([
    getOwnerProperties(ownerId),
    getOwnerBookings(ownerId, 'all'),
    getUserNotifications(ownerId),
    getOwnerConversations(ownerId),
    query<{ booked_unit_nights: number }>(
      `SELECT COALESCE(SUM(
         b.quantity * GREATEST(
           0,
           (LEAST(b.check_out, (CURRENT_DATE + 30)) - GREATEST(b.check_in, CURRENT_DATE))
         )
       ), 0)::int AS booked_unit_nights
       FROM public.bookings b
       WHERE b.owner_id = $1
         AND b.booking_status = 'confirmed'
         AND b.check_in < (CURRENT_DATE + 30)
         AND b.check_out > CURRENT_DATE`,
      [ownerId]
    ),
    query<{ month_key: string; revenue: string | number; bookings_count: number }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', COALESCE(b.paid_at, b.created_at)), 'Mon YYYY') AS month_key,
         DATE_TRUNC('month', COALESCE(b.paid_at, b.created_at)) AS month_sort,
         COALESCE(SUM(b.total_amount), 0) AS revenue,
         COUNT(*)::int AS bookings_count
       FROM public.bookings b
       WHERE b.owner_id = $1
         AND b.payment_status = 'paid'
         AND b.booking_status IN ('confirmed', 'completed')
       GROUP BY 1, 2
       ORDER BY month_sort DESC
       LIMIT 6`,
      [ownerId]
    ),
  ]);

  const publishedProperties = props.filter(
    (p) => p.listingStatus === 'published' && p.verificationStatus === 'verified'
  ).length;
  const draftProperties = props.filter((p) => p.listingStatus === 'draft').length;
  const pendingApprovalProperties = props.filter(
    (p) => p.listingStatus === 'published' && p.verificationStatus === 'pending'
  ).length;
  const pausedProperties = props.filter((p) => p.listingStatus === 'unpublished').length;
  const rejectedProperties = props.filter((p) => p.verificationStatus === 'rejected').length;
  const suspendedProperties = props.filter((p) => p.listingStatus === 'suspended').length;

  const totalRooms = props.reduce((sum, p) => sum + p.rooms.length, 0);
  const totalUnits = props.reduce((sum, p) => sum + p.totalUnits, 0);
  const activeAvailableUnits = props
    .filter((p) => p.listingStatus === 'published')
    .reduce(
      (sum, p) =>
        sum + p.rooms.filter((r) => r.isAvailable).reduce((rs, r) => rs + r.totalUnits, 0),
      0
    );

  const todayStr = new Date().toISOString().split('T')[0];
  const pendingBookingRequests = bookings.filter((b) => b.status === 'pending').length;
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed').length;
  const cancelledBookings = bookings.filter(
    (b) => b.status === 'cancelled' || b.status === 'rejected' || b.status === 'expired'
  ).length;
  const completedBookings = bookings.filter(
    (b) => b.status === 'completed' || (b.status === 'confirmed' && b.checkOut <= todayStr)
  ).length;
  const upcomingCheckIns = bookings.filter(
    (b) => b.status === 'confirmed' && b.checkIn >= todayStr
  ).length;
  const upcomingCheckOuts = bookings.filter(
    (b) => b.status === 'confirmed' && b.checkOut >= todayStr && b.checkIn <= todayStr
  ).length;

  const bookedUnitNights30d = Number(occRes.rows[0]?.booked_unit_nights || 0);
  const capacityUnitNights30d = activeAvailableUnits * 30;
  const occupancyRate30d =
    capacityUnitNights30d > 0
      ? Math.min(100, Math.round((bookedUnitNights30d / capacityUnitNights30d) * 100))
      : null;

  const totalPaidRevenue = bookings
    .filter(
      (b) =>
        b.paymentStatus === 'paid' &&
        (b.status === 'confirmed' || b.status === 'completed')
    )
    .reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);

  const pendingPaymentAmount = bookings
    .filter((b) => b.status === 'payment_pending')
    .reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);

  const monthlyRevenue = revenueMonthsRes.rows
    .slice()
    .reverse()
    .map((m) => ({
      month: m.month_key,
      revenue: Number(m.revenue) || 0,
      bookings: Number(m.bookings_count) || 0,
    }));

  return {
    metrics: {
      totalProperties: props.length,
      publishedProperties,
      draftProperties,
      pendingApprovalProperties,
      pausedProperties,
      rejectedProperties,
      suspendedProperties,
      totalRooms,
      totalUnits,
      totalBookings: bookings.length,
      pendingBookingRequests,
      confirmedBookings,
      cancelledBookings,
      completedBookings,
      upcomingCheckIns,
      upcomingCheckOuts,
      occupancyRate30d,
      bookedUnitNights30d,
      capacityUnitNights30d,
      totalPaidRevenue,
      pendingPaymentAmount,
      monthlyRevenue,
    },
    recentBookings: bookings.slice(0, 6),
    recentNotifications: notifsRes.notifications.slice(0, 6),
    recentMessages: conversations.slice(0, 5),
  };
}

export async function uploadOwnerAvatar(
  ownerId: string,
  payload: { fileBase64?: unknown; mimeType?: unknown }
): Promise<string> {
  const { buffer, mimeType, ext } = decodeAndValidateImageUpload(payload);
  const objectPath = `owners/${ownerId}/avatar/${crypto.randomUUID()}.${ext}`;
  const publicUrl = await uploadImageToStayFinderStorage({ objectPath, buffer, mimeType });

  const oldRes = await query<{ avatar_url: string | null }>(
    `SELECT avatar_url FROM public.users WHERE id = $1 LIMIT 1`,
    [ownerId]
  );
  const oldAvatar = oldRes.rows[0]?.avatar_url || null;

  await query(
    `UPDATE public.users SET avatar_url = $1, updated_at = NOW() WHERE id = $2`,
    [publicUrl, ownerId]
  );

  if (oldAvatar) {
    await deleteImageFromStayFinderStorage(oldAvatar);
  }
  return publicUrl;
}
