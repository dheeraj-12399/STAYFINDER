import { getAuthToken } from './api';

export const COOKIE_CONSENT_KEY = 'stayfinder_cookie_consent_v1';
const ANALYTICS_SESSION_KEY = 'stayfinder_anon_session_v1';

export interface CookieConsentState {
  essential: true;
  analytics: boolean;
  updatedAt: string;
}

export function readCookieConsent(): CookieConsentState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (typeof parsed.analytics !== 'boolean') return null;
    return {
      essential: true,
      analytics: parsed.analytics,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveCookieConsent(analytics: boolean): CookieConsentState {
  const next: CookieConsentState = {
    essential: true,
    analytics,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function getOrCreateSessionKey(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let key = window.sessionStorage.getItem(ANALYTICS_SESSION_KEY);
    if (!key) {
      key =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(ANALYTICS_SESSION_KEY, key);
    }
    return key;
  } catch {
    return 'ephemeral';
  }
}

export type FunnelEventName =
  | 'page_view'
  | 'search'
  | 'filter_change'
  | 'property_view'
  | 'booking_start'
  | 'booking_created'
  | 'payment_completed'
  | 'owner_listing_created'
  | 'onboarding_completed';

export function trackAnalyticsEvent(params: {
  eventName: FunnelEventName;
  area?: string;
  category?: string;
  propertyId?: string;
  metadata?: Record<string, string | number | boolean | null | undefined>;
}): void {
  const consent = readCookieConsent();
  if (!consent?.analytics) return;

  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'StayFinder',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  void fetch('/api/analytics/events', {
    method: 'POST',
    credentials: 'include',
    headers,
    keepalive: true,
    body: JSON.stringify({
      eventName: params.eventName,
      sessionKey: getOrCreateSessionKey(),
      area: params.area || undefined,
      category: params.category || undefined,
      propertyId: params.propertyId || undefined,
      metadata: params.metadata || {},
    }),
  }).catch(() => {});
}
