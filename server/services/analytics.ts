import { getPool, query } from '../db.ts';
import { redactSensitiveData, redactText } from '../utils/redaction.ts';
import { isValidUuid } from '../utils/validation.ts';
import { ensureSecurityAndAnalyticsSchema } from './securitySchema.ts';

export const ALLOWED_ANALYTICS_EVENTS = new Set([
  'page_view',
  'search',
  'filter_change',
  'property_view',
  'booking_start',
  'booking_created',
  'payment_completed',
  'owner_listing_created',
  'onboarding_completed',
]);

function normalizeDeviceType(input: unknown, userAgent?: string): 'mobile' | 'tablet' | 'desktop' | 'unknown' {
  if (input === 'mobile' || input === 'tablet' || input === 'desktop') return input;
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'unknown';
  if (/ipad|tablet|playbook|silk/.test(ua)) return 'tablet';
  if (/mobile|iphone|ipod|android.*mobile|blackberry|iemobile|opera mini/.test(ua)) return 'mobile';
  return 'desktop';
}

function normalizeReferrerDomain(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const parsed = new URL(input.trim());
    return parsed.hostname.toLowerCase().slice(0, 120) || null;
  } catch {
    const cleaned = input.trim().replace(/[^a-zA-Z0-9.-]/g, '').toLowerCase().slice(0, 120);
    return cleaned || null;
  }
}

export async function recordAnalyticsEvent(params: {
  eventName: string;
  userId?: string | null;
  userRole?: string | null;
  sessionKey?: string | null;
  area?: string | null;
  category?: string | null;
  propertyId?: string | null;
  deviceType?: string | null;
  referrerDomain?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ recorded: boolean }> {
  const cleanName = typeof params.eventName === 'string' ? params.eventName.trim() : '';
  if (!ALLOWED_ANALYTICS_EVENTS.has(cleanName)) {
    return { recorded: false };
  }

  if (!getPool()) {
    return { recorded: false };
  }

  const safePropId = isValidUuid(params.propertyId) ? params.propertyId.trim() : null;
  const safeUserId = isValidUuid(params.userId) ? params.userId.trim() : null;
  const safeMetadata = redactSensitiveData(params.metadata || {});
  const deviceType = normalizeDeviceType(params.deviceType, params.userAgent || undefined);
  const referrerDomain = normalizeReferrerDomain(params.referrerDomain);

  try {
    await ensureSecurityAndAnalyticsSchema().catch(() => {});
    await query(
      `INSERT INTO public.analytics_events (
         event_name, user_id, user_role, session_key, area, category, property_id,
         device_type, referrer_domain, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        cleanName,
        safeUserId,
        params.userRole ? redactText(params.userRole, 24) : null,
        params.sessionKey ? redactText(params.sessionKey, 64) : null,
        params.area ? redactText(params.area, 80) : null,
        params.category ? redactText(params.category, 80) : null,
        safePropId,
        deviceType,
        referrerDomain,
        JSON.stringify(safeMetadata),
      ]
    );
    return { recorded: true };
  } catch {
    return { recorded: false };
  }
}
