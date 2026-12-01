import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { verifyFirebaseIdToken } from './server/firebaseAdmin.ts';
import {
  checkDatabaseHealth,
  checkSupabaseConnection,
  closeDatabaseConnections,
} from './server/db.ts';
import {
  authenticateRequest,
  createRateLimiter,
  extractBearerToken,
  extractClientIp,
  requireAdmin,
  requireAdminAllowMfaSetup,
  requireAuth,
  requireOwner,
  requireStepUpAuth,
  requireSuperAdmin,
  requireVerifiedEmail,
} from './server/middleware/auth.ts';
import { formatApiError } from './server/utils/redaction.ts';
import { isTrustedOrigin } from './server/utils/origins.ts';
import { validateFullName, validateOptionalPhone } from './server/utils/validation.ts';
import { captureClientError, captureServerError } from './server/services/monitoring.ts';
import { recordAnalyticsEvent } from './server/services/analytics.ts';
import {
  auditDatabaseSecurityAndBackupPosture,
  ensureProductionSchema,
} from './server/services/productionSchema.ts';
import { ensureSecurityAndAnalyticsSchema } from './server/services/securitySchema.ts';
import {
  getAdminSecurityPolicy,
  getSocOverviewData,
  getSystemHealthDiagnostics,
  listSocSecurityEvents,
  pruneExpiredTelemetryLogs,
  revokeUserSessionsByAdmin,
  updateAdminSecurityPolicy,
  updateSocSecurityEventStatus,
} from './server/services/securityCenter.ts';
import {
  createSavedReport,
  deleteSavedReport,
  generateAnalyticsCsvExport,
  getBookingOccupancyAnalytics,
  getConversionFunnelAnalytics,
  getCustomerIntelligenceAnalytics,
  getExecutiveOverviewAnalytics,
  getFraudRiskAnalytics,
  getGrowthCohortAnalytics,
  getLiveActivityFeed,
  getMarketLocationAnalytics,
  getOwnerIntelligenceAnalytics,
  getPropertyIntelligenceAnalytics,
  getRevenueFinancialAnalytics,
  listSavedReports,
  runCustomReport,
  type AnalyticsQueryFilter,
} from './server/services/adminAnalytics.ts';
import {
  deleteUserAccountAndData,
  markUserOnboardingCompleted,
} from './server/services/accountLifecycle.ts';
import {
  AuthSyncError,
  getAdminMembershipByUserId,
  inferAuthProvider,
  markCurrentUserMfaEnrolled,
  syncFirebaseUserInSupabase,
  toPublicUserProfile,
  updateUserProfileInSupabase,
} from './server/services/supabaseUsers.ts';
import { ensurePhase5Schema } from './server/services/adminSchema.ts';
import { listAdminAuditLogs } from './server/services/adminAudit.ts';
import {
  getAdminPropertyDetail,
  listAdminProperties,
  listAdminReviews,
  moderateAdminProperty,
  moderateAdminReview,
} from './server/services/adminModeration.ts';
import {
  createSupportTicket,
  getAdminSupportTicketDetail,
  getSupportTicketDetailForUser,
  listAdminSupportTickets,
  listUserSupportTickets,
  replyAdminSupportTicket,
  replySupportTicketForUser,
  updateAdminSupportTicket,
} from './server/services/adminSupport.ts';
import {
  claimInitialAdminBootstrap,
  createAdminCategory,
  createAdminNeighborhood,
  deleteAdminCategory,
  deleteAdminNeighborhood,
  getAdminBookingDetail,
  getAdminBootstrapStatus,
  getAdminOverviewData,
  getAdminUserDetail,
  getPlatformSettings,
  grantAdminAccess,
  interveneAdminBooking,
  listAdminBookings,
  listAdminPayments,
  listAdminTeam,
  listAdminUsers,
  maybeAutoBootstrapInitialAdmin,
  sendAdminBroadcastNotification,
  updateAdminMembership,
  updateAdminPaymentRefund,
  updateAdminUserStatus,
  updatePlatformSettings,
} from './server/services/adminService.ts';
import {
  MarketplaceError,
  cancelCustomerBooking,
  checkAvailabilityAndQuote,
  createCustomerBooking,
  createCustomerSavedSearch,
  deleteCustomerSavedSearch,
  getCategoriesFromSupabase,
  getCustomerBookingById,
  getCustomerBookingReceipt,
  getCustomerBookings,
  getCustomerFavorites,
  getCustomerSavedSearches,
  getNeighborhoodsFromSupabase,
  getPlatformStatsFromSupabase,
  getPropertyReviewsFromSupabase,
  getPublishedPropertyDetailsFromSupabase,
  getUserMessages,
  getUserNotifications,
  isPropertyFavorited,
  markAllNotificationsRead,
  markSingleNotificationRead,
  payCustomerBooking,
  searchPublishedPropertiesFromSupabase,
  sendUserMessage,
  submitCustomerReview,
  toggleCustomerFavorite,
  updateCustomerSavedSearch,
} from './server/services/marketplace.ts';
import {
  cancelOwnerBooking,
  createOwnerProperty,
  createOwnerRoom,
  decideOwnerBooking,
  deleteOwnerProperty,
  deleteOwnerPropertyImage,
  deleteOwnerRoom,
  deleteOwnerRoomImage,
  getOwnerBookingById,
  getOwnerBookings,
  getOwnerConversations,
  getOwnerDashboardData,
  getOwnerProperties,
  getOwnerPropertyById,
  getOwnerPropertyRooms,
  getOwnerThreadMessages,
  markOwnerThreadRead,
  reorderOwnerPropertyImages,
  reorderOwnerRoomImages,
  replyOwnerMessage,
  updateOwnerProperty,
  updateOwnerPropertyImage,
  updateOwnerPropertyListingStatus,
  updateOwnerRoom,
  updateOwnerRoomImage,
  uploadOwnerAvatar,
  uploadOwnerPropertyImage,
  uploadOwnerRoomImage,
} from './server/services/ownerPortal.ts';
import type { CoastalWeather } from './src/types/stayfinder.ts';

const VIZAG_WEATHER_COORDS: Record<string, { lat: number; lng: number }> = {
  Visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  'Beach Road': { lat: 17.7145, lng: 83.3238 },
  Rushikonda: { lat: 17.7824, lng: 83.3852 },
  'MVP Colony': { lat: 17.7418, lng: 83.3346 },
  Madhurawada: { lat: 17.7955, lng: 83.3567 },
  Seethammadhara: { lat: 17.7401, lng: 83.3106 },
  'Dwaraka Nagar': { lat: 17.7289, lng: 83.3065 },
  Akkayyapalem: { lat: 17.7351, lng: 83.2974 },
  Gajuwaka: { lat: 17.6868, lng: 83.2089 },
};

const weatherCache = new Map<string, { data: CoastalWeather; expiresAt: number }>();

function mapWmoWeather(
  code: number,
  windKmh: number,
  isDay: boolean
): { condition: string; coastalNote: string } {
  if (code === 0) {
    return {
      condition: isDay ? 'Sunny Coast' : 'Clear Coastal Night',
      coastalNote: windKmh >= 15 ? 'Fresh Bay of Bengal breeze' : 'Calm sea horizon',
    };
  }
  if (code === 1 || code === 2) {
    return {
      condition: 'Partly Cloudy',
      coastalNote: windKmh >= 15 ? 'Breezy along Beach Road' : 'Mild coastal air',
    };
  }
  if (code === 3) {
    return {
      condition: 'Coastal Overcast',
      coastalNote: 'Soft cloud cover over Bay',
    };
  }
  if (code === 45 || code === 48) {
    return {
      condition: 'Sea Mist & Fog',
      coastalNote: 'Hazy coastal visibility',
    };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      condition: code >= 63 || code >= 81 ? 'Coastal Showers' : 'Light Drizzle',
      coastalNote: 'Wet coastal breeze',
    };
  }
  if (code >= 95) {
    return {
      condition: 'Bay Thunderstorm',
      coastalNote: 'Gusty coastal squalls',
    };
  }
  return {
    condition: 'Coastal Conditions',
    coastalNote: 'Bay of Bengal microclimate',
  };
}

const PORT = Number(process.env.PORT) || 3000;
const LEGACY_COOKIE_NAME = 'stayfinder_session';

export async function createApp(options?: { skipVite?: boolean }): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', 1);

  // Request correlation ID
  app.use((req, res, next) => {
    const reqId = crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
  });

  // Production security headers (compatible with Firebase popup/TOTP auth & Vite/Tailwind)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (isHttps && process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (process.env.NODE_ENV === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.gstatic.com https://www.google.com/recaptcha/",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: blob: https://*.supabase.co https://*.googleusercontent.com https://images.unsplash.com",
          "connect-src 'self' https://*.supabase.co https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.open-meteo.com https://www.google.com/recaptcha/",
          "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
          "frame-ancestors 'self'",
          "form-action 'self'",
          "object-src 'none'",
          "base-uri 'self'",
        ].join('; ')
      );
    }
    next();
  });

  const standardJsonParser = express.json({ limit: '2mb' });
  const uploadJsonParser = express.json({ limit: '15mb' });
  app.use((req, res, next) => {
    if (
      req.method === 'POST' &&
      (req.path.endsWith('/images') || req.path.endsWith('/avatar'))
    ) {
      return uploadJsonParser(req, res, next);
    }
    return standardJsonParser(req, res, next);
  });

  // Strict CORS origin validation + CSRF + JSON Content-Type check on API routes
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;

    if (origin) {
      if (!isTrustedOrigin(origin, expectedHost)) {
        return res.status(403).json(
          formatApiError({
            error: 'Origin is not permitted to access this API.',
            code: 'CORS_FORBIDDEN',
            requestId: req.requestId,
          })
        );
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Idempotency-Key'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasBearer = req.headers.authorization?.startsWith('Bearer ');
      const hasCustomHeader = req.headers['x-requested-with'] === 'StayFinder';
      let sameOrigin = false;
      if (origin && expectedHost) {
        try {
          sameOrigin = new URL(origin).host === expectedHost;
        } catch {
          sameOrigin = false;
        }
      }
      if (!hasBearer && !hasCustomHeader && !sameOrigin) {
        return res.status(403).json(
          formatApiError({
            error: 'Cross-site request blocked.',
            code: 'CSRF_BLOCKED',
            requestId: req.requestId,
          })
        );
      }

      const contentLen = Number(req.headers['content-length'] || 0);
      if (
        ['POST', 'PUT', 'PATCH'].includes(req.method) &&
        contentLen > 0 &&
        !req.is('application/json')
      ) {
        return res.status(415).json(
          formatApiError({
            error: 'Content-Type must be application/json.',
            code: 'UNSUPPORTED_MEDIA_TYPE',
            requestId: req.requestId,
          })
        );
      }
    }
    return next();
  });

  // Production Rate Limiters
  const authRateLimit = createRateLimiter({
    keyPrefix: 'auth-session',
    windowMs: 10 * 60 * 1000,
    maxRequests: 40,
  });
  const bookingRateLimit = createRateLimiter({
    keyPrefix: 'customer-booking',
    windowMs: 5 * 60 * 1000,
    maxRequests: 25,
  });
  const paymentRateLimit = createRateLimiter({
    keyPrefix: 'booking-payment',
    windowMs: 5 * 60 * 1000,
    maxRequests: 20,
  });
  const messageRateLimit = createRateLimiter({
    keyPrefix: 'messaging',
    windowMs: 60 * 1000,
    maxRequests: 30,
  });
  const uploadRateLimit = createRateLimiter({
    keyPrefix: 'media-upload',
    windowMs: 5 * 60 * 1000,
    maxRequests: 40,
  });
  const reviewRateLimit = createRateLimiter({
    keyPrefix: 'review-submit',
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
  });
  const supportRateLimit = createRateLimiter({
    keyPrefix: 'support-ticket',
    windowMs: 15 * 60 * 1000,
    maxRequests: 20,
  });
  const telemetryRateLimit = createRateLimiter({
    keyPrefix: 'telemetry',
    windowMs: 60 * 1000,
    maxRequests: 90,
  });
  const accountDeleteRateLimit = createRateLimiter({
    keyPrefix: 'account-delete',
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
  });
  const discoveryRateLimit = createRateLimiter({
    keyPrefix: 'public-discovery',
    windowMs: 60 * 1000,
    maxRequests: 120,
  });
  const accountUpdateRateLimit = createRateLimiter({
    keyPrefix: 'account-update',
    windowMs: 5 * 60 * 1000,
    maxRequests: 25,
  });
  const adminReadRateLimit = createRateLimiter({
    keyPrefix: 'admin-read',
    windowMs: 60 * 1000,
    maxRequests: 120,
  });

  // --- HEALTH, WEATHER & STATS ---
  app.get('/api/health', async (_req, res) => {
    const dbStatus = await checkDatabaseHealth();
    res.status(dbStatus.connected ? 200 : 503).json({
      ok: dbStatus.connected,
      city: 'Visakhapatnam',
      dbConnected: dbStatus.connected,
      storageConfigured: dbStatus.storageConfigured,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/db', async (_req, res) => {
    const status = await checkDatabaseHealth();
    return res.status(status.connected ? 200 : 503).json({
      ok: status.connected,
      database: status,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/supabase', async (_req, res) => {
    const report = await checkSupabaseConnection();
    return res.status(report.ok ? 200 : 503).json({
      ...report,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/weather', async (req, res) => {
    const rawArea = typeof req.query.area === 'string' ? req.query.area.trim() : 'Visakhapatnam';
    const areaKey = Object.prototype.hasOwnProperty.call(VIZAG_WEATHER_COORDS, rawArea)
      ? rawArea
      : 'Visakhapatnam';
    const forceRefresh = req.query.refresh === '1';

    const cached = weatherCache.get(areaKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return res.json({ weather: cached.data });
    }

    const coords = VIZAG_WEATHER_COORDS[areaKey];
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(coords.lat));
    url.searchParams.set('longitude', String(coords.lng));
    url.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m'
    );
    url.searchParams.set('timezone', 'Asia/Kolkata');

    try {
      const upstream = await fetch(url.toString(), {
        signal: AbortSignal.timeout(6000),
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        throw new Error(`Weather API responded with status ${upstream.status}`);
      }
      const json = (await upstream.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          apparent_temperature?: number;
          is_day?: number;
          weather_code?: number;
          wind_speed_10m?: number;
          time?: string;
        };
      };
      const cur = json.current;
      if (!cur || typeof cur.temperature_2m !== 'number') {
        throw new Error('Malformed Open-Meteo weather response');
      }

      const windKmh = Math.round(cur.wind_speed_10m ?? 0);
      const isDay = cur.is_day !== 0;
      const weatherCode = Number(cur.weather_code ?? 0);
      const mapped = mapWmoWeather(weatherCode, windKmh, isDay);

      const weather: CoastalWeather = {
        area: areaKey,
        city: 'Visakhapatnam',
        temperatureC: Math.round(cur.temperature_2m),
        feelsLikeC: Math.round(cur.apparent_temperature ?? cur.temperature_2m),
        humidity: Math.round(cur.relative_humidity_2m ?? 0),
        windKmh,
        weatherCode,
        condition: mapped.condition,
        coastalNote: mapped.coastalNote,
        isDay,
        observedAt: cur.time || new Date().toISOString(),
        source: 'Open-Meteo',
      };

      weatherCache.set(areaKey, {
        data: weather,
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
      return res.json({ weather });
    } catch (err) {
      if (cached) {
        return res.json({ weather: cached.data });
      }
      console.error('Failed to fetch Visakhapatnam weather:', err);
      return res.status(503).json({ error: 'Unable to fetch live Visakhapatnam weather.' });
    }
  });

  app.get('/api/stats', async (_req, res) => {
    try {
      const payload = await getPlatformStatsFromSupabase();
      return res.json(payload);
    } catch (err) {
      console.error('Supabase /api/stats failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load platform statistics from Supabase.' });
    }
  });

  app.get('/api/categories', async (_req, res) => {
    try {
      const categories = await getCategoriesFromSupabase();
      return res.json({ categories });
    } catch (err) {
      console.error('Supabase /api/categories failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load categories from Supabase.' });
    }
  });

  app.get('/api/neighborhoods', async (_req, res) => {
    try {
      const neighborhoods = await getNeighborhoodsFromSupabase();
      return res.json({ neighborhoods });
    } catch (err) {
      console.error('Supabase /api/neighborhoods failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load neighborhoods from Supabase.' });
    }
  });

  // --- AUTHENTICATION & ROLE VERIFICATION (FIREBASE AUTH + SUPABASE USERS) ---
  app.get('/api/auth/me', async (req, res) => {
    try {
      const result = await authenticateRequest(req);
      if (!result.ok) {
        if (result.code === 'ACCOUNT_SUSPENDED' || result.code === 'ACCOUNT_DELETED') {
          return res.status(result.status).json({ error: result.error, code: result.code });
        }
        return res.json({ user: null });
      }
      return res.json({
        user: toPublicUserProfile(
          result.context.user,
          result.context.authProvider,
          result.context.adminMembership,
          result.context.firebaseClaims
        ),
      });
    } catch (err) {
      console.error('Session lookup failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(500).json({ error: 'Unable to load authenticated session.' });
    }
  });

  const handleFirebaseSession = async (req: express.Request, res: express.Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      idToken?: unknown;
      fullName?: unknown;
      phone?: unknown;
      requestedRole?: unknown;
      acceptedLegalTerms?: unknown;
    };

    const bearerToken = extractBearerToken(req);
    const bodyToken = typeof body.idToken === 'string' ? body.idToken.trim() : null;
    const idToken = bearerToken || bodyToken;

    if (!idToken || idToken.length < 20) {
      return res.status(401).json(
        formatApiError({
          error: 'Valid Firebase ID token is required.',
          code: 'TOKEN_REQUIRED',
          requestId: req.requestId,
        })
      );
    }

    const requestedRole =
      typeof body.requestedRole === 'string' ? body.requestedRole.trim().toLowerCase() : undefined;
    if (requestedRole === 'admin') {
      return res.status(403).json(
        formatApiError({
          error: 'Administrator role cannot be assigned through registration or sign-in requests.',
          code: 'ADMIN_SELF_ASSIGN_FORBIDDEN',
          requestId: req.requestId,
        })
      );
    }
    if (
      requestedRole !== undefined &&
      requestedRole !== 'customer' &&
      requestedRole !== 'owner'
    ) {
      return res.status(400).json(
        formatApiError({
          error: 'Requested account role must be customer or owner.',
          code: 'INVALID_ROLE',
          requestId: req.requestId,
        })
      );
    }

    if (typeof body.phone === 'string' && body.phone.trim()) {
      const phoneErr = validateOptionalPhone(body.phone);
      if (phoneErr) {
        return res.status(400).json(
          formatApiError({
            error: phoneErr,
            code: 'INVALID_PHONE',
            requestId: req.requestId,
            fieldErrors: { phone: phoneErr },
          })
        );
      }
    }

    try {
      const decoded = await verifyFirebaseIdToken(idToken);
      const authProvider = inferAuthProvider(decoded);
      if (authProvider === 'google' && !decoded.email_verified) {
        return res.status(401).json(
          formatApiError({
            error: 'Verified Google email address is required.',
            code: 'EMAIL_VERIFICATION_REQUIRED',
            requestId: req.requestId,
          })
        );
      }

      const syncedRow = await syncFirebaseUserInSupabase({
        decoded,
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        requestedRole,
        acceptedLegalTerms: body.acceptedLegalTerms === true,
        clientIp: extractClientIp(req),
      });

      if (syncedRow.account_status === 'suspended') {
        return res.status(403).json(
          formatApiError({
            error: 'Your account has been suspended. Please contact StayFinder support.',
            code: 'ACCOUNT_SUSPENDED',
            requestId: req.requestId,
          })
        );
      }
      if (syncedRow.account_status === 'deleted') {
        return res.status(403).json(
          formatApiError({
            error: 'This account is no longer active.',
            code: 'ACCOUNT_DELETED',
            requestId: req.requestId,
          })
        );
      }

      await maybeAutoBootstrapInitialAdmin({
        userId: syncedRow.id,
        email: syncedRow.email,
        emailVerified: syncedRow.email_verified || Boolean(decoded.email_verified),
        ipAddress: extractClientIp(req),
      }).catch(() => false);

      const adminMembership = await getAdminMembershipByUserId(syncedRow.id);

      return res.json({
        user: toPublicUserProfile(syncedRow, authProvider, adminMembership, decoded),
      });
    } catch (err) {
      if (err instanceof AuthSyncError) {
        return res
          .status(err.status)
          .json(formatApiError({ error: err.message, code: err.code, requestId: req.requestId }));
      }
      void captureServerError({
        requestId: req.requestId,
        route: req.path,
        method: req.method,
        statusCode: 401,
        code: 'INVALID_TOKEN',
        message: err instanceof Error ? err.message : 'Firebase token verification failed',
      });
      return res.status(401).json(
        formatApiError({
          error: 'Invalid or expired Firebase authentication token. Please sign in again.',
          code: 'INVALID_TOKEN',
          requestId: req.requestId,
        })
      );
    }
  };

  app.post('/api/auth/session', authRateLimit, handleFirebaseSession);
  app.post('/api/auth/google', authRateLimit, handleFirebaseSession);

  app.post('/api/auth/login', (_req, res) => {
    return res.status(410).json({
      error:
        'Legacy local password login is retired. Sign in using Firebase Authentication and /api/auth/session.',
      code: 'LEGACY_AUTH_DISABLED',
    });
  });

  app.post('/api/auth/register', (_req, res) => {
    return res.status(410).json({
      error:
        'Legacy local registration is retired. Register using Firebase Authentication and /api/auth/session.',
      code: 'LEGACY_AUTH_DISABLED',
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie(LEGACY_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
    res.json({ ok: true, requestId: req.requestId });
  });

  app.patch('/api/account', requireAuth, accountUpdateRateLimit, async (req, res) => {
    try {
      const body = (req.body || {}) as { name?: unknown; phone?: unknown; avatarUrl?: unknown };
      const current = req.authUser!;
      const nextName =
        typeof body.name === 'string' && body.name.trim() ? body.name.trim() : current.full_name;
      const nextPhone = typeof body.phone === 'string' ? body.phone.trim() : current.phone || '';
      const nameErr = validateFullName(nextName);
      const phoneErr = validateOptionalPhone(nextPhone);
      if (nameErr || phoneErr) {
        return res.status(400).json(
          formatApiError({
            error: nameErr || phoneErr || 'Invalid profile fields.',
            code: 'VALIDATION_ERROR',
            requestId: req.requestId,
            fieldErrors: {
              ...(nameErr ? { name: nameErr } : {}),
              ...(phoneErr ? { phone: phoneErr } : {}),
            },
          })
        );
      }

      const hasAvatar = Object.prototype.hasOwnProperty.call(body, 'avatarUrl');
      const nextAvatar = hasAvatar
        ? typeof body.avatarUrl === 'string'
          ? body.avatarUrl
          : null
        : undefined;
      const updated = await updateUserProfileInSupabase(
        current.id,
        nextName,
        nextPhone,
        nextAvatar
      );
      return res.json({
        user: toPublicUserProfile(updated, req.authProvider, req.adminMembership, req.firebaseClaims),
      });
    } catch (err) {
      if (err instanceof AuthSyncError) {
        return res
          .status(err.status)
          .json(formatApiError({ error: err.message, code: err.code, requestId: req.requestId }));
      }
      void captureServerError({
        requestId: req.requestId,
        route: req.path,
        method: req.method,
        statusCode: 500,
        code: 'ACCOUNT_UPDATE_FAILED',
        message: err instanceof Error ? err.message : 'UNKNOWN',
        userId: req.authUser?.id,
      });
      return res.status(500).json(
        formatApiError({
          error: 'Unable to update account profile.',
          code: 'ACCOUNT_UPDATE_FAILED',
          requestId: req.requestId,
        })
      );
    }
  });

  app.post('/api/account/onboarding-complete', requireAuth, async (req, res) => {
    try {
      const onboardingCompletedAt = await markUserOnboardingCompleted(req.authUser!.id);
      void recordAnalyticsEvent({
        eventName: 'onboarding_completed',
        userId: req.authUser!.id,
        userRole: req.authUser!.role,
      });
      return res.json({ ok: true, onboardingCompletedAt });
    } catch (err) {
      void captureServerError({
        requestId: req.requestId,
        route: req.path,
        method: req.method,
        statusCode: 500,
        code: 'ONBOARDING_UPDATE_FAILED',
        message: err instanceof Error ? err.message : 'UNKNOWN',
        userId: req.authUser?.id,
      });
      return res.status(500).json(
        formatApiError({
          error: 'Unable to save onboarding progress.',
          code: 'ONBOARDING_UPDATE_FAILED',
          requestId: req.requestId,
        })
      );
    }
  });

  app.post(
    '/api/account/delete',
    requireAuth,
    accountDeleteRateLimit,
    async (req, res) => {
      try {
        const { confirmPhrase } = (req.body || {}) as { confirmPhrase?: unknown };
        const result = await deleteUserAccountAndData({
          userId: req.authUser!.id,
          firebaseUid: req.authUser!.firebase_uid,
          decodedToken: req.firebaseClaims!,
          confirmPhrase,
        });
        const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
        res.clearCookie(LEGACY_COOKIE_NAME, {
          path: '/',
          sameSite: isHttps ? 'none' : 'lax',
          secure: isHttps,
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof AuthSyncError) {
          return res
            .status(err.status)
            .json(formatApiError({ error: err.message, code: err.code, requestId: req.requestId }));
        }
        void captureServerError({
          requestId: req.requestId,
          route: req.path,
          method: req.method,
          statusCode: 500,
          code: 'ACCOUNT_DELETE_FAILED',
          message: err instanceof Error ? err.message : 'UNKNOWN',
          userId: req.authUser?.id,
        });
        return res.status(500).json(
          formatApiError({
            error: 'Unable to delete account at this time.',
            code: 'ACCOUNT_DELETE_FAILED',
            requestId: req.requestId,
          })
        );
      }
    }
  );

  // Privacy-safe analytics & client error monitoring endpoints
  app.post('/api/analytics/events', telemetryRateLimit, async (req, res) => {
    try {
      const authRes = await authenticateRequest(req).catch(() => null);
      const user = authRes && authRes.ok ? authRes.context.user : null;
      const body = (req.body || {}) as {
        eventName?: unknown;
        sessionKey?: unknown;
        area?: unknown;
        category?: unknown;
        propertyId?: unknown;
        metadata?: unknown;
      };
      const out = await recordAnalyticsEvent({
        eventName: typeof body.eventName === 'string' ? body.eventName : '',
        userId: user?.id || null,
        userRole: user?.role || 'guest',
        sessionKey: typeof body.sessionKey === 'string' ? body.sessionKey : null,
        area: typeof body.area === 'string' ? body.area : null,
        category: typeof body.category === 'string' ? body.category : null,
        propertyId: typeof body.propertyId === 'string' ? body.propertyId : null,
        metadata:
          body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : {},
      });
      return res.status(out.recorded ? 202 : 200).json({ ok: true, recorded: out.recorded });
    } catch {
      return res.status(200).json({ ok: true, recorded: false });
    }
  });

  app.post('/api/errors/client', telemetryRateLimit, async (req, res) => {
    try {
      const authRes = await authenticateRequest(req).catch(() => null);
      const user = authRes && authRes.ok ? authRes.context.user : null;
      const body = (req.body || {}) as {
        route?: unknown;
        errorType?: unknown;
        message?: unknown;
        metadata?: unknown;
      };
      await captureClientError({
        requestId: req.requestId,
        route: typeof body.route === 'string' ? body.route : '/',
        errorType: typeof body.errorType === 'string' ? body.errorType : 'CLIENT_ERROR',
        message: typeof body.message === 'string' ? body.message : 'Client error',
        userId: user?.id || null,
        metadata:
          body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : {},
      });
      return res.status(202).json({ ok: true, requestId: req.requestId });
    } catch {
      return res.status(202).json({ ok: true });
    }
  });

  // Explicit Role-Gated Endpoints (Phase 2B & Phase 5 RBAC verification)
  app.get('/api/customer/me', requireAuth, (req, res) => {
    return res.json({
      user: toPublicUserProfile(req.authUser!, req.authProvider, req.adminMembership, req.firebaseClaims),
    });
  });

  app.get('/api/owner/me', requireOwner, (req, res) => {
    return res.json({
      user: toPublicUserProfile(req.authUser!, req.authProvider, req.adminMembership, req.firebaseClaims),
    });
  });

  app.get('/api/admin/me', requireAdmin, (req, res) => {
    return res.json({
      user: toPublicUserProfile(req.authUser!, req.authProvider, req.adminMembership, req.firebaseClaims),
    });
  });

  app.get('/api/platform/public-config', async (_req, res) => {
    try {
      const settings = await getPlatformSettings();
      return res.json({
        serviceFeePercent: settings.service_fee_percent,
        gstPercent: settings.gst_percent,
        holdMinutes: settings.hold_minutes,
        minNights: settings.min_nights,
        maxNights: settings.max_nights,
        maintenanceMode: settings.maintenance_mode,
        supportContact: settings.support_contact,
        bookingPolicies: settings.booking_policies,
      });
    } catch {
      return res.json({
        serviceFeePercent: 3,
        gstPercent: 18,
        holdMinutes: 15,
        minNights: 1,
        maxNights: 365,
        maintenanceMode: { enabled: false, message: '' },
        supportContact: {
          email: 'support@stayfinder.in',
          phone: '+91 891 270 4400',
          office: 'Sector 4, MVP Colony, Visakhapatnam 530017',
        },
        bookingPolicies: {
          instantHoldMinutes: 15,
          ownerApprovalWindowHours: 24,
          cancellationPolicy:
            'Pending holds can be cancelled free of charge. Confirmed bookings follow host cancellation and deposit terms.',
        },
      });
    }
  });

  // --- PROPERTIES DISCOVERY (SUPABASE POSTGRESQL: PUBLISHED & VERIFIED ONLY) ---
  app.get('/api/properties', discoveryRateLimit, async (req, res) => {
    try {
      const {
        city,
        area,
        neighborhood,
        category,
        propertyType,
        q,
        checkIn,
        checkOut,
        guests,
        quantity,
        minPrice,
        maxPrice,
        maxBudget,
        minRating,
        amenities,
        bookingMode,
        sort,
        page,
        limit,
      } = req.query;

      const parsedAmenities =
        typeof amenities === 'string'
          ? amenities.split(',').map((s) => s.trim()).filter(Boolean)
          : Array.isArray(amenities)
            ? amenities.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean)
            : undefined;

      const maxBudgetVal = Number(maxPrice ?? maxBudget);
      const minPriceVal = Number(minPrice);
      const minRatingVal = Number(minRating);

      const result = await searchPublishedPropertiesFromSupabase({
        city: typeof city === 'string' ? city : undefined,
        neighborhood:
          typeof (neighborhood ?? area) === 'string'
            ? String(neighborhood ?? area)
            : undefined,
        category: typeof category === 'string' ? category : undefined,
        propertyType: typeof propertyType === 'string' ? propertyType : undefined,
        q: typeof q === 'string' ? q : undefined,
        checkIn: typeof checkIn === 'string' ? checkIn : undefined,
        checkOut: typeof checkOut === 'string' ? checkOut : undefined,
        guests: Number(guests) > 0 ? Number(guests) : undefined,
        quantity: Number(quantity) > 0 ? Number(quantity) : undefined,
        minPrice: Number.isFinite(minPriceVal) && minPriceVal > 0 ? minPriceVal : undefined,
        maxPrice:
          Number.isFinite(maxBudgetVal) && maxBudgetVal > 0 && maxBudgetVal < 40000
            ? maxBudgetVal
            : typeof maxPrice === 'string' && Number.isFinite(Number(maxPrice)) && Number(maxPrice) > 0
              ? Number(maxPrice)
              : undefined,
        minRating: Number.isFinite(minRatingVal) && minRatingVal > 0 ? minRatingVal : undefined,
        amenities: parsedAmenities,
        bookingMode: typeof bookingMode === 'string' ? bookingMode : undefined,
        sort: typeof sort === 'string' ? sort : undefined,
        page: Number(page) > 0 ? Number(page) : 1,
        limit: Number(limit) > 0 ? Number(limit) : 24,
      });

      return res.json(result);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase /api/properties failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to fetch properties from Supabase.' });
    }
  });

  app.get('/api/properties/:id', discoveryRateLimit, async (req, res) => {
    try {
      const checkIn = typeof req.query.checkIn === 'string' ? req.query.checkIn : undefined;
      const checkOut = typeof req.query.checkOut === 'string' ? req.query.checkOut : undefined;
      const details = await getPublishedPropertyDetailsFromSupabase(req.params.id, {
        checkIn,
        checkOut,
      });
      if (!details) {
        return res.status(404).json({ error: 'Property not found or unavailable.' });
      }
      return res.json(details);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase /api/properties/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to fetch property details from Supabase.' });
    }
  });

  app.get('/api/properties/:id/availability', discoveryRateLimit, async (req, res) => {
    try {
      const { roomId, checkIn, checkOut, guests, quantity } = req.query;
      const quote = await checkAvailabilityAndQuote({
        propertyId: req.params.id,
        roomId: typeof roomId === 'string' ? roomId : '',
        checkIn: typeof checkIn === 'string' ? checkIn : '',
        checkOut: typeof checkOut === 'string' ? checkOut : '',
        guests: Number(guests) || 1,
        quantity: Number(quantity) || 1,
      });
      return res.json({ availability: quote });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase availability check failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to verify availability.' });
    }
  });

  app.post('/api/bookings/quote', discoveryRateLimit, async (req, res) => {
    try {
      const { propertyId, roomId, checkIn, checkOut, guests, quantity } = (req.body || {}) as {
        propertyId?: unknown;
        roomId?: unknown;
        checkIn?: unknown;
        checkOut?: unknown;
        guests?: unknown;
        quantity?: unknown;
      };
      const quote = await checkAvailabilityAndQuote({
        propertyId: typeof propertyId === 'string' ? propertyId : '',
        roomId: typeof roomId === 'string' ? roomId : '',
        checkIn: typeof checkIn === 'string' ? checkIn : '',
        checkOut: typeof checkOut === 'string' ? checkOut : '',
        guests: Number(guests) || 1,
        quantity: Number(quantity) || 1,
      });
      return res.json({ quote });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase /api/bookings/quote failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to calculate booking quote.' });
    }
  });

  app.get('/api/properties/:id/reviews', async (req, res) => {
    try {
      const reviews = await getPropertyReviewsFromSupabase(req.params.id);
      return res.json({ reviews });
    } catch (err) {
      console.error('Supabase /api/properties/:id/reviews failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load property reviews.' });
    }
  });

  app.post(
    '/api/properties/:id/reviews',
    requireAuth,
    requireVerifiedEmail,
    reviewRateLimit,
    async (req, res) => {
    try {
      const user = req.authUser!;
      const { rating, comment, reviewText, bookingId } = (req.body || {}) as {
        rating?: unknown;
        comment?: unknown;
        reviewText?: unknown;
        bookingId?: unknown;
      };
      const result = await submitCustomerReview({
        customerId: user.id,
        propertyId: req.params.id,
        rating,
        comment: comment ?? reviewText,
        bookingId,
      });
      return res.status(201).json(result);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase review submission failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to submit review.' });
    }
  });

  // --- FAVORITES & SAVED SEARCHES (SUPABASE POSTGRESQL, AUTH-SCOPED) ---
  app.get('/api/favorites', requireAuth, async (req, res) => {
    try {
      const payload = await getCustomerFavorites(req.authUser!.id);
      return res.json(payload);
    } catch (err) {
      console.error('Supabase /api/favorites failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load saved stays.' });
    }
  });

  app.get('/api/favorites/:propertyId', requireAuth, async (req, res) => {
    try {
      const isFavorite = await isPropertyFavorited(req.authUser!.id, req.params.propertyId);
      return res.json({ isFavorite });
    } catch (err) {
      console.error('Supabase /api/favorites/:propertyId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to check favorite status.' });
    }
  });

  app.post('/api/favorites/toggle', requireAuth, async (req, res) => {
    try {
      const { propertyId } = (req.body || {}) as { propertyId?: unknown };
      if (typeof propertyId !== 'string') {
        return res.status(400).json({ error: 'propertyId required.' });
      }
      const result = await toggleCustomerFavorite(req.authUser!.id, propertyId);
      return res.json(result);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase /api/favorites/toggle failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update saved stays.' });
    }
  });

  app.get('/api/saved-searches', requireAuth, async (req, res) => {
    try {
      const savedSearches = await getCustomerSavedSearches(req.authUser!.id);
      return res.json({ savedSearches });
    } catch (err) {
      console.error('Supabase /api/saved-searches failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load saved searches.' });
    }
  });

  app.post('/api/saved-searches', requireAuth, async (req, res) => {
    try {
      const savedSearch = await createCustomerSavedSearch(req.authUser!.id, req.body || {});
      return res.status(201).json({ savedSearch });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/saved-searches failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to save search alert.' });
    }
  });

  app.patch('/api/saved-searches/:id', requireAuth, async (req, res) => {
    try {
      const updated = await updateCustomerSavedSearch(
        req.authUser!.id,
        req.params.id,
        req.body || {}
      );
      if (!updated) {
        return res.status(404).json({ error: 'Saved search not found.' });
      }
      return res.json({ savedSearch: updated });
    } catch (err) {
      console.error('Supabase PATCH /api/saved-searches/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update saved search.' });
    }
  });

  app.delete('/api/saved-searches/:id', requireAuth, async (req, res) => {
    try {
      const deleted = await deleteCustomerSavedSearch(req.authUser!.id, req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Saved search not found.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('Supabase DELETE /api/saved-searches/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete saved search.' });
    }
  });

  // --- CUSTOMER BOOKINGS, RECEIPTS & CONCURRENCY-SAFE INVENTORY HOLDS ---
  app.get('/api/bookings', requireAuth, async (req, res) => {
    try {
      const bookings = await getCustomerBookings(req.authUser!.id);
      return res.json({ bookings });
    } catch (err) {
      console.error('Supabase GET /api/bookings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load bookings.' });
    }
  });

  app.get('/api/bookings/:id', requireAuth, async (req, res) => {
    try {
      const booking = await getCustomerBookingById(req.authUser!.id, req.params.id);
      if (!booking) {
        return res.status(404).json({ error: 'Booking not found.' });
      }
      return res.json({ booking });
    } catch (err) {
      console.error('Supabase GET /api/bookings/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load booking details.' });
    }
  });

  app.get('/api/bookings/:id/receipt', requireAuth, async (req, res) => {
    try {
      const payload = await getCustomerBookingReceipt(req.authUser!.id, req.params.id);
      return res.json(payload);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/bookings/:id/receipt failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load booking receipt.' });
    }
  });

  app.post('/api/bookings', requireAuth, bookingRateLimit, async (req, res) => {
    try {
      const { propertyId, roomId, checkIn, checkOut, guests, quantity, stayUnits, notes } =
        (req.body || {}) as {
          propertyId?: unknown;
          roomId?: unknown;
          checkIn?: unknown;
          checkOut?: unknown;
          guests?: unknown;
          quantity?: unknown;
          stayUnits?: unknown;
          notes?: unknown;
        };

      // Note: quantity is room/unit count; stayUnits from UI was stay duration when dates were already set.
      const requestedQty = Number(quantity) > 0 ? Number(quantity) : 1;
      const booking = await createCustomerBooking({
        customerId: req.authUser!.id,
        propertyId: typeof propertyId === 'string' ? propertyId : '',
        roomId: typeof roomId === 'string' ? roomId : '',
        checkIn: typeof checkIn === 'string' ? checkIn : '',
        checkOut: typeof checkOut === 'string' ? checkOut : '',
        guests: Number(guests) || 1,
        quantity: requestedQty,
        notes: typeof notes === 'string' ? notes : typeof stayUnits === 'string' ? '' : '',
      });
      return res.status(201).json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/bookings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to create booking.' });
    }
  });

  app.post('/api/bookings/:id/pay', requireAuth, paymentRateLimit, async (req, res) => {
    try {
      const { paymentMethod, idempotencyKey } = (req.body || {}) as {
        paymentMethod?: unknown;
        idempotencyKey?: unknown;
      };
      const headerIdem =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;
      const booking = await payCustomerBooking({
        customerId: req.authUser!.id,
        bookingId: req.params.id,
        paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : undefined,
        idempotencyKey:
          headerIdem || (typeof idempotencyKey === 'string' ? idempotencyKey : undefined),
        ipAddress: extractClientIp(req),
      });
      return res.json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/bookings/:id/pay failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to verify booking payment.' });
    }
  });

  app.post('/api/bookings/:id/cancel', requireAuth, bookingRateLimit, async (req, res) => {
    try {
      const { reason } = (req.body || {}) as { reason?: unknown };
      const booking = await cancelCustomerBooking({
        customerId: req.authUser!.id,
        bookingId: req.params.id,
        reason: typeof reason === 'string' ? reason : undefined,
      });
      return res.json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/bookings/:id/cancel failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to cancel booking.' });
    }
  });

  // --- NOTIFICATIONS & CUSTOMER-OWNER MESSAGING (SUPABASE POSTGRESQL) ---
  app.get('/api/notifications', requireAuth, async (req, res) => {
    try {
      const payload = await getUserNotifications(req.authUser!.id);
      return res.json(payload);
    } catch (err) {
      console.error('Supabase GET /api/notifications failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load notifications.' });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
    try {
      const updated = await markSingleNotificationRead(req.authUser!.id, req.params.id);
      if (!updated) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('Supabase POST /api/notifications/:id/read failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update notification.' });
    }
  });

  app.post('/api/notifications/read', requireAuth, async (req, res) => {
    try {
      await markAllNotificationsRead(req.authUser!.id);
      return res.json({ ok: true });
    } catch (err) {
      console.error('Supabase POST /api/notifications/read failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to mark notifications read.' });
    }
  });

  app.get('/api/messages', requireAuth, async (req, res) => {
    try {
      const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;
      const messages = await getUserMessages(req.authUser!.id, threadId);
      return res.json({ messages });
    } catch (err) {
      console.error('Supabase GET /api/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load messages.' });
    }
  });

  app.post('/api/messages', requireAuth, messageRateLimit, async (req, res) => {
    try {
      const user = req.authUser!;
      const { propertyId, bookingId, text } = (req.body || {}) as {
        propertyId?: unknown;
        bookingId?: unknown;
        text?: unknown;
      };
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }
      const message = await sendUserMessage({
        senderId: user.id,
        senderName: user.full_name,
        senderRole: user.role === 'owner' ? 'owner' : 'customer',
        propertyId: typeof propertyId === 'string' ? propertyId : '',
        bookingId: typeof bookingId === 'string' ? bookingId : undefined,
        text,
      });
      return res.status(201).json({ message });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to send message.' });
    }
  });

  // --- OWNER PORTAL (PHASE 4: SUPABASE POSTGRESQL + STORAGE, STRICT ROLE === 'owner') ---
  app.get('/api/owner/dashboard', requireOwner, async (req, res) => {
    try {
      const dashboard = await getOwnerDashboardData(req.authUser!.id);
      return res.json({ dashboard });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/dashboard failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load owner dashboard.' });
    }
  });

  app.get('/api/owner/properties', requireOwner, async (req, res) => {
    try {
      const properties = await getOwnerProperties(req.authUser!.id);
      return res.json({ properties });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/properties failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load owner properties.' });
    }
  });

  app.post('/api/owner/properties', requireOwner, async (req, res) => {
    try {
      const property = await createOwnerProperty(req.authUser!.id, req.body || {});
      return res.status(201).json({ property });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/properties failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to create property.' });
    }
  });

  app.get('/api/owner/properties/:id', requireOwner, async (req, res) => {
    try {
      const property = await getOwnerPropertyById(req.authUser!.id, req.params.id);
      if (!property) {
        return res.status(404).json({ error: 'Property not found or access denied.' });
      }
      return res.json({ property });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/properties/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load property details.' });
    }
  });

  app.patch('/api/owner/properties/:id', requireOwner, async (req, res) => {
    try {
      const property = await updateOwnerProperty(req.authUser!.id, req.params.id, req.body || {});
      return res.json({ property });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/properties/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update property.' });
    }
  });

  app.post('/api/owner/properties/:id/status', requireOwner, async (req, res) => {
    try {
      const { action } = (req.body || {}) as { action?: unknown };
      if (
        action !== 'save_draft' &&
        action !== 'submit' &&
        action !== 'pause' &&
        action !== 'resume'
      ) {
        return res.status(400).json({
          error: 'Status action must be save_draft, submit, pause, or resume.',
          code: 'INVALID_ACTION',
        });
      }
      if (
        (action === 'submit' || action === 'resume') &&
        !Boolean(req.authUser?.email_verified || req.firebaseClaims?.email_verified)
      ) {
        return res.status(403).json(
          formatApiError({
            error:
              'Verify your email address before submitting or publishing a property listing.',
            code: 'EMAIL_VERIFICATION_REQUIRED',
            requestId: req.requestId,
          })
        );
      }
      const property = await updateOwnerPropertyListingStatus(
        req.authUser!.id,
        req.params.id,
        action
      );
      return res.json({ property });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/properties/:id/status failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update property status.' });
    }
  });

  app.delete('/api/owner/properties/:id', requireOwner, async (req, res) => {
    try {
      await deleteOwnerProperty(req.authUser!.id, req.params.id);
      return res.json({ ok: true });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase DELETE /api/owner/properties/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete property.' });
    }
  });

  // Owner Rooms
  app.get('/api/owner/properties/:id/rooms', requireOwner, async (req, res) => {
    try {
      const rooms = await getOwnerPropertyRooms(req.authUser!.id, req.params.id);
      return res.json({ rooms });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/properties/:id/rooms failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load property rooms.' });
    }
  });

  app.post('/api/owner/properties/:id/rooms', requireOwner, async (req, res) => {
    try {
      const room = await createOwnerRoom(req.authUser!.id, req.params.id, req.body || {});
      return res.status(201).json({ room });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/properties/:id/rooms failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to create room.' });
    }
  });

  app.patch('/api/owner/rooms/:roomId', requireOwner, async (req, res) => {
    try {
      const room = await updateOwnerRoom(req.authUser!.id, req.params.roomId, req.body || {});
      return res.json({ room });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/rooms/:roomId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update room.' });
    }
  });

  app.delete('/api/owner/rooms/:roomId', requireOwner, async (req, res) => {
    try {
      await deleteOwnerRoom(req.authUser!.id, req.params.roomId);
      return res.json({ ok: true });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase DELETE /api/owner/rooms/:roomId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete room.' });
    }
  });

  // Owner Property & Room Photo Galleries (Supabase Storage stayfinder-images)
  app.post('/api/owner/properties/:id/images', requireOwner, uploadRateLimit, async (req, res) => {
    try {
      const image = await uploadOwnerPropertyImage(req.authUser!.id, req.params.id, req.body || {});
      return res.status(201).json({ image });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/properties/:id/images failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to upload property image.' });
    }
  });

  app.patch('/api/owner/properties/:id/images/reorder', requireOwner, async (req, res) => {
    try {
      const { imageIds } = (req.body || {}) as { imageIds?: unknown };
      const images = await reorderOwnerPropertyImages(req.authUser!.id, req.params.id, imageIds);
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/properties/:id/images/reorder failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to reorder property images.' });
    }
  });

  app.patch('/api/owner/properties/:id/images/:imageId', requireOwner, async (req, res) => {
    try {
      const images = await updateOwnerPropertyImage(
        req.authUser!.id,
        req.params.id,
        req.params.imageId,
        req.body || {}
      );
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/properties/:id/images/:imageId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update property image.' });
    }
  });

  app.delete('/api/owner/properties/:id/images/:imageId', requireOwner, async (req, res) => {
    try {
      const images = await deleteOwnerPropertyImage(
        req.authUser!.id,
        req.params.id,
        req.params.imageId
      );
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase DELETE /api/owner/properties/:id/images/:imageId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete property image.' });
    }
  });

  app.post('/api/owner/rooms/:roomId/images', requireOwner, uploadRateLimit, async (req, res) => {
    try {
      const image = await uploadOwnerRoomImage(req.authUser!.id, req.params.roomId, req.body || {});
      return res.status(201).json({ image });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/rooms/:roomId/images failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to upload room image.' });
    }
  });

  app.patch('/api/owner/rooms/:roomId/images/reorder', requireOwner, async (req, res) => {
    try {
      const { imageIds } = (req.body || {}) as { imageIds?: unknown };
      const images = await reorderOwnerRoomImages(req.authUser!.id, req.params.roomId, imageIds);
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/rooms/:roomId/images/reorder failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to reorder room images.' });
    }
  });

  app.patch('/api/owner/rooms/:roomId/images/:imageId', requireOwner, async (req, res) => {
    try {
      const images = await updateOwnerRoomImage(
        req.authUser!.id,
        req.params.roomId,
        req.params.imageId,
        req.body || {}
      );
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/rooms/:roomId/images/:imageId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update room image.' });
    }
  });

  app.delete('/api/owner/rooms/:roomId/images/:imageId', requireOwner, async (req, res) => {
    try {
      const images = await deleteOwnerRoomImage(
        req.authUser!.id,
        req.params.roomId,
        req.params.imageId
      );
      return res.json({ images });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase DELETE /api/owner/rooms/:roomId/images/:imageId failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete room image.' });
    }
  });

  // Owner Bookings & Decisions
  app.get('/api/owner/bookings', requireOwner, async (req, res) => {
    try {
      const filter = typeof req.query.status === 'string' ? req.query.status : 'all';
      const bookings = await getOwnerBookings(req.authUser!.id, filter);
      return res.json({ bookings });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/bookings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load owner bookings.' });
    }
  });

  app.get('/api/owner/bookings/:id', requireOwner, async (req, res) => {
    try {
      const booking = await getOwnerBookingById(req.authUser!.id, req.params.id);
      if (!booking) {
        return res.status(404).json({ error: 'Booking not found or access denied.' });
      }
      return res.json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase GET /api/owner/bookings/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load booking details.' });
    }
  });

  app.post('/api/owner/bookings/:id/decision', requireOwner, async (req, res) => {
    try {
      const { decision, reason } = (req.body || {}) as { decision?: unknown; reason?: unknown };
      if (decision !== 'accept' && decision !== 'reject') {
        return res.status(400).json({ error: 'Decision must be accept or reject.' });
      }
      const booking = await decideOwnerBooking({
        ownerId: req.authUser!.id,
        bookingId: req.params.id,
        decision,
        reason: typeof reason === 'string' ? reason : undefined,
      });
      return res.json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/bookings/:id/decision failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to process booking decision.' });
    }
  });

  app.post('/api/owner/bookings/:id/cancel', requireOwner, async (req, res) => {
    try {
      const { reason } = (req.body || {}) as { reason?: unknown };
      const booking = await cancelOwnerBooking({
        ownerId: req.authUser!.id,
        bookingId: req.params.id,
        reason: typeof reason === 'string' ? reason : undefined,
      });
      return res.json({ booking });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/bookings/:id/cancel failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to cancel booking.' });
    }
  });

  // Owner Messaging & Notifications
  app.get('/api/owner/messages', requireOwner, async (req, res) => {
    try {
      const ownerId = req.authUser!.id;
      const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;
      const [conversations, messages] = await Promise.all([
        getOwnerConversations(ownerId),
        getOwnerThreadMessages(ownerId, threadId),
      ]);
      return res.json({ conversations, messages });
    } catch (err) {
      console.error('Supabase GET /api/owner/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load owner messages.' });
    }
  });

  app.post('/api/owner/messages', requireOwner, messageRateLimit, async (req, res) => {
    try {
      const owner = req.authUser!;
      const { propertyId, bookingId, threadId, customerId, text } = (req.body || {}) as {
        propertyId?: unknown;
        bookingId?: unknown;
        threadId?: unknown;
        customerId?: unknown;
        text?: unknown;
      };
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }
      const message = await replyOwnerMessage({
        ownerId: owner.id,
        ownerName: owner.full_name,
        propertyId: typeof propertyId === 'string' ? propertyId : '',
        bookingId: typeof bookingId === 'string' ? bookingId : undefined,
        threadId: typeof threadId === 'string' ? threadId : undefined,
        customerId: typeof customerId === 'string' ? customerId : undefined,
        text,
      });
      return res.status(201).json({ message });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to send message.' });
    }
  });

  app.post('/api/owner/messages/read', requireOwner, async (req, res) => {
    try {
      const { threadId } = (req.body || {}) as { threadId?: unknown };
      if (typeof threadId !== 'string' || !threadId.trim()) {
        return res.status(400).json({ error: 'threadId is required.' });
      }
      const updatedCount = await markOwnerThreadRead(req.authUser!.id, threadId);
      return res.json({ ok: true, updatedCount });
    } catch (err) {
      console.error('Supabase POST /api/owner/messages/read failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to mark conversation as read.' });
    }
  });

  app.get('/api/owner/notifications', requireOwner, async (req, res) => {
    try {
      const payload = await getUserNotifications(req.authUser!.id);
      return res.json(payload);
    } catch (err) {
      console.error('Supabase GET /api/owner/notifications failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load owner notifications.' });
    }
  });

  app.post('/api/owner/notifications/:id/read', requireOwner, async (req, res) => {
    try {
      const updated = await markSingleNotificationRead(req.authUser!.id, req.params.id);
      if (!updated) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('Supabase POST /api/owner/notifications/:id/read failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update notification.' });
    }
  });

  app.post('/api/owner/notifications/read', requireOwner, async (req, res) => {
    try {
      await markAllNotificationsRead(req.authUser!.id);
      return res.json({ ok: true });
    } catch (err) {
      console.error('Supabase POST /api/owner/notifications/read failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to mark notifications read.' });
    }
  });

  // Owner Profile & Avatar
  app.patch('/api/owner/profile', requireOwner, async (req, res) => {
    try {
      const body = (req.body || {}) as { name?: unknown; phone?: unknown; avatarUrl?: unknown };
      const current = req.authUser!;
      const nextName =
        typeof body.name === 'string' && body.name.trim() ? body.name.trim() : current.full_name;
      const nextPhone = typeof body.phone === 'string' ? body.phone.trim() : current.phone || '';
      const hasAvatar = Object.prototype.hasOwnProperty.call(body, 'avatarUrl');
      const nextAvatar = hasAvatar
        ? typeof body.avatarUrl === 'string'
          ? body.avatarUrl
          : null
        : undefined;
      const updated = await updateUserProfileInSupabase(
        current.id,
        nextName,
        nextPhone,
        nextAvatar
      );
      return res.json({
        user: toPublicUserProfile(updated, req.authProvider, req.adminMembership),
      });
    } catch (err) {
      if (err instanceof AuthSyncError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase PATCH /api/owner/profile failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(500).json({ error: 'Unable to update owner profile.' });
    }
  });

  app.post('/api/owner/profile/avatar', requireOwner, uploadRateLimit, async (req, res) => {
    try {
      const avatarUrl = await uploadOwnerAvatar(req.authUser!.id, req.body || {});
      return res.status(201).json({ avatarUrl });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('Supabase POST /api/owner/profile/avatar failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to upload owner profile photo.' });
    }
  });

  // --- SUPPORT TICKETS (AUTHENTICATED CUSTOMERS & OWNERS) ---
  app.get('/api/support/tickets', requireAuth, async (req, res) => {
    try {
      const tickets = await listUserSupportTickets(req.authUser!.id);
      return res.json({ tickets });
    } catch (err) {
      console.error('GET /api/support/tickets failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load support tickets.' });
    }
  });

  app.post('/api/support/tickets', requireAuth, supportRateLimit, async (req, res) => {
    try {
      const user = req.authUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const ticket = await createSupportTicket({
        userId: user.id,
        userRole: user.role === 'owner' ? 'owner' : 'customer',
        category: body.category,
        priority: body.priority,
        subject: body.subject,
        description: body.description,
        bookingId: body.bookingId,
        propertyId: body.propertyId,
      });
      return res.status(201).json({ ticket });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/support/tickets failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to submit support ticket.' });
    }
  });

  app.get('/api/support/tickets/:id', requireAuth, async (req, res) => {
    try {
      const detail = await getSupportTicketDetailForUser(req.authUser!.id, req.params.id);
      if (!detail) {
        return res.status(404).json({ error: 'Support ticket not found.' });
      }
      return res.json(detail);
    } catch (err) {
      console.error('GET /api/support/tickets/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load support ticket thread.' });
    }
  });

  app.post('/api/support/tickets/:id/messages', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const { messageText } = (req.body || {}) as { messageText?: unknown };
      const message = await replySupportTicketForUser({
        userId: user.id,
        userRole: user.role === 'owner' ? 'owner' : 'customer',
        ticketId: req.params.id,
        messageText: typeof messageText === 'string' ? messageText : '',
      });
      return res.status(201).json({ message });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/support/tickets/:id/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to reply to support ticket.' });
    }
  });

  // --- ADMIN DASHBOARD, PLATFORM CONTROL & MODERATION (PHASE 5, STRICT admin_users ALLOWLIST) ---
  const bootstrapRateLimit = createRateLimiter({
    keyPrefix: 'admin-bootstrap',
    windowMs: 15 * 60 * 1000,
    maxRequests: 6,
  });
  const adminMutationRateLimit = createRateLimiter({
    keyPrefix: 'admin-mutation',
    windowMs: 60 * 1000,
    maxRequests: 60,
  });
  const adminBroadcastRateLimit = createRateLimiter({
    keyPrefix: 'admin-broadcast',
    windowMs: 10 * 60 * 1000,
    maxRequests: 15,
  });

  app.get('/api/admin/bootstrap/status', requireAuth, async (req, res) => {
    try {
      const status = await getAdminBootstrapStatus(req.authUser!.id);
      return res.json(status);
    } catch (err) {
      console.error('GET /api/admin/bootstrap/status failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to inspect administrator bootstrap state.' });
    }
  });

  app.post('/api/admin/bootstrap', requireAuth, bootstrapRateLimit, async (req, res) => {
    try {
      const { secret } = (req.body || {}) as { secret?: unknown };
      const user = req.authUser!;
      const status = await claimInitialAdminBootstrap({
        userId: user.id,
        userEmail: user.email,
        emailVerified: Boolean(user.email_verified || req.firebaseClaims?.email_verified),
        secret: typeof secret === 'string' ? secret : '',
        ipAddress: extractClientIp(req),
      });
      const membership = await getAdminMembershipByUserId(user.id);
      return res.status(201).json({
        status,
        user: toPublicUserProfile(user, req.authProvider, membership, req.firebaseClaims),
      });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/bootstrap failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to complete administrator bootstrap.' });
    }
  });

  app.get('/api/admin/overview', requireAdmin, async (req, res) => {
    try {
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const overview = await getAdminOverviewData({ dateFrom, dateTo });
      return res.json({ overview });
    } catch (err) {
      console.error('GET /api/admin/overview failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load admin overview analytics.' });
    }
  });

  // Admin Properties & Verification Queue
  app.get('/api/admin/properties', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminProperties({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        verificationStatus:
          typeof req.query.verificationStatus === 'string'
            ? req.query.verificationStatus
            : undefined,
        listingStatus:
          typeof req.query.listingStatus === 'string' ? req.query.listingStatus : undefined,
        neighborhood:
          typeof req.query.neighborhood === 'string' ? req.query.neighborhood : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        bookingMode:
          typeof req.query.bookingMode === 'string' ? req.query.bookingMode : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/properties failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load properties.' });
    }
  });

  app.get('/api/admin/properties/:id', requireAdmin, async (req, res) => {
    try {
      const property = await getAdminPropertyDetail(req.params.id);
      if (!property) {
        return res.status(404).json({ error: 'Property not found.' });
      }
      return res.json({ property });
    } catch (err) {
      console.error('GET /api/admin/properties/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load property detail.' });
    }
  });

  for (const modAction of ['approve', 'reject', 'suspend', 'restore'] as const) {
    app.post(
      `/api/admin/properties/:id/${modAction}`,
      requireAdmin,
      adminMutationRateLimit,
      async (req, res) => {
        try {
          const { reason, notes } = (req.body || {}) as { reason?: unknown; notes?: unknown };
          const property = await moderateAdminProperty({
            adminUserId: req.authUser!.id,
            adminEmail: req.authUser!.email,
            propertyId: req.params.id,
            action: modAction,
            reason: typeof reason === 'string' ? reason : undefined,
            notes: typeof notes === 'string' ? notes : undefined,
            ipAddress: extractClientIp(req),
          });
          return res.json({ property });
        } catch (err) {
          if (err instanceof MarketplaceError) {
            return res.status(err.status).json({ error: err.message, code: err.code });
          }
          console.error(`POST /api/admin/properties/:id/${modAction} failed:`, err instanceof Error ? err.message : 'UNKNOWN');
          return res.status(503).json({ error: 'Unable to process property moderation.' });
        }
      }
    );
  }

  // Admin Users
  app.get('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminUsers({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/users failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load users.' });
    }
  });

  app.get('/api/admin/users/:id', requireAdmin, async (req, res) => {
    try {
      const detail = await getAdminUserDetail(req.params.id);
      if (!detail) {
        return res.status(404).json({ error: 'User not found.' });
      }
      return res.json(detail);
    } catch (err) {
      console.error('GET /api/admin/users/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load user profile details.' });
    }
  });

  app.post(
    '/api/admin/users/:id/suspend',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
    try {
      const { reason } = (req.body || {}) as { reason?: unknown };
      const detail = await updateAdminUserStatus({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        targetUserId: req.params.id,
        action: 'suspend',
        reason: typeof reason === 'string' ? reason : undefined,
        ipAddress: extractClientIp(req),
      });
      return res.json(detail);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/users/:id/suspend failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to suspend user account.' });
    }
  });

  app.post(
    '/api/admin/users/:id/restore',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
    try {
      const { reason } = (req.body || {}) as { reason?: unknown };
      const detail = await updateAdminUserStatus({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        targetUserId: req.params.id,
        action: 'restore',
        reason: typeof reason === 'string' ? reason : undefined,
        ipAddress: extractClientIp(req),
      });
      return res.json(detail);
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/users/:id/restore failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to restore user account.' });
    }
  });

  // Admin Bookings & Safe Interventions
  app.get('/api/admin/bookings', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminBookings({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        bookingStatus:
          typeof req.query.bookingStatus === 'string' ? req.query.bookingStatus : undefined,
        paymentStatus:
          typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/bookings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load bookings.' });
    }
  });

  app.get('/api/admin/bookings/:id', requireAdmin, async (req, res) => {
    try {
      const detail = await getAdminBookingDetail(req.params.id);
      if (!detail) {
        return res.status(404).json({ error: 'Booking not found.' });
      }
      return res.json(detail);
    } catch (err) {
      console.error('GET /api/admin/bookings/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load booking detail.' });
    }
  });

  app.post(
    '/api/admin/bookings/:id/intervene',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { action, reason } = (req.body || {}) as { action?: unknown; reason?: unknown };
        if (action !== 'cancel' && action !== 'expire' && action !== 'complete') {
          return res.status(400).json({ error: 'Intervention action must be cancel, expire, or complete.' });
        }
        const detail = await interveneAdminBooking({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          bookingId: req.params.id,
          action,
          reason: typeof reason === 'string' ? reason : '',
          ipAddress: extractClientIp(req),
        });
        return res.json(detail);
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('POST /api/admin/bookings/:id/intervene failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to perform booking intervention.' });
      }
    }
  );

  // Admin Payments & Refunds
  app.get('/api/admin/payments', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminPayments({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        paymentStatus:
          typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
        refundStatus:
          typeof req.query.refundStatus === 'string' ? req.query.refundStatus : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/payments failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load payments.' });
    }
  });

  app.post(
    '/api/admin/payments/:id/refund',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { refundStatus, refundAmount, notes } = (req.body || {}) as {
          refundStatus?: unknown;
          refundAmount?: unknown;
          notes?: unknown;
        };
        if (
          refundStatus !== 'requested' &&
          refundStatus !== 'approved' &&
          refundStatus !== 'refunded' &&
          refundStatus !== 'partially_refunded' &&
          refundStatus !== 'rejected'
        ) {
          return res.status(400).json({ error: 'Invalid refundStatus value.' });
        }
        const payment = await updateAdminPaymentRefund({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          paymentId: req.params.id,
          refundStatus,
          refundAmount:
            refundAmount !== undefined && refundAmount !== '' ? Number(refundAmount) : undefined,
          notes: typeof notes === 'string' ? notes : '',
          ipAddress: extractClientIp(req),
        });
        return res.json({ payment });
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('POST /api/admin/payments/:id/refund failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to update refund tracking.' });
      }
    }
  );

  // Admin Reviews Moderation
  app.get('/api/admin/reviews', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminReviews({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        visibility: typeof req.query.visibility === 'string' ? req.query.visibility : undefined,
        rating: Number(req.query.rating) || undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/reviews failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load reviews.' });
    }
  });

  app.post(
    '/api/admin/reviews/:id/moderate',
    requireAdmin,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { action, reason } = (req.body || {}) as { action?: unknown; reason?: unknown };
        if (action !== 'hide' && action !== 'restore') {
          return res.status(400).json({ error: 'Action must be hide or restore.' });
        }
        const result = await moderateAdminReview({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          reviewId: req.params.id,
          action,
          reason: typeof reason === 'string' ? reason : undefined,
          ipAddress: extractClientIp(req),
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('POST /api/admin/reviews/:id/moderate failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to moderate review.' });
      }
    }
  );

  // Admin Support Tickets
  app.get('/api/admin/support/tickets', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminSupportTickets({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 20,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/support/tickets failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load support tickets.' });
    }
  });

  app.get('/api/admin/support/tickets/:id', requireAdmin, async (req, res) => {
    try {
      const detail = await getAdminSupportTicketDetail(req.params.id);
      if (!detail) {
        return res.status(404).json({ error: 'Support ticket not found.' });
      }
      return res.json(detail);
    } catch (err) {
      console.error('GET /api/admin/support/tickets/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load support ticket detail.' });
    }
  });

  app.patch('/api/admin/support/tickets/:id', requireAdmin, async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const ticket = await updateAdminSupportTicket({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        ticketId: req.params.id,
        status: body.status,
        priority: body.priority,
        assignedToSelf: body.assignedToSelf === true,
        resolutionNotes: body.resolutionNotes,
        ipAddress: extractClientIp(req),
      });
      return res.json({ ticket });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('PATCH /api/admin/support/tickets/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update support ticket.' });
    }
  });

  app.post('/api/admin/support/tickets/:id/messages', requireAdmin, async (req, res) => {
    try {
      const { messageText } = (req.body || {}) as { messageText?: unknown };
      const message = await replyAdminSupportTicket({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        ticketId: req.params.id,
        messageText: typeof messageText === 'string' ? messageText : '',
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ message });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/support/tickets/:id/messages failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to reply to support ticket.' });
    }
  });

  // Admin Notifications Broadcast
  app.post(
    '/api/admin/notifications/broadcast',
    requireAdmin,
    adminBroadcastRateLimit,
    async (req, res) => {
      try {
        const body = (req.body || {}) as {
          audience?: unknown;
          targetValue?: unknown;
          type?: unknown;
          title?: unknown;
          message?: unknown;
        };
        const audience =
          body.audience === 'all' ||
          body.audience === 'customers' ||
          body.audience === 'owners' ||
          body.audience === 'neighborhood' ||
          body.audience === 'user'
            ? body.audience
            : 'all';
        const type =
          body.type === 'booking' ||
          body.type === 'owner' ||
          body.type === 'payment' ||
          body.type === 'security' ||
          body.type === 'support'
            ? body.type
            : 'support';

        const result = await sendAdminBroadcastNotification({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          audience,
          targetValue: typeof body.targetValue === 'string' ? body.targetValue : undefined,
          type,
          title: typeof body.title === 'string' ? body.title : '',
          message: typeof body.message === 'string' ? body.message : '',
          ipAddress: extractClientIp(req),
        });
        return res.status(201).json(result);
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('POST /api/admin/notifications/broadcast failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to dispatch platform notification.' });
      }
    }
  );

  // Admin Audit Logs (Read-only & immutable — no update/delete endpoints)
  app.get('/api/admin/audit-logs', requireAdmin, async (req, res) => {
    try {
      const result = await listAdminAuditLogs({
        adminUserId:
          typeof req.query.adminUserId === 'string' ? req.query.adminUserId : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        entityType: typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
        entityId: typeof req.query.entityId === 'string' ? req.query.entityId : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 25,
      });
      return res.json(result);
    } catch (err) {
      console.error('GET /api/admin/audit-logs failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load admin audit logs.' });
    }
  });

  // Admin Platform Settings, Categories, Neighborhoods & Admin Team
  app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
    try {
      const settings = await getPlatformSettings();
      return res.json({ settings });
    } catch (err) {
      console.error('GET /api/admin/settings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load platform settings.' });
    }
  });

  app.patch('/api/admin/settings', requireAdmin, requireStepUpAuth, adminMutationRateLimit, async (req, res) => {
    try {
      const settings = await updatePlatformSettings({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        updates: (req.body || {}) as Record<string, unknown>,
        ipAddress: extractClientIp(req),
      });
      return res.json({ settings });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('PATCH /api/admin/settings failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to update platform settings.' });
    }
  });

  app.post('/api/admin/categories', requireAdmin, adminMutationRateLimit, async (req, res) => {
    try {
      const { name, description, icon } = (req.body || {}) as {
        name?: unknown;
        description?: unknown;
        icon?: unknown;
      };
      const category = await createAdminCategory({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        name: typeof name === 'string' ? name : '',
        description: typeof description === 'string' ? description : undefined,
        icon: typeof icon === 'string' ? icon : undefined,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ category });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/categories failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to create category.' });
    }
  });

  app.delete('/api/admin/categories/:id', requireAdmin, adminMutationRateLimit, async (req, res) => {
    try {
      await deleteAdminCategory({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        categoryId: req.params.id,
        ipAddress: extractClientIp(req),
      });
      return res.json({ ok: true });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('DELETE /api/admin/categories/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to delete category.' });
    }
  });

  app.post('/api/admin/neighborhoods', requireAdmin, adminMutationRateLimit, async (req, res) => {
    try {
      const { name, city, state } = (req.body || {}) as {
        name?: unknown;
        city?: unknown;
        state?: unknown;
      };
      const neighborhood = await createAdminNeighborhood({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        name: typeof name === 'string' ? name : '',
        city: typeof city === 'string' ? city : undefined,
        state: typeof state === 'string' ? state : undefined,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ neighborhood });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/neighborhoods failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to create neighborhood.' });
    }
  });

  app.delete(
    '/api/admin/neighborhoods/:id',
    requireAdmin,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        await deleteAdminNeighborhood({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          neighborhoodId: req.params.id,
          ipAddress: extractClientIp(req),
        });
        return res.json({ ok: true });
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('DELETE /api/admin/neighborhoods/:id failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to delete neighborhood.' });
      }
    }
  );

  app.get('/api/admin/team', requireAdmin, async (_req, res) => {
    try {
      const team = await listAdminTeam();
      return res.json({ team });
    } catch (err) {
      console.error('GET /api/admin/team failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to load admin team.' });
    }
  });

  app.post('/api/admin/team', requireSuperAdmin, requireStepUpAuth, adminMutationRateLimit, async (req, res) => {
    try {
      const { email, isSuperAdmin, notes } = (req.body || {}) as {
        email?: unknown;
        isSuperAdmin?: unknown;
        notes?: unknown;
      };
      const member = await grantAdminAccess({
        actorAdminId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        targetEmail: typeof email === 'string' ? email : '',
        isSuperAdmin: isSuperAdmin === true,
        notes: typeof notes === 'string' ? notes : undefined,
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ member });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('POST /api/admin/team failed:', err instanceof Error ? err.message : 'UNKNOWN');
      return res.status(503).json({ error: 'Unable to add admin team member.' });
    }
  });

  app.patch(
    '/api/admin/team/:userId',
    requireSuperAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { isActive, isSuperAdmin } = (req.body || {}) as {
          isActive?: unknown;
          isSuperAdmin?: unknown;
        };
        const member = await updateAdminMembership({
          actorAdminId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          targetUserId: req.params.userId,
          isActive: typeof isActive === 'boolean' ? isActive : undefined,
          isSuperAdmin: typeof isSuperAdmin === 'boolean' ? isSuperAdmin : undefined,
          ipAddress: extractClientIp(req),
        });
        return res.json({ member });
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('PATCH /api/admin/team/:userId failed:', err instanceof Error ? err.message : 'UNKNOWN');
        return res.status(503).json({ error: 'Unable to update admin team member.' });
      }
    }
  );

  app.get('/api/admin/security-posture', requireAdmin, async (req, res) => {
    try {
      const posture = await auditDatabaseSecurityAndBackupPosture();
      return res.json({ posture });
    } catch (err) {
      void captureServerError({
        requestId: req.requestId,
        route: req.path,
        method: req.method,
        statusCode: 503,
        code: 'SECURITY_POSTURE_FAILED',
        message: err instanceof Error ? err.message : 'UNKNOWN',
        userId: req.authUser?.id,
      });
      return res.status(503).json(
        formatApiError({
          error: 'Unable to inspect database security posture.',
          code: 'SECURITY_POSTURE_FAILED',
          requestId: req.requestId,
        })
      );
    }
  });

  // --- ADMIN MFA, STEP-UP REAUTH, 14-WORKSPACE ANALYTICS, REPORTS, SOC & SYSTEM HEALTH ---
  const parseAnalyticsQuery = (req: express.Request): AnalyticsQueryFilter => ({
    preset: typeof req.query.preset === 'string' ? req.query.preset : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    granularity: typeof req.query.granularity === 'string' ? req.query.granularity : undefined,
    compare: req.query.compare !== 'false',
    neighborhood: typeof req.query.neighborhood === 'string' ? req.query.neighborhood : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    bookingMode: typeof req.query.bookingMode === 'string' ? req.query.bookingMode : undefined,
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
    page: Number(req.query.page) || 1,
    limit: Number(req.query.limit) || 25,
  });

  // MFA Status & Enrollment confirmation (allowed even when Strict MFA is active so admins can enroll)
  app.get('/api/admin/mfa/status', requireAdminAllowMfaSetup, async (req, res) => {
    try {
      const policy = await getAdminSecurityPolicy();
      const claims = req.firebaseClaims!;
      const hasSecondFactor = Boolean(claims.firebase?.sign_in_second_factor);
      const authTime = typeof claims.auth_time === 'number' ? claims.auth_time : 0;
      const stepUpValidSecondsRemaining = authTime
        ? Math.max(0, policy.stepUpWindowMinutes * 60 - (Math.floor(Date.now() / 1000) - authTime))
        : 0;
      return res.json({
        mfaEnrolledInDb: Boolean(req.authUser?.mfa_enrolled_at),
        sessionMfaVerified: hasSecondFactor,
        secondFactorMethod: claims.firebase?.sign_in_second_factor || null,
        strictPolicyEnabled: policy.enforceMfaStrict,
        stepUpWindowMinutes: policy.stepUpWindowMinutes,
        stepUpValidSecondsRemaining,
      });
    } catch (err) {
      return res.status(503).json(
        formatApiError({
          error: 'Unable to check administrator MFA status.',
          code: 'MFA_STATUS_ERROR',
          requestId: req.requestId,
        })
      );
    }
  });

  app.post('/api/admin/mfa/enrolled-confirm', requireAdminAllowMfaSetup, async (req, res) => {
    try {
      await markCurrentUserMfaEnrolled(req.authUser!.id);
      return res.json({
        ok: true,
        sessionMfaVerified: Boolean(req.firebaseClaims?.firebase?.sign_in_second_factor),
      });
    } catch {
      return res.status(503).json(
        formatApiError({
          error: 'Unable to confirm MFA enrollment state.',
          code: 'MFA_CONFIRM_ERROR',
          requestId: req.requestId,
        })
      );
    }
  });

  app.get('/api/admin/analytics/executive', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      const data = await getExecutiveOverviewAnalytics(parseAnalyticsQuery(req));
      return res.json(data);
    } catch (err) {
      return res.status(503).json({ error: 'Unable to load executive analytics.' });
    }
  });

  app.get('/api/admin/analytics/revenue', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getRevenueFinancialAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load revenue analytics.' });
    }
  });

  app.get('/api/admin/analytics/bookings', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getBookingOccupancyAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load booking & occupancy analytics.' });
    }
  });

  app.get('/api/admin/analytics/customers', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getCustomerIntelligenceAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load customer intelligence.' });
    }
  });

  app.get('/api/admin/analytics/owners', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getOwnerIntelligenceAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load owner intelligence.' });
    }
  });

  app.get('/api/admin/analytics/properties', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getPropertyIntelligenceAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load property intelligence.' });
    }
  });

  app.get('/api/admin/analytics/market', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getMarketLocationAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load market intelligence.' });
    }
  });

  app.get('/api/admin/analytics/funnel', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getConversionFunnelAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load conversion funnel analytics.' });
    }
  });

  app.get('/api/admin/analytics/growth', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getGrowthCohortAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load growth & cohort retention analytics.' });
    }
  });

  app.get('/api/admin/analytics/activity', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getLiveActivityFeed(Number(req.query.limit) || 40));
    } catch {
      return res.status(503).json({ error: 'Unable to load live activity stream.' });
    }
  });

  app.get('/api/admin/analytics/fraud', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getFraudRiskAnalytics(parseAnalyticsQuery(req)));
    } catch {
      return res.status(503).json({ error: 'Unable to load fraud & risk signals.' });
    }
  });

  app.get(
    '/api/admin/analytics/export',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const rawDataset = typeof req.query.dataset === 'string' ? req.query.dataset : 'bookings';
        const dataset = (
          ['bookings', 'revenue', 'properties', 'customers', 'security'].includes(rawDataset)
            ? rawDataset
            : 'bookings'
        ) as 'bookings' | 'revenue' | 'properties' | 'customers' | 'security';

        const { filename, csv } = await generateAnalyticsCsvExport({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          dataset,
          filter: parseAnalyticsQuery(req),
          ipAddress: extractClientIp(req),
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csv);
      } catch (err) {
        return res.status(503).json({ error: 'Unable to generate analytics CSV export.' });
      }
    }
  );

  app.get('/api/admin/reports', requireAdmin, adminReadRateLimit, async (_req, res) => {
    try {
      return res.json({ reports: await listSavedReports() });
    } catch {
      return res.status(503).json({ error: 'Unable to load saved reports.' });
    }
  });

  app.post('/api/admin/reports', requireAdmin, adminMutationRateLimit, async (req, res) => {
    try {
      const { name, description, reportType, config } = (req.body || {}) as {
        name?: unknown;
        description?: unknown;
        reportType?: unknown;
        config?: unknown;
      };
      const report = await createSavedReport({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        name: typeof name === 'string' ? name : '',
        description: typeof description === 'string' ? description : undefined,
        reportType: typeof reportType === 'string' ? reportType : 'bookings',
        config:
          config && typeof config === 'object' && !Array.isArray(config)
            ? (config as Record<string, unknown>)
            : {},
        ipAddress: extractClientIp(req),
      });
      return res.status(201).json({ report });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      return res.status(503).json({ error: 'Unable to save custom report.' });
    }
  });

  app.delete('/api/admin/reports/:id', requireAdmin, adminMutationRateLimit, async (req, res) => {
    try {
      await deleteSavedReport({
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        reportId: req.params.id,
        ipAddress: extractClientIp(req),
      });
      return res.json({ ok: true });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      return res.status(503).json({ error: 'Unable to delete saved report.' });
    }
  });

  app.post('/api/admin/reports/run', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      const { dataset, filter } = (req.body || {}) as {
        dataset?: unknown;
        filter?: AnalyticsQueryFilter;
      };
      const ds = (
        typeof dataset === 'string' &&
        ['bookings', 'revenue', 'properties', 'customers', 'security'].includes(dataset)
          ? dataset
          : 'bookings'
      ) as 'bookings' | 'revenue' | 'properties' | 'customers' | 'security';
      return res.json(await runCustomReport({ dataset: ds, filter: filter || {} }));
    } catch {
      return res.status(503).json({ error: 'Unable to execute custom report.' });
    }
  });

  // Security Operations Center (SOC)
  app.get('/api/admin/soc/overview', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(await getSocOverviewData(Number(req.query.days) || 30));
    } catch {
      return res.status(503).json({ error: 'Unable to load Security Operations Center overview.' });
    }
  });

  app.get('/api/admin/soc/events', requireAdmin, adminReadRateLimit, async (req, res) => {
    try {
      return res.json(
        await listSocSecurityEvents({
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
          dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
          page: Number(req.query.page) || 1,
          limit: Number(req.query.limit) || 25,
        })
      );
    } catch {
      return res.status(503).json({ error: 'Unable to load security events.' });
    }
  });

  app.patch(
    '/api/admin/soc/events/:id',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { status, investigationNotes } = (req.body || {}) as {
          status?: unknown;
          investigationNotes?: unknown;
        };
        const event = await updateSocSecurityEventStatus({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          eventId: req.params.id,
          status: (typeof status === 'string' ? status : 'investigating') as
            | 'new'
            | 'investigating'
            | 'resolved'
            | 'dismissed',
          investigationNotes:
            typeof investigationNotes === 'string' ? investigationNotes : undefined,
          ipAddress: extractClientIp(req),
        });
        return res.json({ event });
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        return res.status(503).json({ error: 'Unable to update security incident.' });
      }
    }
  );

  app.post(
    '/api/admin/users/:id/revoke-sessions',
    requireAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const { reason } = (req.body || {}) as { reason?: unknown };
        const result = await revokeUserSessionsByAdmin({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          targetUserId: req.params.id,
          reason: typeof reason === 'string' ? reason : '',
          ipAddress: extractClientIp(req),
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        return res.status(503).json({ error: 'Unable to revoke active user sessions.' });
      }
    }
  );

  app.get('/api/admin/security-settings', requireAdmin, async (_req, res) => {
    try {
      return res.json({ policy: await getAdminSecurityPolicy() });
    } catch {
      return res.status(503).json({ error: 'Unable to load admin security policy.' });
    }
  });

  app.patch(
    '/api/admin/security-settings',
    requireSuperAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const updates = (req.body || {}) as Record<string, unknown>;
        const policy = await updateAdminSecurityPolicy({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          hasSecondFactor: Boolean(req.firebaseClaims?.firebase?.sign_in_second_factor),
          updates,
          ipAddress: extractClientIp(req),
        });
        return res.json({ policy });
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        return res.status(503).json({ error: 'Unable to update admin security policy.' });
      }
    }
  );

  // System Health & Telemetry Retention Pruning
  app.get('/api/admin/system/health', requireAdmin, adminReadRateLimit, async (_req, res) => {
    try {
      return res.json(await getSystemHealthDiagnostics());
    } catch {
      return res.status(503).json({ error: 'Unable to load system health diagnostics.' });
    }
  });

  app.post(
    '/api/admin/system/retention-prune',
    requireSuperAdmin,
    requireStepUpAuth,
    adminMutationRateLimit,
    async (req, res) => {
      try {
        const result = await pruneExpiredTelemetryLogs({
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          ipAddress: extractClientIp(req),
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof MarketplaceError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        return res.status(503).json({ error: 'Unable to prune expired telemetry logs.' });
      }
    }
  );

  // API 404 JSON fallback (must precede SPA catch-all)
  app.all('/api/*', (req, res) => {
    return res.status(404).json(
      formatApiError({
        error: `API endpoint not found: ${req.method} ${req.path}`,
        code: 'API_NOT_FOUND',
        requestId: req.requestId,
      })
    );
  });

  // JSON parse / payload size / unhandled error handler for API routes
  app.use(
    '/api',
    (
      err: { status?: number; type?: string; message?: string; code?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err && (err.type === 'entity.too.large' || err.status === 413)) {
        return res.status(413).json(
          formatApiError({
            error: 'Upload payload exceeds maximum size limit (10 MB image).',
            code: 'PAYLOAD_TOO_LARGE',
            requestId: req.requestId,
          })
        );
      }
      if (err && err instanceof SyntaxError) {
        return res.status(400).json(
          formatApiError({
            error: 'Malformed JSON request payload.',
            code: 'MALFORMED_JSON',
            requestId: req.requestId,
          })
        );
      }
      const status = typeof err?.status === 'number' && err.status >= 400 ? err.status : 500;
      void captureServerError({
        requestId: req.requestId,
        route: req.path,
        method: req.method,
        statusCode: status,
        code: err?.code || 'INTERNAL_ERROR',
        message: err?.message || 'Unexpected API error',
        userId: req.authUser?.id,
      });
      return res.status(status).json(
        formatApiError({
          error: status >= 500 ? 'An unexpected server error occurred. Please try again.' : (err?.message || 'Request failed.'),
          code: err?.code || 'INTERNAL_ERROR',
          requestId: req.requestId,
        })
      );
    }
  );

  // --- VITE / STATIC SERVING ---
  if (!options?.skipVite) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

async function startServer() {
  const app = await createApp();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`StayFinder server listening on http://0.0.0.0:${PORT}`);
    void checkDatabaseHealth().then((status) => {
      console.log(
        `Supabase DB check: configured=${status.configured}, connected=${status.connected} (${status.message})`
      );
    });
    void checkSupabaseConnection().then((sb) => {
      console.log(
        `Supabase client check: urlPresent=${sb.supabaseUrlConfigured}, secretPresent=${sb.serverSecretConfigured}, clientInitialized=${sb.clientInitialized}, usersQuery=${sb.usersQuerySuccessful}, status=${sb.status}`
      );
    });
    void ensurePhase5Schema()
      .then(() => ensureProductionSchema())
      .then(() => ensureSecurityAndAnalyticsSchema())
      .then(() => auditDatabaseSecurityAndBackupPosture())
      .then((posture) => {
        console.log('Phase 5 & production security schema verified.');
        if (posture) {
          console.log(
            `Supabase security/backup posture: dbSize=${posture.databaseSizePretty}, rlsEnabled=${posture.tablesWithRlsEnabled}/${posture.publicTableCount}, policies=${posture.policiesCount}, rlsDisabled=[${posture.tablesWithRlsDisabled.join(',')}], storageBucket=${posture.storageBucket.name}(exists=${posture.storageBucket.exists},public=${posture.storageBucket.isPublic},policies=${posture.storagePoliciesCount})`
          );
        }
      })
      .catch((err) => {
        console.error(
          'Schema/security initialization warning:',
          err instanceof Error ? err.message : 'UNKNOWN'
        );
      });
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing StayFinder server and DB pool...`);
    server.close(() => {
      void closeDatabaseConnections().finally(() => {
        process.exit(0);
      });
    });
    setTimeout(() => {
      void closeDatabaseConnections().finally(() => {
        process.exit(1);
      });
    }, 5000).unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

if (process.env.STAYFINDER_NO_LISTEN !== '1') {
  void startServer();
}
