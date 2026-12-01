import { query, withTransaction } from '../db.ts';
import { MarketplaceError } from '../utils/errors.ts';
import { isValidUuid } from '../utils/validation.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import { sanitizeCsvCell } from './securityCenter.ts';
import { ensureSecurityAndAnalyticsSchema } from './securitySchema.ts';

export type AnalyticsDatePreset =
  | 'today'
  | '7d'
  | '30d'
  | '90d'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export type AnalyticsGranularity = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface AnalyticsQueryFilter {
  preset?: string;
  dateFrom?: string;
  dateTo?: string;
  granularity?: string;
  compare?: boolean;
  neighborhood?: string;
  category?: string;
  bookingMode?: string;
  q?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface ResolvedAnalyticsWindow {
  preset: AnalyticsDatePreset;
  granularity: AnalyticsGranularity;
  startIso: string;
  endIso: string;
  dateFromLabel: string;
  dateToLabel: string;
  prevStartIso: string;
  prevEndIso: string;
  compare: boolean;
  daysSpan: number;
  neighborhood: string | null;
  category: string | null;
  bookingMode: 'instant' | 'owner_approval' | null;
}

const VALID_PRESETS: ReadonlySet<string> = new Set([
  'today',
  '7d',
  '30d',
  '90d',
  'this_month',
  'last_month',
  'this_quarter',
  'this_year',
  'custom',
]);

const VALID_GRANULARITIES: ReadonlySet<string> = new Set(['day', 'week', 'month', 'quarter', 'year']);

export function resolveAnalyticsWindow(
  raw: AnalyticsQueryFilter,
  nowDate: Date = new Date()
): ResolvedAnalyticsWindow {
  const preset: AnalyticsDatePreset =
    raw.preset && VALID_PRESETS.has(raw.preset) ? (raw.preset as AnalyticsDatePreset) : '30d';

  const granularity: AnalyticsGranularity =
    raw.granularity && VALID_GRANULARITIES.has(raw.granularity)
      ? (raw.granularity as AnalyticsGranularity)
      : preset === 'this_year' || preset === '90d'
        ? 'week'
        : 'day';

  const utcYear = nowDate.getUTCFullYear();
  const utcMonth = nowDate.getUTCMonth();
  const utcDay = nowDate.getUTCDate();

  let start = new Date(Date.UTC(utcYear, utcMonth, utcDay, 0, 0, 0, 0));
  let end = new Date(Date.UTC(utcYear, utcMonth, utcDay, 23, 59, 59, 999));

  if (preset === 'today') {
    // already today
  } else if (preset === '7d') {
    start = new Date(Date.UTC(utcYear, utcMonth, utcDay - 6, 0, 0, 0, 0));
  } else if (preset === '30d') {
    start = new Date(Date.UTC(utcYear, utcMonth, utcDay - 29, 0, 0, 0, 0));
  } else if (preset === '90d') {
    start = new Date(Date.UTC(utcYear, utcMonth, utcDay - 89, 0, 0, 0, 0));
  } else if (preset === 'this_month') {
    start = new Date(Date.UTC(utcYear, utcMonth, 1, 0, 0, 0, 0));
  } else if (preset === 'last_month') {
    start = new Date(Date.UTC(utcYear, utcMonth - 1, 1, 0, 0, 0, 0));
    end = new Date(Date.UTC(utcYear, utcMonth, 0, 23, 59, 59, 999));
  } else if (preset === 'this_quarter') {
    const qStartMonth = Math.floor(utcMonth / 3) * 3;
    start = new Date(Date.UTC(utcYear, qStartMonth, 1, 0, 0, 0, 0));
  } else if (preset === 'this_year') {
    start = new Date(Date.UTC(utcYear, 0, 1, 0, 0, 0, 0));
  } else if (preset === 'custom') {
    const df = raw.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateFrom) ? raw.dateFrom : null;
    const dt = raw.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateTo) ? raw.dateTo : null;
    if (df) start = new Date(`${df}T00:00:00.000Z`);
    if (dt) end = new Date(`${dt}T23:59:59.999Z`);
    if (start.getTime() > end.getTime()) {
      const tmp = start;
      start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate(), 0, 0, 0, 0));
      end = new Date(Date.UTC(tmp.getUTCFullYear(), tmp.getUTCMonth(), tmp.getUTCDate(), 23, 59, 59, 999));
    }
  }

  const spanMs = Math.max(86_400_000, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(start.getTime() - spanMs);
  const daysSpan = Math.max(1, Math.round(spanMs / 86_400_000));

  return {
    preset,
    granularity,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    dateFromLabel: start.toISOString().slice(0, 10),
    dateToLabel: end.toISOString().slice(0, 10),
    prevStartIso: prevStart.toISOString(),
    prevEndIso: prevEnd.toISOString(),
    compare: raw.compare !== false,
    daysSpan,
    neighborhood:
      raw.neighborhood && raw.neighborhood !== 'all' ? raw.neighborhood.trim().slice(0, 80) : null,
    category: raw.category && raw.category !== 'all' ? raw.category.trim().slice(0, 80) : null,
    bookingMode:
      raw.bookingMode === 'instant' || raw.bookingMode === 'owner_approval'
        ? raw.bookingMode
        : null,
  };
}

export function computeDeltaPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous === 0) {
    return current > 0 ? 100 : 0;
  }
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
}

// Short TTL server-side cache (15s) invalidated immediately on mutations
const analyticsCache = new Map<string, { data: unknown; expiresAt: number }>();

export function invalidateAdminAnalyticsCache(): void {
  analyticsCache.clear();
}

async function cachedAnalytics<T>(keyParts: unknown[], loader: () => Promise<T>): Promise<T> {
  const key = JSON.stringify(keyParts);
  const hit = analyticsCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.data as T;
  }
  const data = await loader();
  if (analyticsCache.size > 200) {
    analyticsCache.clear();
  }
  analyticsCache.set(key, { data, expiresAt: Date.now() + 15_000 });
  return data;
}

function buildBookingDimensionWhere(
  win: ResolvedAnalyticsWindow,
  params: unknown[],
  alias = 'b',
  propAlias = 'p',
  catAlias = 'pc'
): string[] {
  const conds: string[] = [];
  const add = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };
  if (win.neighborhood) {
    conds.push(`LOWER(${propAlias}.neighborhood) = LOWER(${add(win.neighborhood)})`);
  }
  if (win.category) {
    const idx = add(win.category);
    conds.push(
      `(LOWER(COALESCE(${catAlias}.name, '')) = LOWER(${idx}) OR LOWER(COALESCE(${propAlias}.property_type, '')) = LOWER(${idx}))`
    );
  }
  if (win.bookingMode) {
    conds.push(`COALESCE(${alias}.booking_mode, ${propAlias}.booking_mode) = ${add(win.bookingMode)}`);
  }
  return conds;
}

// Safely maps granularity to PostgreSQL DATE_TRUNC literal via allowlist
function sqlTrunc(granularity: AnalyticsGranularity): string {
  switch (granularity) {
    case 'year':
      return 'year';
    case 'quarter':
      return 'quarter';
    case 'month':
      return 'month';
    case 'week':
      return 'week';
    default:
      return 'day';
  }
}

export async function getExecutiveOverviewAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['executive', win], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const params: unknown[] = [win.startIso, win.endIso, win.prevStartIso, win.prevEndIso];
    const dimConds = buildBookingDimensionWhere(win, params);
    const dimSql = dimConds.length ? `AND ${dimConds.join(' AND ')}` : '';
    const trunc = sqlTrunc(win.granularity);

    const [
      bookingAggRes,
      paymentAggRes,
      userSupplyRes,
      funnelRes,
      seriesRes,
      topAreasRes,
      pendingOpsRes,
    ] = await Promise.all([
      query<{
        cur_bookings: number;
        prev_bookings: number;
        cur_confirmed: number;
        prev_confirmed: number;
        cur_cancelled: number;
        cur_gbv: string | number;
        prev_gbv: string | number;
        cur_service_fee: string | number;
        cur_gst: string | number;
        cur_avg_booking_value: string | number;
        cur_avg_nights: string | number;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz)::int AS cur_bookings,
           COUNT(*) FILTER (WHERE b.created_at BETWEEN $3::timestamptz AND $4::timestamptz)::int AS prev_bookings,
           COUNT(*) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status IN ('confirmed', 'completed'))::int AS cur_confirmed,
           COUNT(*) FILTER (WHERE b.created_at BETWEEN $3::timestamptz AND $4::timestamptz AND b.booking_status IN ('confirmed', 'completed'))::int AS prev_confirmed,
           COUNT(*) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status = 'cancelled')::int AS cur_cancelled,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status IN ('confirmed', 'completed')), 0) AS cur_gbv,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.created_at BETWEEN $3::timestamptz AND $4::timestamptz AND b.booking_status IN ('confirmed', 'completed')), 0) AS prev_gbv,
           COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status IN ('confirmed', 'completed')), 0) AS cur_service_fee,
           COALESCE(SUM(COALESCE(b.gst_amount, 0)) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status IN ('confirmed', 'completed')), 0) AS cur_gst,
           COALESCE(AVG(b.total_amount) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND b.booking_status IN ('confirmed', 'completed')), 0) AS cur_avg_booking_value,
           COALESCE(AVG(b.nights) FILTER (WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz), 0) AS cur_avg_nights
         FROM public.bookings b
         JOIN public.properties p ON p.id = b.property_id
         LEFT JOIN public.property_categories pc ON pc.id = p.category_id
         WHERE b.created_at BETWEEN $3::timestamptz AND $2::timestamptz
           ${dimSql}`,
        params
      ),
      query<{
        cur_net_revenue: string | number;
        prev_net_revenue: string | number;
        cur_refunds: string | number;
        prev_refunds: string | number;
        cur_failed_payments: number;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN pay.payment_status IN ('successful', 'paid') THEN pay.amount ELSE 0 END)
             FILTER (WHERE COALESCE(pay.paid_at, pay.created_at) BETWEEN $1::timestamptz AND $2::timestamptz), 0) AS cur_net_revenue,
           COALESCE(SUM(CASE WHEN pay.payment_status IN ('successful', 'paid') THEN pay.amount ELSE 0 END)
             FILTER (WHERE COALESCE(pay.paid_at, pay.created_at) BETWEEN $3::timestamptz AND $4::timestamptz), 0) AS prev_net_revenue,
           COALESCE(SUM(COALESCE(pay.refund_amount, 0))
             FILTER (WHERE COALESCE(pay.refunded_at, pay.created_at) BETWEEN $1::timestamptz AND $2::timestamptz), 0) AS cur_refunds,
           COALESCE(SUM(COALESCE(pay.refund_amount, 0))
             FILTER (WHERE COALESCE(pay.refunded_at, pay.created_at) BETWEEN $3::timestamptz AND $4::timestamptz), 0) AS prev_refunds,
           COUNT(*) FILTER (WHERE pay.created_at BETWEEN $1::timestamptz AND $2::timestamptz AND pay.payment_status = 'failed')::int AS cur_failed_payments
         FROM public.payments pay
         JOIN public.bookings b ON b.id = pay.booking_id
         JOIN public.properties p ON p.id = b.property_id
         LEFT JOIN public.property_categories pc ON pc.id = p.category_id
         WHERE COALESCE(pay.paid_at, pay.created_at) BETWEEN $3::timestamptz AND $2::timestamptz
           ${dimSql}`,
        params
      ),
      query<{
        cur_new_users: number;
        prev_new_users: number;
        total_active_users: number;
        cur_new_owners: number;
        cur_new_properties: number;
        published_properties: number;
        pending_verifications: number;
        open_tickets: number;
        open_security_high: number;
        avg_rating: string | number;
        total_units: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM public.users WHERE account_status <> 'deleted' AND created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS cur_new_users,
           (SELECT COUNT(*)::int FROM public.users WHERE account_status <> 'deleted' AND created_at BETWEEN $3::timestamptz AND $4::timestamptz) AS prev_new_users,
           (SELECT COUNT(*)::int FROM public.users WHERE account_status = 'active') AS total_active_users,
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'owner' AND created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS cur_new_owners,
           (SELECT COUNT(*)::int FROM public.properties WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS cur_new_properties,
           (SELECT COUNT(*)::int FROM public.properties WHERE listing_status = 'published' AND verification_status = 'verified') AS published_properties,
           (SELECT COUNT(*)::int FROM public.properties WHERE verification_status = 'pending' AND listing_status <> 'draft') AS pending_verifications,
           (SELECT COUNT(*)::int FROM public.support_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets,
           (SELECT COUNT(*)::int FROM public.security_events WHERE status IN ('new', 'investigating') AND severity IN ('high', 'critical')) AS open_security_high,
           (SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 0) FROM public.reviews WHERE COALESCE(is_hidden, false) = false) AS avg_rating,
           (SELECT COALESCE(SUM(r.total_units)::int, 0) FROM public.rooms r JOIN public.properties p ON p.id = r.property_id WHERE p.listing_status = 'published' AND p.verification_status = 'verified') AS total_units`,
        [win.startIso, win.endIso, win.prevStartIso, win.prevEndIso]
      ),
      query<{
        sessions_count: number;
        property_views: number;
        booking_starts: number;
      }>(
        `SELECT
           COUNT(DISTINCT COALESCE(session_key, id::text))::int AS sessions_count,
           COUNT(*) FILTER (WHERE event_name = 'property_view')::int AS property_views,
           COUNT(*) FILTER (WHERE event_name = 'booking_start')::int AS booking_starts
         FROM public.analytics_events
         WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz`,
        [win.startIso, win.endIso]
      ),
      query<{
        period: string;
        gbv: string | number;
        platform_revenue: string | number;
        bookings: number;
        confirmed: number;
        cancellations: number;
      }>(
        `SELECT
           TO_CHAR(DATE_TRUNC('${trunc}', b.created_at), 'YYYY-MM-DD') AS period,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gbv,
           COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS platform_revenue,
           COUNT(*)::int AS bookings,
           COUNT(*) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int AS confirmed,
           COUNT(*) FILTER (WHERE b.booking_status = 'cancelled')::int AS cancellations
         FROM public.bookings b
         JOIN public.properties p ON p.id = b.property_id
         LEFT JOIN public.property_categories pc ON pc.id = p.category_id
         WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
           ${dimSql.replace(/\$(\d+)/g, (_, n) => `$${Number(n) === 1 || Number(n) === 2 ? n : Number(n) - 2}`)}
         GROUP BY 1
         ORDER BY 1 ASC`,
        [
          win.startIso,
          win.endIso,
          ...params.slice(4),
        ]
      ),
      query<{
        label: string;
        bookings: number;
        revenue: string | number;
        properties: number;
      }>(
        `SELECT
           p.neighborhood AS label,
           COUNT(b.id)::int AS bookings,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue,
           COUNT(DISTINCT p.id)::int AS properties
         FROM public.properties p
         LEFT JOIN public.bookings b ON b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
         GROUP BY p.neighborhood
         ORDER BY revenue DESC, properties DESC
         LIMIT 10`,
        [win.startIso, win.endIso]
      ),
      query<{
        id: string;
        booking_reference: string;
        property_name: string;
        neighborhood: string;
        customer_name: string;
        total_amount: string | number;
        booking_status: string;
        created_at: string | Date;
      }>(
        `SELECT
           b.id, b.booking_reference,
           COALESCE(p.property_name, p.title) AS property_name,
           p.neighborhood,
           u.full_name AS customer_name,
           b.total_amount, b.booking_status, b.created_at
         FROM public.bookings b
         JOIN public.properties p ON p.id = b.property_id
         JOIN public.users u ON u.id = b.customer_id
         ORDER BY b.created_at DESC
         LIMIT 8`
      ),
    ]);

    const bAgg = bookingAggRes.rows[0];
    const pAgg = paymentAggRes.rows[0];
    const sup = userSupplyRes.rows[0];
    const fn = funnelRes.rows[0];

    const curGbv = Number(bAgg?.cur_gbv || 0);
    const prevGbv = Number(bAgg?.prev_gbv || 0);
    const curPlatformFee = Number(bAgg?.cur_service_fee || 0);
    const curGst = Number(bAgg?.cur_gst || 0);
    const curNetPay = Number(pAgg?.cur_net_revenue || 0);
    const prevNetPay = Number(pAgg?.prev_net_revenue || 0);
    const curRefunds = Number(pAgg?.cur_refunds || 0);
    const curBookings = Number(bAgg?.cur_bookings || 0);
    const prevBookings = Number(bAgg?.prev_bookings || 0);
    const curConfirmed = Number(bAgg?.cur_confirmed || 0);
    const curCancelled = Number(bAgg?.cur_cancelled || 0);
    const curNewUsers = Number(sup?.cur_new_users || 0);
    const prevNewUsers = Number(sup?.prev_new_users || 0);
    const sessionsCount = Number(fn?.sessions_count || 0);

    const conversionRate =
      sessionsCount > 0 ? Number(((curConfirmed / sessionsCount) * 100).toFixed(2)) : 0;
    const cancellationRate =
      curBookings > 0 ? Number(((curCancelled / curBookings) * 100).toFixed(1)) : 0;

    return {
      window: win,
      kpis: {
        grossBookingValue: { value: Math.round(curGbv), previous: Math.round(prevGbv), deltaPct: computeDeltaPercent(curGbv, prevGbv) },
        netCollectedPayments: { value: Math.round(curNetPay), previous: Math.round(prevNetPay), deltaPct: computeDeltaPercent(curNetPay, prevNetPay) },
        platformServiceRevenue: { value: Math.round(curPlatformFee), gstCollected: Math.round(curGst) },
        refundsTotal: { value: Math.round(curRefunds), previous: Math.round(Number(pAgg?.prev_refunds || 0)) },
        totalBookings: { value: curBookings, previous: prevBookings, deltaPct: computeDeltaPercent(curBookings, prevBookings) },
        confirmedBookings: { value: curConfirmed, previous: Number(bAgg?.prev_confirmed || 0), deltaPct: computeDeltaPercent(curConfirmed, Number(bAgg?.prev_confirmed || 0)) },
        cancellationRatePct: cancellationRate,
        avgBookingValue: Math.round(Number(bAgg?.cur_avg_booking_value || 0)),
        avgStayNights: Number(Number(bAgg?.cur_avg_nights || 0).toFixed(1)),
        newUsers: { value: curNewUsers, previous: prevNewUsers, deltaPct: computeDeltaPercent(curNewUsers, prevNewUsers) },
        totalActiveUsers: Number(sup?.total_active_users || 0),
        newOwners: Number(sup?.cur_new_owners || 0),
        publishedProperties: Number(sup?.published_properties || 0),
        newPropertiesAdded: Number(sup?.cur_new_properties || 0),
        totalActiveUnits: Number(sup?.total_units || 0),
        conversionRatePct: conversionRate,
        sessionsCount,
        propertyViews: Number(fn?.property_views || 0),
        bookingStarts: Number(fn?.booking_starts || 0),
        avgPlatformRating: Number(sup?.avg_rating || 0),
        pendingVerifications: Number(sup?.pending_verifications || 0),
        openSupportTickets: Number(sup?.open_tickets || 0),
        openHighSecurityAlerts: Number(sup?.open_security_high || 0),
        failedPaymentsCount: Number(pAgg?.cur_failed_payments || 0),
      },
      trendSeries: seriesRes.rows.map((r) => ({
        period: r.period,
        gbv: Math.round(Number(r.gbv || 0)),
        platformRevenue: Math.round(Number(r.platform_revenue || 0)),
        bookings: Number(r.bookings || 0),
        confirmed: Number(r.confirmed || 0),
        cancellations: Number(r.cancellations || 0),
      })),
      neighborhoodPerformance: topAreasRes.rows.map((r) => ({
        label: r.label,
        bookings: Number(r.bookings || 0),
        revenue: Math.round(Number(r.revenue || 0)),
        properties: Number(r.properties || 0),
      })),
      recentBookings: pendingOpsRes.rows.map((r) => ({
        id: r.id,
        referenceCode: r.booking_reference,
        propertyName: r.property_name,
        neighborhood: r.neighborhood,
        customerName: r.customer_name,
        totalAmount: Number(r.total_amount || 0),
        bookingStatus: r.booking_status,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      dataAvailability: {
        payoutLedgerConfigured: false,
        marketingSpendConfigured: false,
        note: 'Gross Booking Value, Service Fees, GST, Refunds, and Payment records come live from PostgreSQL. Automated Gateway Payout Settlements and Ad-Spend CAC are not configured (StayFinder Pay is an internal verified ledger).',
      },
    };
  });
}

export async function getRevenueFinancialAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['revenue', win, filter.page, filter.limit], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const trunc = sqlTrunc(win.granularity);
    const params: unknown[] = [win.startIso, win.endIso];
    const dimConds = buildBookingDimensionWhere(win, params);
    const dimSql = dimConds.length ? `AND ${dimConds.join(' AND ')}` : '';

    const [summaryRes, byMethodRes, byCategoryRes, byNeighborhoodRes, trendRes, ledgerRes] =
      await Promise.all([
        query<{
          gross_booking_value: string | number;
          collected_gross: string | number;
          service_fee_revenue: string | number;
          gst_collected: string | number;
          deposits_held: string | number;
          total_refunded: string | number;
          pending_refund_value: string | number;
          avg_order_value: string | number;
          paid_count: number;
          refunded_count: number;
        }>(
          `SELECT
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gross_booking_value,
             COALESCE(SUM(CASE WHEN pay.payment_status IN ('successful', 'paid') THEN pay.amount ELSE 0 END), 0) AS collected_gross,
             COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS service_fee_revenue,
             COALESCE(SUM(COALESCE(b.gst_amount, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gst_collected,
             COALESCE(SUM(COALESCE(b.deposit_amount, 0)) FILTER (WHERE b.booking_status = 'confirmed'), 0) AS deposits_held,
             COALESCE(SUM(COALESCE(pay.refund_amount, 0)) FILTER (WHERE pay.refund_status IN ('refunded', 'partially_refunded')), 0) AS total_refunded,
             COALESCE(SUM(pay.amount) FILTER (WHERE pay.refund_status IN ('requested', 'approved')), 0) AS pending_refund_value,
             COALESCE(AVG(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS avg_order_value,
             COUNT(pay.id) FILTER (WHERE pay.payment_status IN ('successful', 'paid'))::int AS paid_count,
             COUNT(pay.id) FILTER (WHERE pay.refund_status IN ('refunded', 'partially_refunded'))::int AS refunded_count
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           LEFT JOIN public.payments pay ON pay.booking_id = b.id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}`,
          params
        ),
        query<{ method: string; count: number; amount: string | number }>(
          `SELECT
             COALESCE(NULLIF(pay.payment_method, ''), 'Unspecified') AS method,
             COUNT(*)::int AS count,
             COALESCE(SUM(pay.amount), 0) AS amount
           FROM public.payments pay
           JOIN public.bookings b ON b.id = pay.booking_id
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE pay.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY amount DESC`,
          params
        ),
        query<{ category: string; bookings: number; gbv: string | number; fee: string | number }>(
          `SELECT
             COALESCE(pc.name, p.property_type, 'Uncategorized') AS category,
             COUNT(b.id)::int AS bookings,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gbv,
             COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS fee
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY gbv DESC`,
          params
        ),
        query<{ neighborhood: string; bookings: number; gbv: string | number; fee: string | number }>(
          `SELECT
             p.neighborhood,
             COUNT(b.id)::int AS bookings,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gbv,
             COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS fee
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY p.neighborhood
           ORDER BY gbv DESC`,
          params
        ),
        query<{
          period: string;
          gbv: string | number;
          service_fee: string | number;
          gst: string | number;
          refunds: string | number;
        }>(
          `SELECT
             TO_CHAR(DATE_TRUNC('${trunc}', b.created_at), 'YYYY-MM-DD') AS period,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gbv,
             COALESCE(SUM(COALESCE(b.service_fee, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS service_fee,
             COALESCE(SUM(COALESCE(b.gst_amount, 0)) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gst,
             COALESCE(SUM(COALESCE(pay.refund_amount, 0)), 0) AS refunds
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           LEFT JOIN public.payments pay ON pay.booking_id = b.id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY 1 ASC`,
          params
        ),
        query<{
          id: string;
          booking_reference: string;
          property_name: string;
          neighborhood: string;
          amount: string | number;
          refund_amount: string | number | null;
          payment_method: string | null;
          payment_status: string;
          refund_status: string | null;
          transaction_reference: string | null;
          paid_at: string | Date | null;
          created_at: string | Date;
        }>(
          `SELECT
             pay.id, b.booking_reference,
             COALESCE(p.property_name, p.title) AS property_name,
             p.neighborhood, pay.amount, pay.refund_amount, pay.payment_method,
             pay.payment_status, pay.refund_status, pay.transaction_reference,
             pay.paid_at, pay.created_at
           FROM public.payments pay
           JOIN public.bookings b ON b.id = pay.booking_id
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE pay.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           ORDER BY pay.created_at DESC
           LIMIT 30`,
          params
        ),
      ]);

    const s = summaryRes.rows[0];
    const gbv = Number(s?.gross_booking_value || 0);
    const fee = Number(s?.service_fee_revenue || 0);
    const refunded = Number(s?.total_refunded || 0);

    return {
      window: win,
      summary: {
        grossBookingValue: Math.round(gbv),
        collectedGross: Math.round(Number(s?.collected_gross || 0)),
        serviceFeeRevenue: Math.round(fee),
        gstCollected: Math.round(Number(s?.gst_collected || 0)),
        depositsHeld: Math.round(Number(s?.deposits_held || 0)),
        totalRefunded: Math.round(refunded),
        pendingRefundValue: Math.round(Number(s?.pending_refund_value || 0)),
        netHostShareEstimate: Math.round(Math.max(0, gbv - fee - Number(s?.gst_collected || 0) - refunded)),
        avgOrderValue: Math.round(Number(s?.avg_order_value || 0)),
        paidCount: Number(s?.paid_count || 0),
        refundedCount: Number(s?.refunded_count || 0),
      },
      byMethod: byMethodRes.rows.map((r) => ({
        label: r.method,
        count: Number(r.count || 0),
        amount: Math.round(Number(r.amount || 0)),
      })),
      byCategory: byCategoryRes.rows.map((r) => ({
        label: r.category,
        bookings: Number(r.bookings || 0),
        gbv: Math.round(Number(r.gbv || 0)),
        fee: Math.round(Number(r.fee || 0)),
      })),
      byNeighborhood: byNeighborhoodRes.rows.map((r) => ({
        label: r.neighborhood,
        bookings: Number(r.bookings || 0),
        gbv: Math.round(Number(r.gbv || 0)),
        fee: Math.round(Number(r.fee || 0)),
      })),
      trend: trendRes.rows.map((r) => ({
        period: r.period,
        gbv: Math.round(Number(r.gbv || 0)),
        serviceFee: Math.round(Number(r.service_fee || 0)),
        gst: Math.round(Number(r.gst || 0)),
        refunds: Math.round(Number(r.refunds || 0)),
      })),
      ledger: ledgerRes.rows.map((r) => ({
        id: r.id,
        bookingReference: r.booking_reference,
        propertyName: r.property_name,
        neighborhood: r.neighborhood,
        amount: Number(r.amount || 0),
        refundAmount: Number(r.refund_amount || 0),
        paymentMethod: r.payment_method || 'UPI',
        paymentStatus: r.payment_status,
        refundStatus: r.refund_status || 'none',
        transactionReference: r.transaction_reference,
        paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });
}

export async function getBookingOccupancyAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['bookings_occ', win], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const params: unknown[] = [win.startIso, win.endIso];
    const dimConds = buildBookingDimensionWhere(win, params);
    const dimSql = dimConds.length ? `AND ${dimConds.join(' AND ')}` : '';
    const trunc = sqlTrunc(win.granularity);

    const [statusRes, modeRes, billingRes, heatmapRes, stayLenRes, unitOccRes, trendRes] =
      await Promise.all([
        query<{ status: string; count: number; value: string | number }>(
          `SELECT b.booking_status AS status, COUNT(*)::int AS count, COALESCE(SUM(b.total_amount), 0) AS value
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY count DESC`,
          params
        ),
        query<{ mode: string; count: number; confirmed: number; revenue: string | number }>(
          `SELECT
             COALESCE(b.booking_mode, p.booking_mode, 'instant') AS mode,
             COUNT(*)::int AS count,
             COUNT(*) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int AS confirmed,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1`,
          params
        ),
        query<{ unit: string; count: number; revenue: string | number }>(
          `SELECT
             COALESCE(b.billing_unit, 'night') AS unit,
             COUNT(*)::int AS count,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1`,
          params
        ),
        query<{ dow: number; hour: number; count: number }>(
          `SELECT
             EXTRACT(DOW FROM b.created_at AT TIME ZONE 'Asia/Kolkata')::int AS dow,
             EXTRACT(HOUR FROM b.created_at AT TIME ZONE 'Asia/Kolkata')::int AS hour,
             COUNT(*)::int AS count
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1, 2
           ORDER BY 1, 2`,
          params
        ),
        query<{ bucket: string; count: number }>(
          `SELECT
             CASE WHEN b.nights <= 1 THEN '1 Night'
                  WHEN b.nights <= 3 THEN '2–3 Nights'
                  WHEN b.nights <= 7 THEN '4–7 Nights'
                  WHEN b.nights <= 29 THEN '8–29 Nights'
                  ELSE '30+ Days / Monthly' END AS bucket,
             COUNT(*)::int AS count
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY count DESC`,
          params
        ),
        query<{
          total_units: number;
          booked_unit_nights: number;
          avg_lead_days: string | number;
        }>(
          `SELECT
             COALESCE((SELECT SUM(r.total_units)::int FROM public.rooms r JOIN public.properties p2 ON p2.id = r.property_id WHERE p2.listing_status = 'published' AND p2.verification_status = 'verified'), 0) AS total_units,
             COALESCE(SUM(b.quantity * b.nights) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0)::int AS booked_unit_nights,
             COALESCE(AVG(GREATEST(0, (b.check_in::date - b.created_at::date))), 0) AS avg_lead_days
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}`,
          params
        ),
        query<{ period: string; total: number; confirmed: number; expired: number; cancelled: number }>(
          `SELECT
             TO_CHAR(DATE_TRUNC('${trunc}', b.created_at), 'YYYY-MM-DD') AS period,
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int AS confirmed,
             COUNT(*) FILTER (WHERE b.booking_status = 'expired')::int AS expired,
             COUNT(*) FILTER (WHERE b.booking_status = 'cancelled')::int AS cancelled
           FROM public.bookings b
           JOIN public.properties p ON p.id = b.property_id
           LEFT JOIN public.property_categories pc ON pc.id = p.category_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
             ${dimSql}
           GROUP BY 1
           ORDER BY 1 ASC`,
          params
        ),
      ]);

    const occ = unitOccRes.rows[0];
    const totalUnits = Number(occ?.total_units || 0);
    const totalCapacityUnitNights = Math.max(1, totalUnits * win.daysSpan);
    const bookedUnitNights = Number(occ?.booked_unit_nights || 0);
    const occupancyRatePct =
      totalUnits > 0 ? Math.min(100, Number(((bookedUnitNights / totalCapacityUnitNights) * 100).toFixed(1))) : 0;

    return {
      window: win,
      summary: {
        totalUnits,
        bookedUnitNights,
        occupancyRatePct,
        avgBookingLeadDays: Number(Number(occ?.avg_lead_days || 0).toFixed(1)),
      },
      byStatus: statusRes.rows.map((r) => ({
        label: r.status,
        count: Number(r.count || 0),
        value: Math.round(Number(r.value || 0)),
      })),
      byMode: modeRes.rows.map((r) => ({
        mode: r.mode,
        count: Number(r.count || 0),
        confirmed: Number(r.confirmed || 0),
        revenue: Math.round(Number(r.revenue || 0)),
      })),
      byBillingUnit: billingRes.rows.map((r) => ({
        unit: r.unit,
        count: Number(r.count || 0),
        revenue: Math.round(Number(r.revenue || 0)),
      })),
      stayLengthDistribution: stayLenRes.rows.map((r) => ({
        bucket: r.bucket,
        count: Number(r.count || 0),
      })),
      heatmap: heatmapRes.rows.map((r) => ({
        dow: Number(r.dow),
        hour: Number(r.hour),
        count: Number(r.count || 0),
      })),
      trend: trendRes.rows,
    };
  });
}

export async function getCustomerIntelligenceAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['customers', win, filter.q, filter.page, filter.limit], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const page = Math.max(1, Number(filter.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filter.limit) || 20));
    const offset = (page - 1) * limit;

    const searchQ = filter.q?.trim() || '';

    const [summaryRes, providersRes, topCustomersRes] = await Promise.all([
      query<{
        total_customers: number;
        new_customers_window: number;
        verified_customers: number;
        repeat_customers: number;
        active_bookers_window: number;
        total_favorites: number;
        total_saved_searches: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'customer' AND account_status <> 'deleted') AS total_customers,
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'customer' AND account_status <> 'deleted' AND created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS new_customers_window,
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'customer' AND email_verified = true AND account_status <> 'deleted') AS verified_customers,
           (SELECT COUNT(*)::int FROM (
              SELECT customer_id FROM public.bookings WHERE booking_status IN ('confirmed', 'completed') GROUP BY customer_id HAVING COUNT(*) >= 2
            ) rep) AS repeat_customers,
           (SELECT COUNT(DISTINCT customer_id)::int FROM public.bookings WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS active_bookers_window,
           (SELECT COUNT(*)::int FROM public.favorites) AS total_favorites,
           (SELECT COUNT(*)::int FROM public.saved_searches) AS total_saved_searches`,
        [win.startIso, win.endIso]
      ),
      query<{ provider: string; count: number }>(
        `SELECT COALESCE(NULLIF(last_login_provider, ''), CASE WHEN firebase_uid LIKE 'google%' THEN 'google' ELSE 'email' END) AS provider,
                COUNT(*)::int AS count
         FROM public.users
         WHERE role = 'customer' AND account_status <> 'deleted'
         GROUP BY 1`
      ),
      query<{
        id: string;
        full_name: string;
        email: string;
        account_status: string;
        bookings_count: number;
        confirmed_count: number;
        total_spend: string | number;
        last_booking_at: string | Date | null;
        created_at: string | Date;
      }>(
        `SELECT
           u.id, u.full_name, u.email, u.account_status, u.created_at,
           COUNT(b.id)::int AS bookings_count,
           COUNT(b.id) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int AS confirmed_count,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS total_spend,
           MAX(b.created_at) AS last_booking_at
         FROM public.users u
         LEFT JOIN public.bookings b ON b.customer_id = u.id
         WHERE u.role = 'customer' AND u.account_status <> 'deleted'
           ${searchQ ? `AND (u.full_name ILIKE $1 OR u.email ILIKE $1)` : ''}
         GROUP BY u.id
         ORDER BY total_spend DESC, bookings_count DESC
         LIMIT $${searchQ ? 2 : 1} OFFSET $${searchQ ? 3 : 2}`,
        searchQ ? [`%${searchQ}%`, limit, offset] : [limit, offset]
      ),
    ]);

    const s = summaryRes.rows[0];
    const totalCustomers = Number(s?.total_customers || 0);
    const repeatCustomers = Number(s?.repeat_customers || 0);

    return {
      window: win,
      summary: {
        totalCustomers,
        newCustomersWindow: Number(s?.new_customers_window || 0),
        verifiedCustomers: Number(s?.verified_customers || 0),
        repeatCustomers,
        repeatCustomerRatePct: totalCustomers > 0 ? Number(((repeatCustomers / totalCustomers) * 100).toFixed(1)) : 0,
        activeBookersWindow: Number(s?.active_bookers_window || 0),
        totalFavorites: Number(s?.total_favorites || 0),
        totalSavedSearches: Number(s?.total_saved_searches || 0),
      },
      authProviders: providersRes.rows.map((r) => ({
        provider: r.provider,
        count: Number(r.count || 0),
      })),
      topCustomers: topCustomersRes.rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        accountStatus: r.account_status,
        bookingsCount: Number(r.bookings_count || 0),
        confirmedCount: Number(r.confirmed_count || 0),
        totalSpend: Math.round(Number(r.total_spend || 0)),
        lastBookingAt: r.last_booking_at ? new Date(r.last_booking_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });
}

export async function getOwnerIntelligenceAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['owners', win, filter.q, filter.page, filter.limit], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const limit = Math.min(100, Math.max(1, Number(filter.limit) || 25));
    const page = Math.max(1, Number(filter.page) || 1);
    const offset = (page - 1) * limit;
    const searchQ = filter.q?.trim() || '';

    const params: unknown[] = [win.startIso, win.endIso];
    const searchSql = searchQ ? `AND (u.full_name ILIKE $3 OR u.email ILIKE $3)` : '';
    if (searchQ) params.push(`%${searchQ}%`);
    params.push(limit, offset);

    const limitParam = `$${params.length - 1}`;
    const offsetParam = `$${params.length}`;

    const [summaryRes, leaderboardRes] = await Promise.all([
      query<{
        total_owners: number;
        new_owners_window: number;
        owners_with_published: number;
        total_owner_gbv: string | number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'owner' AND account_status <> 'deleted') AS total_owners,
           (SELECT COUNT(*)::int FROM public.users WHERE role = 'owner' AND account_status <> 'deleted' AND created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS new_owners_window,
           (SELECT COUNT(DISTINCT owner_id)::int FROM public.properties WHERE listing_status = 'published' AND verification_status = 'verified') AS owners_with_published,
           (SELECT COALESCE(SUM(total_amount), 0) FROM public.bookings WHERE booking_status IN ('confirmed', 'completed') AND created_at BETWEEN $1::timestamptz AND $2::timestamptz) AS total_owner_gbv`,
        [win.startIso, win.endIso]
      ),
      query<{
        id: string;
        full_name: string;
        email: string;
        account_status: string;
        properties_count: number;
        published_count: number;
        bookings_count: number;
        confirmed_count: number;
        cancelled_rejected_count: number;
        gbv_window: string | number;
        avg_rating: string | number;
      }>(
        `SELECT
           u.id, u.full_name, u.email, u.account_status,
           COUNT(DISTINCT p.id)::int AS properties_count,
           COUNT(DISTINCT p.id) FILTER (WHERE p.listing_status = 'published' AND p.verification_status = 'verified')::int AS published_count,
           COUNT(b.id)::int AS bookings_count,
           COUNT(b.id) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int AS confirmed_count,
           COUNT(b.id) FILTER (WHERE b.booking_status IN ('cancelled', 'rejected'))::int AS cancelled_rejected_count,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS gbv_window,
           COALESCE(ROUND(AVG(NULLIF(p.average_rating, 0))::numeric, 2), 0) AS avg_rating
         FROM public.users u
         LEFT JOIN public.properties p ON p.owner_id = u.id
         LEFT JOIN public.bookings b ON b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
         WHERE u.role = 'owner' AND u.account_status <> 'deleted'
           ${searchSql}
         GROUP BY u.id
         ORDER BY gbv_window DESC, published_count DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        params
      ),
    ]);

    const s = summaryRes.rows[0];
    return {
      window: win,
      summary: {
        totalOwners: Number(s?.total_owners || 0),
        newOwnersWindow: Number(s?.new_owners_window || 0),
        ownersWithPublished: Number(s?.owners_with_published || 0),
        totalOwnerGbvWindow: Math.round(Number(s?.total_owner_gbv || 0)),
      },
      owners: leaderboardRes.rows.map((r) => {
        const total = Number(r.bookings_count || 0);
        const confirmed = Number(r.confirmed_count || 0);
        return {
          id: r.id,
          fullName: r.full_name,
          email: r.email,
          accountStatus: r.account_status,
          propertiesCount: Number(r.properties_count || 0),
          publishedCount: Number(r.published_count || 0),
          bookingsCount: total,
          confirmedCount: confirmed,
          cancelledOrRejectedCount: Number(r.cancelled_rejected_count || 0),
          confirmationRatePct: total > 0 ? Number(((confirmed / total) * 100).toFixed(1)) : 0,
          gbvWindow: Math.round(Number(r.gbv_window || 0)),
          avgRating: Number(r.avg_rating || 0),
        };
      }),
    };
  });
}

export async function getPropertyIntelligenceAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['properties_intel', win, filter.q, filter.page, filter.limit], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const params: unknown[] = [win.startIso, win.endIso];
    const conds: string[] = [];
    const add = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    if (win.neighborhood) {
      conds.push(`LOWER(p.neighborhood) = LOWER(${add(win.neighborhood)})`);
    }
    if (win.category) {
      const idx = add(win.category);
      conds.push(`(LOWER(COALESCE(pc.name, '')) = LOWER(${idx}) OR LOWER(COALESCE(p.property_type, '')) = LOWER(${idx}))`);
    }
    if (win.bookingMode) {
      conds.push(`p.booking_mode = ${add(win.bookingMode)}`);
    }
    if (filter.q?.trim()) {
      const idx = add(`%${filter.q.trim()}%`);
      conds.push(`(COALESCE(p.property_name, p.title) ILIKE ${idx} OR p.neighborhood ILIKE ${idx})`);
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const limit = Math.min(100, Math.max(1, Number(filter.limit) || 25));
    const limitIdx = add(limit);

    const [propsRes, verRes] = await Promise.all([
      query<{
        id: string;
        name: string;
        neighborhood: string;
        category: string;
        listing_status: string;
        verification_status: string;
        booking_mode: string;
        average_rating: string | number | null;
        review_count: number | null;
        total_units: number;
        views_window: number;
        bookings_window: number;
        confirmed_window: number;
        revenue_window: string | number;
      }>(
        `SELECT
           p.id,
           COALESCE(p.property_name, p.title) AS name,
           p.neighborhood,
           COALESCE(pc.name, p.property_type, 'Rooms') AS category,
           p.listing_status,
           p.verification_status,
           COALESCE(p.booking_mode, 'instant') AS booking_mode,
           p.average_rating,
           p.review_count,
           COALESCE((SELECT SUM(r.total_units)::int FROM public.rooms r WHERE r.property_id = p.id), 0) AS total_units,
           COALESCE((SELECT COUNT(*)::int FROM public.analytics_events ae WHERE ae.property_id = p.id AND ae.event_name = 'property_view' AND ae.created_at BETWEEN $1::timestamptz AND $2::timestamptz), 0) AS views_window,
           COALESCE(COUNT(b.id)::int, 0) AS bookings_window,
           COALESCE(COUNT(b.id) FILTER (WHERE b.booking_status IN ('confirmed', 'completed'))::int, 0) AS confirmed_window,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue_window
         FROM public.properties p
         LEFT JOIN public.property_categories pc ON pc.id = p.category_id
         LEFT JOIN public.bookings b ON b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
         ${whereSql}
         GROUP BY p.id, pc.name
         ORDER BY revenue_window DESC, views_window DESC
         LIMIT ${limitIdx}`,
        params
      ),
      query<{ status: string; count: number }>(
        `SELECT verification_status AS status, COUNT(*)::int AS count FROM public.properties GROUP BY 1`
      ),
    ]);

    return {
      window: win,
      verificationBreakdown: verRes.rows.map((r) => ({ status: r.status, count: Number(r.count || 0) })),
      properties: propsRes.rows.map((r) => {
        const views = Number(r.views_window || 0);
        const conf = Number(r.confirmed_window || 0);
        return {
          id: r.id,
          name: r.name,
          neighborhood: r.neighborhood,
          category: r.category,
          listingStatus: r.listing_status,
          verificationStatus: r.verification_status,
          bookingMode: r.booking_mode,
          averageRating: Number(r.average_rating || 0),
          reviewCount: Number(r.review_count || 0),
          totalUnits: Number(r.total_units || 0),
          viewsWindow: views,
          bookingsWindow: Number(r.bookings_window || 0),
          confirmedWindow: conf,
          viewToBookPct: views > 0 ? Number(((conf / views) * 100).toFixed(1)) : 0,
          revenueWindow: Math.round(Number(r.revenue_window || 0)),
        };
      }),
    };
  });
}

export async function getMarketLocationAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['market', win], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const [areasRes, categoriesRes, searchesRes] = await Promise.all([
      query<{
        neighborhood: string;
        total_properties: number;
        published_properties: number;
        total_units: number;
        avg_nightly_price: string | number;
        bookings_window: number;
        confirmed_window: number;
        revenue_window: string | number;
        avg_rating: string | number;
      }>(
        `SELECT
           p.neighborhood,
           COUNT(DISTINCT p.id)::int AS total_properties,
           COUNT(DISTINCT p.id) FILTER (WHERE p.listing_status = 'published' AND p.verification_status = 'verified')::int AS published_properties,
           COALESCE(SUM(r_agg.units)::int, 0) AS total_units,
           COALESCE(ROUND(AVG(NULLIF(r_agg.min_price, 0))::numeric, 0), 0) AS avg_nightly_price,
           COALESCE(SUM(b_agg.bookings_cnt)::int, 0) AS bookings_window,
           COALESCE(SUM(b_agg.confirmed_cnt)::int, 0) AS confirmed_window,
           COALESCE(SUM(b_agg.revenue_sum), 0) AS revenue_window,
           COALESCE(ROUND(AVG(NULLIF(p.average_rating, 0))::numeric, 2), 0) AS avg_rating
         FROM public.properties p
         LEFT JOIN LATERAL (
           SELECT SUM(r.total_units) AS units, MIN(COALESCE(NULLIF(r.discount_price, 0), r.price_per_night)) AS min_price
           FROM public.rooms r WHERE r.property_id = p.id
         ) r_agg ON true
         LEFT JOIN LATERAL (
           SELECT
             COUNT(*) AS bookings_cnt,
             COUNT(*) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')) AS confirmed_cnt,
             COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue_sum
           FROM public.bookings b
           WHERE b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
         ) b_agg ON true
         GROUP BY p.neighborhood
         ORDER BY revenue_window DESC, published_properties DESC`,
        [win.startIso, win.endIso]
      ),
      query<{
        category: string;
        properties: number;
        bookings: number;
        revenue: string | number;
        avg_price: string | number;
      }>(
        `SELECT
           COALESCE(pc.name, p.property_type, 'Uncategorized') AS category,
           COUNT(DISTINCT p.id)::int AS properties,
           COUNT(b.id)::int AS bookings,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue,
           COALESCE(ROUND(AVG(COALESCE(NULLIF(r.discount_price, 0), r.price_per_night))::numeric, 0), 0) AS avg_price
         FROM public.properties p
         LEFT JOIN public.property_categories pc ON pc.id = p.category_id
         LEFT JOIN public.rooms r ON r.property_id = p.id
         LEFT JOIN public.bookings b ON b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
         GROUP BY 1
         ORDER BY revenue DESC, properties DESC`,
        [win.startIso, win.endIso]
      ),
      query<{ area: string; category: string; searches: number }>(
        `SELECT
           COALESCE(NULLIF(area, ''), 'All Vizag') AS area,
           COALESCE(NULLIF(category, ''), 'All Categories') AS category,
           COUNT(*)::int AS searches
         FROM public.analytics_events
         WHERE event_name IN ('search', 'filter_applied')
           AND created_at BETWEEN $1::timestamptz AND $2::timestamptz
         GROUP BY 1, 2
         ORDER BY searches DESC
         LIMIT 12`,
        [win.startIso, win.endIso]
      ),
    ]);

    return {
      window: win,
      neighborhoods: areasRes.rows.map((r) => ({
        neighborhood: r.neighborhood,
        totalProperties: Number(r.total_properties || 0),
        publishedProperties: Number(r.published_properties || 0),
        totalUnits: Number(r.total_units || 0),
        avgNightlyPrice: Number(r.avg_nightly_price || 0),
        bookingsWindow: Number(r.bookings_window || 0),
        confirmedWindow: Number(r.confirmed_window || 0),
        revenueWindow: Math.round(Number(r.revenue_window || 0)),
        avgRating: Number(r.avg_rating || 0),
      })),
      categories: categoriesRes.rows.map((r) => ({
        category: r.category,
        properties: Number(r.properties || 0),
        bookings: Number(r.bookings || 0),
        revenue: Math.round(Number(r.revenue || 0)),
        avgPrice: Number(r.avg_price || 0),
      })),
      searchDemand: searchesRes.rows,
    };
  });
}

export async function getConversionFunnelAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['funnel', win], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const [eventsRes, bookingsStepRes, deviceRes, referrerRes] = await Promise.all([
      query<{
        unique_sessions: number;
        search_sessions: number;
        property_view_sessions: number;
        booking_start_sessions: number;
        auth_signups: number;
      }>(
        `SELECT
           COUNT(DISTINCT COALESCE(session_key, id::text))::int AS unique_sessions,
           COUNT(DISTINCT COALESCE(session_key, id::text)) FILTER (WHERE event_name IN ('search', 'filter_applied', 'page_view'))::int AS search_sessions,
           COUNT(DISTINCT COALESCE(session_key, id::text)) FILTER (WHERE event_name = 'property_view')::int AS property_view_sessions,
           COUNT(DISTINCT COALESCE(session_key, id::text)) FILTER (WHERE event_name = 'booking_start')::int AS booking_start_sessions,
           COUNT(*) FILTER (WHERE event_name = 'auth_signup')::int AS auth_signups
         FROM public.analytics_events
         WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz`,
        [win.startIso, win.endIso]
      ),
      query<{
        holds_or_requests: number;
        paid_confirmed: number;
        expired_abandoned: number;
      }>(
        `SELECT
           COUNT(*)::int AS holds_or_requests,
           COUNT(*) FILTER (WHERE booking_status IN ('confirmed', 'completed'))::int AS paid_confirmed,
           COUNT(*) FILTER (WHERE booking_status = 'expired')::int AS expired_abandoned
         FROM public.bookings
         WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz`,
        [win.startIso, win.endIso]
      ),
      query<{ device: string; count: number }>(
        `SELECT COALESCE(NULLIF(device_type, ''), 'unknown') AS device, COUNT(*)::int AS count
         FROM public.analytics_events
         WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz
         GROUP BY 1 ORDER BY count DESC`,
        [win.startIso, win.endIso]
      ),
      query<{ domain: string; count: number }>(
        `SELECT COALESCE(NULLIF(referrer_domain, ''), 'direct') AS domain, COUNT(*)::int AS count
         FROM public.analytics_events
         WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz
         GROUP BY 1 ORDER BY count DESC LIMIT 10`,
        [win.startIso, win.endIso]
      ),
    ]);

    const ev = eventsRes.rows[0];
    const bk = bookingsStepRes.rows[0];
    const topSessions = Math.max(1, Number(ev?.unique_sessions || 0));

    const stages = [
      { stage: 'Visits / Active Sessions', count: Number(ev?.unique_sessions || 0) },
      { stage: 'Search & Discovery', count: Number(ev?.search_sessions || 0) },
      { stage: 'Property Detail Views', count: Number(ev?.property_view_sessions || 0) },
      { stage: 'Booking Intent Started', count: Number(ev?.booking_start_sessions || 0) },
      { stage: 'Booking Holds / Requests', count: Number(bk?.holds_or_requests || 0) },
      { stage: 'Paid & Confirmed', count: Number(bk?.paid_confirmed || 0) },
    ].map((st, idx, arr) => ({
      ...st,
      pctOfTop: Number(((st.count / topSessions) * 100).toFixed(1)),
      stepConversionPct:
        idx === 0 || arr[idx - 1].count === 0
          ? 100
          : Number(((st.count / arr[idx - 1].count) * 100).toFixed(1)),
    }));

    return {
      window: win,
      stages,
      authSignups: Number(ev?.auth_signups || 0),
      expiredAbandonedHolds: Number(bk?.expired_abandoned || 0),
      deviceBreakdown: deviceRes.rows,
      referrerBreakdown: referrerRes.rows,
    };
  });
}

export async function getGrowthCohortAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['growth_cohorts', win], async () => {
    await ensureSecurityAndAnalyticsSchema();
    const [monthlyGrowthRes, cohortsRes] = await Promise.all([
      query<{
        month: string;
        new_customers: number;
        new_owners: number;
        new_properties: number;
        confirmed_bookings: number;
        gbv: string | number;
      }>(
        `WITH months AS (
           SELECT DATE_TRUNC('month', m)::date AS m_start
           FROM generate_series(
             DATE_TRUNC('month', NOW()) - interval '11 months',
             DATE_TRUNC('month', NOW()),
             interval '1 month'
           ) m
         )
         SELECT
           TO_CHAR(months.m_start, 'YYYY-MM') AS month,
           (SELECT COUNT(*)::int FROM public.users u WHERE u.role = 'customer' AND DATE_TRUNC('month', u.created_at)::date = months.m_start) AS new_customers,
           (SELECT COUNT(*)::int FROM public.users u WHERE u.role = 'owner' AND DATE_TRUNC('month', u.created_at)::date = months.m_start) AS new_owners,
           (SELECT COUNT(*)::int FROM public.properties p WHERE DATE_TRUNC('month', p.created_at)::date = months.m_start) AS new_properties,
           (SELECT COUNT(*)::int FROM public.bookings b WHERE b.booking_status IN ('confirmed', 'completed') AND DATE_TRUNC('month', b.created_at)::date = months.m_start) AS confirmed_bookings,
           (SELECT COALESCE(SUM(b.total_amount), 0) FROM public.bookings b WHERE b.booking_status IN ('confirmed', 'completed') AND DATE_TRUNC('month', b.created_at)::date = months.m_start) AS gbv
         FROM months
         ORDER BY months.m_start ASC`
      ),
      query<{
        cohort_month: string;
        cohort_size: number;
        m0_booked: number;
        m1_retained: number;
        m2_retained: number;
        m3_retained: number;
      }>(
        `WITH cohorts AS (
           SELECT id, DATE_TRUNC('month', created_at) AS cohort_m
           FROM public.users
           WHERE role = 'customer' AND account_status <> 'deleted'
             AND created_at >= DATE_TRUNC('month', NOW()) - interval '5 months'
         ),
         b_months AS (
           SELECT DISTINCT customer_id, DATE_TRUNC('month', created_at) AS b_m
           FROM public.bookings
           WHERE booking_status IN ('confirmed', 'completed')
         )
         SELECT
           TO_CHAR(c.cohort_m, 'YYYY-MM') AS cohort_month,
           COUNT(DISTINCT c.id)::int AS cohort_size,
           COUNT(DISTINCT c.id) FILTER (WHERE bm.b_m = c.cohort_m)::int AS m0_booked,
           COUNT(DISTINCT c.id) FILTER (WHERE bm.b_m = c.cohort_m + interval '1 month')::int AS m1_retained,
           COUNT(DISTINCT c.id) FILTER (WHERE bm.b_m = c.cohort_m + interval '2 months')::int AS m2_retained,
           COUNT(DISTINCT c.id) FILTER (WHERE bm.b_m = c.cohort_m + interval '3 months')::int AS m3_retained
         FROM cohorts c
         LEFT JOIN b_months bm ON bm.customer_id = c.id
         GROUP BY c.cohort_m
         ORDER BY c.cohort_m DESC`
      ),
    ]);

    return {
      window: win,
      monthlyGrowth: monthlyGrowthRes.rows.map((r) => ({
        month: r.month,
        newCustomers: Number(r.new_customers || 0),
        newOwners: Number(r.new_owners || 0),
        newProperties: Number(r.new_properties || 0),
        confirmedBookings: Number(r.confirmed_bookings || 0),
        gbv: Math.round(Number(r.gbv || 0)),
      })),
      cohorts: cohortsRes.rows.map((r) => {
        const sz = Math.max(1, Number(r.cohort_size || 0));
        return {
          cohortMonth: r.cohort_month,
          cohortSize: Number(r.cohort_size || 0),
          m0Booked: Number(r.m0_booked || 0),
          m1Retained: Number(r.m1_retained || 0),
          m2Retained: Number(r.m2_retained || 0),
          m3Retained: Number(r.m3_retained || 0),
          m0Pct: Number(((Number(r.m0_booked || 0) / sz) * 100).toFixed(1)),
          m1Pct: Number(((Number(r.m1_retained || 0) / sz) * 100).toFixed(1)),
          m2Pct: Number(((Number(r.m2_retained || 0) / sz) * 100).toFixed(1)),
          m3Pct: Number(((Number(r.m3_retained || 0) / sz) * 100).toFixed(1)),
        };
      }),
    };
  });
}

export async function getLiveActivityFeed(limitRaw = 35) {
  await ensureSecurityAndAnalyticsSchema();
  const limit = Math.min(100, Math.max(10, Number(limitRaw) || 35));

  const [bookingsRes, paymentsRes, auditRes, secRes, analyticsRes] = await Promise.all([
    query<{ id: string; ref: string; title: string; status: string; amount: string | number; ts: string | Date }>(
      `SELECT b.id, b.booking_reference AS ref, COALESCE(p.property_name, p.title) AS title,
              b.booking_status AS status, b.total_amount AS amount, b.created_at AS ts
       FROM public.bookings b
       JOIN public.properties p ON p.id = b.property_id
       ORDER BY b.created_at DESC LIMIT 12`
    ),
    query<{ id: string; ref: string; amount: string | number; status: string; method: string | null; ts: string | Date }>(
      `SELECT pay.id, COALESCE(pay.transaction_reference, b.booking_reference) AS ref,
              pay.amount, pay.payment_status AS status, pay.payment_method AS method, pay.created_at AS ts
       FROM public.payments pay
       JOIN public.bookings b ON b.id = pay.booking_id
       ORDER BY pay.created_at DESC LIMIT 10`
    ),
    query<{ id: string; action: string; entity_type: string; actor: string | null; ts: string | Date }>(
      `SELECT id, action, entity_type, admin_email AS actor, created_at AS ts
       FROM public.admin_audit_logs
       ORDER BY created_at DESC LIMIT 10`
    ),
    query<{ id: string; severity: string; title: string; category: string; ts: string | Date }>(
      `SELECT id, severity, title, category, created_at AS ts
       FROM public.security_events
       ORDER BY created_at DESC LIMIT 10`
    ),
    query<{ id: string; event_name: string; area: string | null; device_type: string | null; ts: string | Date }>(
      `SELECT id, event_name, area, device_type, created_at AS ts
       FROM public.analytics_events
       ORDER BY created_at DESC LIMIT 12`
    ),
  ]);

  const items: Array<{
    id: string;
    stream: 'booking' | 'payment' | 'admin' | 'security' | 'telemetry';
    title: string;
    detail: string;
    severity?: string;
    timestamp: string;
  }> = [
    ...bookingsRes.rows.map((r) => ({
      id: `bk-${r.id}`,
      stream: 'booking' as const,
      title: `Booking ${r.ref} (${r.status})`,
      detail: `${r.title} · ₹${Number(r.amount || 0).toLocaleString('en-IN')}`,
      timestamp: new Date(r.ts).toISOString(),
    })),
    ...paymentsRes.rows.map((r) => ({
      id: `pay-${r.id}`,
      stream: 'payment' as const,
      title: `Payment ${r.ref} · ${r.status}`,
      detail: `₹${Number(r.amount || 0).toLocaleString('en-IN')} via ${r.method || 'UPI'}`,
      timestamp: new Date(r.ts).toISOString(),
    })),
    ...auditRes.rows.map((r) => ({
      id: `aud-${r.id}`,
      stream: 'admin' as const,
      title: `Admin: ${r.action}`,
      detail: `${r.entity_type} by ${r.actor || 'admin'}`,
      timestamp: new Date(r.ts).toISOString(),
    })),
    ...secRes.rows.map((r) => ({
      id: `sec-${r.id}`,
      stream: 'security' as const,
      title: r.title,
      detail: `Category: ${r.category}`,
      severity: r.severity,
      timestamp: new Date(r.ts).toISOString(),
    })),
    ...analyticsRes.rows.map((r) => ({
      id: `tel-${r.id}`,
      stream: 'telemetry' as const,
      title: `Event: ${r.event_name}`,
      detail: `${r.area || 'Visakhapatnam'} · ${r.device_type || 'web'}`,
      timestamp: new Date(r.ts).toISOString(),
    })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);

  return { generatedAt: new Date().toISOString(), items };
}

export async function getFraudRiskAnalytics(filter: AnalyticsQueryFilter) {
  const win = resolveAnalyticsWindow(filter);
  return cachedAnalytics(['fraud_risk', win], async () => {
    await ensureSecurityAndAnalyticsSchema();

    const [serialCancellersRes, unpaidHoldSpikesRes, highRefundOwnersRes, blockedAttemptsRes, unverifiedReviewsRes] =
      await Promise.all([
        query<{
          user_id: string;
          full_name: string;
          email: string;
          account_status: string;
          total_bookings: number;
          cancelled_bookings: number;
          expired_bookings: number;
        }>(
          `SELECT
             u.id AS user_id, u.full_name, u.email, u.account_status,
             COUNT(b.id)::int AS total_bookings,
             COUNT(b.id) FILTER (WHERE b.booking_status = 'cancelled')::int AS cancelled_bookings,
             COUNT(b.id) FILTER (WHERE b.booking_status = 'expired')::int AS expired_bookings
           FROM public.bookings b
           JOIN public.users u ON u.id = b.customer_id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
           GROUP BY u.id
           HAVING COUNT(b.id) FILTER (WHERE b.booking_status IN ('cancelled', 'expired')) >= 2
           ORDER BY cancelled_bookings DESC, expired_bookings DESC
           LIMIT 15`,
          [win.startIso, win.endIso]
        ),
        query<{
          customer_id: string;
          full_name: string;
          email: string;
          active_pending_holds: number;
        }>(
          `SELECT
             b.customer_id, u.full_name, u.email,
             COUNT(*)::int AS active_pending_holds
           FROM public.bookings b
           JOIN public.users u ON u.id = b.customer_id
           WHERE b.booking_status = 'payment_pending'
             AND (b.hold_expires_at IS NULL OR b.hold_expires_at > NOW())
           GROUP BY b.customer_id, u.full_name, u.email
           HAVING COUNT(*) >= 2
           ORDER BY active_pending_holds DESC
           LIMIT 15`
        ),
        query<{
          owner_id: string;
          full_name: string;
          email: string;
          refunded_count: number;
          refunded_amount: string | number;
          cancelled_count: number;
        }>(
          `SELECT
             u.id AS owner_id, u.full_name, u.email,
             COUNT(pay.id) FILTER (WHERE pay.refund_status IN ('refunded', 'partially_refunded'))::int AS refunded_count,
             COALESCE(SUM(COALESCE(pay.refund_amount, 0)), 0) AS refunded_amount,
             COUNT(b.id) FILTER (WHERE b.booking_status IN ('cancelled', 'rejected'))::int AS cancelled_count
           FROM public.users u
           JOIN public.bookings b ON b.owner_id = u.id
           LEFT JOIN public.payments pay ON pay.booking_id = b.id
           WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
           GROUP BY u.id
           HAVING COUNT(pay.id) FILTER (WHERE pay.refund_status IN ('refunded', 'partially_refunded')) >= 1
               OR COUNT(b.id) FILTER (WHERE b.booking_status IN ('cancelled', 'rejected')) >= 2
           ORDER BY refunded_amount DESC, cancelled_count DESC
           LIMIT 15`,
          [win.startIso, win.endIso]
        ),
        query<{
          id: string;
          event_type: string;
          severity: string;
          title: string;
          ip_address: string | null;
          created_at: string | Date;
        }>(
          `SELECT id, event_type, severity, title, ip_address, created_at
           FROM public.security_events
           WHERE category IN ('payment_anomaly', 'booking_fraud', 'rate_limit', 'idor_access')
             AND created_at BETWEEN $1::timestamptz AND $2::timestamptz
           ORDER BY created_at DESC
           LIMIT 20`,
          [win.startIso, win.endIso]
        ),
        query<{
          property_id: string;
          property_name: string;
          neighborhood: string;
          total_reviews: number;
          unverified_reviews: number;
          hidden_reviews: number;
        }>(
          `SELECT
             p.id AS property_id,
             COALESCE(p.property_name, p.title) AS property_name,
             p.neighborhood,
             COUNT(rv.id)::int AS total_reviews,
             COUNT(rv.id) FILTER (WHERE COALESCE(rv.is_verified_guest, false) = false)::int AS unverified_reviews,
             COUNT(rv.id) FILTER (WHERE COALESCE(rv.is_hidden, false) = true)::int AS hidden_reviews
           FROM public.reviews rv
           JOIN public.properties p ON p.id = rv.property_id
           GROUP BY p.id
           HAVING COUNT(rv.id) FILTER (WHERE COALESCE(rv.is_verified_guest, false) = false OR COALESCE(rv.is_hidden, false) = true) >= 1
           ORDER BY unverified_reviews DESC, hidden_reviews DESC
           LIMIT 12`
        ),
      ]);

    return {
      window: win,
      signals: {
        serialCancellersCount: serialCancellersRes.rows.length,
        activeHoldSpikesCount: unpaidHoldSpikesRes.rows.length,
        highRefundOwnersCount: highRefundOwnersRes.rows.length,
        recentFraudEventsCount: blockedAttemptsRes.rows.length,
      },
      serialCancellers: serialCancellersRes.rows,
      unpaidHoldSpikes: unpaidHoldSpikesRes.rows,
      highRefundOwners: highRefundOwnersRes.rows.map((r) => ({
        ...r,
        refundedAmount: Math.round(Number(r.refunded_amount || 0)),
      })),
      recentBlockedSignals: blockedAttemptsRes.rows.map((r) => ({
        id: r.id,
        eventType: r.event_type,
        severity: r.severity,
        title: r.title,
        ipAddress: r.ip_address,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      reviewIntegrityFlags: unverifiedReviewsRes.rows,
    };
  });
}

// Saved Custom Reports CRUD + Safe Parameterized Query Runner
export async function listSavedReports() {
  await ensureSecurityAndAnalyticsSchema();
  const res = await query<{
    id: string;
    name: string;
    description: string | null;
    report_type: string;
    config: Record<string, unknown>;
    created_by: string | null;
    author_name: string | null;
    created_at: string | Date;
    updated_at: string | Date;
  }>(
    `SELECT sr.*, u.full_name AS author_name
     FROM public.admin_saved_reports sr
     LEFT JOIN public.users u ON u.id = sr.created_by
     ORDER BY sr.updated_at DESC
     LIMIT 50`
  );
  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    reportType: r.report_type,
    config: r.config || {},
    createdBy: r.created_by,
    authorName: r.author_name || 'Platform Admin',
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

export async function createSavedReport(input: {
  adminUserId: string;
  adminEmail: string;
  name: string;
  description?: string;
  reportType: string;
  config: Record<string, unknown>;
  ipAddress?: string;
}) {
  await ensureSecurityAndAnalyticsSchema();
  const name = input.name.trim().slice(0, 120);
  if (name.length < 3) {
    throw new MarketplaceError('Report name (min 3 characters) is required.', 400, 'INVALID_NAME');
  }
  const allowedTypes = new Set(['bookings', 'revenue', 'properties', 'customers', 'security']);
  if (!allowedTypes.has(input.reportType)) {
    throw new MarketplaceError('Invalid custom report dataset.', 400, 'INVALID_REPORT_TYPE');
  }

  return withTransaction(async (client) => {
    const ins = await client.query<{
      id: string;
      name: string;
      description: string | null;
      report_type: string;
      config: Record<string, unknown>;
      created_at: string | Date;
    }>(
      `INSERT INTO public.admin_saved_reports (name, description, report_type, config, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING *`,
      [
        name,
        input.description ? input.description.trim().slice(0, 300) : null,
        input.reportType,
        JSON.stringify(input.config || {}),
        input.adminUserId,
      ]
    );
    const r = ins.rows[0];
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'report.created',
      entityType: 'admin_saved_report',
      entityId: r.id,
      newState: { name: r.name, reportType: r.report_type },
      ipAddress: input.ipAddress,
    });
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      reportType: r.report_type,
      config: r.config,
      createdBy: input.adminUserId,
      authorName: input.adminEmail,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.created_at).toISOString(),
    };
  });
}

export async function deleteSavedReport(input: {
  adminUserId: string;
  adminEmail: string;
  reportId: string;
  ipAddress?: string;
}) {
  await ensureSecurityAndAnalyticsSchema();
  if (!isValidUuid(input.reportId)) {
    throw new MarketplaceError('Invalid saved report ID.', 400, 'INVALID_ID');
  }
  await withTransaction(async (client) => {
    const del = await client.query<{ id: string; name: string }>(
      `DELETE FROM public.admin_saved_reports WHERE id = $1 RETURNING id, name`,
      [input.reportId]
    );
    if (del.rows.length === 0) {
      throw new MarketplaceError('Saved report not found.', 404, 'NOT_FOUND');
    }
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'report.deleted',
      entityType: 'admin_saved_report',
      entityId: input.reportId,
      previousState: { name: del.rows[0].name },
      ipAddress: input.ipAddress,
    });
  });
}

export async function runCustomReport(input: {
  dataset: 'bookings' | 'revenue' | 'properties' | 'customers' | 'security';
  filter: AnalyticsQueryFilter;
}) {
  await ensureSecurityAndAnalyticsSchema();
  const win = resolveAnalyticsWindow(input.filter);
  const limit = Math.min(200, Math.max(10, Number(input.filter.limit) || 100));

  if (input.dataset === 'revenue') {
    const res = await query<{
      booking_reference: string;
      property_name: string;
      neighborhood: string;
      amount: string | number;
      refund_amount: string | number;
      payment_method: string | null;
      payment_status: string;
      refund_status: string | null;
      paid_at: string | Date | null;
    }>(
      `SELECT b.booking_reference, COALESCE(p.property_name, p.title) AS property_name,
              p.neighborhood, pay.amount, COALESCE(pay.refund_amount, 0) AS refund_amount,
              pay.payment_method, pay.payment_status, pay.refund_status, pay.paid_at
       FROM public.payments pay
       JOIN public.bookings b ON b.id = pay.booking_id
       JOIN public.properties p ON p.id = b.property_id
       WHERE pay.created_at BETWEEN $1::timestamptz AND $2::timestamptz
       ORDER BY pay.created_at DESC LIMIT $3`,
      [win.startIso, win.endIso, limit]
    );
    return {
      dataset: 'revenue',
      window: win,
      columns: ['booking_reference', 'property_name', 'neighborhood', 'amount', 'refund_amount', 'payment_method', 'payment_status', 'refund_status', 'paid_at'],
      rows: res.rows.map((r) => ({
        ...r,
        amount: Number(r.amount),
        refund_amount: Number(r.refund_amount),
        paid_at: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      })),
    };
  }

  if (input.dataset === 'properties') {
    const res = await query<{
      id: string;
      property_name: string;
      neighborhood: string;
      category: string;
      listing_status: string;
      verification_status: string;
      booking_mode: string;
      average_rating: string | number;
      bookings_count: number;
      revenue: string | number;
    }>(
      `SELECT p.id, COALESCE(p.property_name, p.title) AS property_name, p.neighborhood,
              COALESCE(pc.name, p.property_type, 'Rooms') AS category,
              p.listing_status, p.verification_status, p.booking_mode,
              COALESCE(p.average_rating, 0) AS average_rating,
              COUNT(b.id)::int AS bookings_count,
              COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS revenue
       FROM public.properties p
       LEFT JOIN public.property_categories pc ON pc.id = p.category_id
       LEFT JOIN public.bookings b ON b.property_id = p.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
       GROUP BY p.id, pc.name
       ORDER BY revenue DESC LIMIT $3`,
      [win.startIso, win.endIso, limit]
    );
    return {
      dataset: 'properties',
      window: win,
      columns: ['property_name', 'neighborhood', 'category', 'listing_status', 'verification_status', 'booking_mode', 'average_rating', 'bookings_count', 'revenue'],
      rows: res.rows.map((r) => ({
        ...r,
        average_rating: Number(r.average_rating),
        revenue: Math.round(Number(r.revenue)),
      })),
    };
  }

  if (input.dataset === 'customers') {
    const res = await query<{
      full_name: string;
      email: string;
      account_status: string;
      email_verified: boolean;
      bookings_count: number;
      total_spend: string | number;
      created_at: string | Date;
    }>(
      `SELECT u.full_name, u.email, u.account_status, u.email_verified,
              COUNT(b.id)::int AS bookings_count,
              COALESCE(SUM(b.total_amount) FILTER (WHERE b.booking_status IN ('confirmed', 'completed')), 0) AS total_spend,
              u.created_at
       FROM public.users u
       LEFT JOIN public.bookings b ON b.customer_id = u.id AND b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
       WHERE u.role = 'customer' AND u.account_status <> 'deleted'
       GROUP BY u.id
       ORDER BY total_spend DESC LIMIT $3`,
      [win.startIso, win.endIso, limit]
    );
    return {
      dataset: 'customers',
      window: win,
      columns: ['full_name', 'email', 'account_status', 'email_verified', 'bookings_count', 'total_spend', 'created_at'],
      rows: res.rows.map((r) => ({
        ...r,
        total_spend: Math.round(Number(r.total_spend)),
        created_at: new Date(r.created_at).toISOString(),
      })),
    };
  }

  if (input.dataset === 'security') {
    const res = await query<{
      severity: string;
      category: string;
      event_type: string;
      title: string;
      status: string;
      ip_address: string | null;
      created_at: string | Date;
    }>(
      `SELECT severity, category, event_type, title, status, ip_address, created_at
       FROM public.security_events
       WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz
       ORDER BY created_at DESC LIMIT $3`,
      [win.startIso, win.endIso, limit]
    );
    return {
      dataset: 'security',
      window: win,
      columns: ['severity', 'category', 'event_type', 'title', 'status', 'ip_address', 'created_at'],
      rows: res.rows.map((r) => ({
        ...r,
        created_at: new Date(r.created_at).toISOString(),
      })),
    };
  }

  // Default: bookings
  const res = await query<{
    booking_reference: string;
    property_name: string;
    neighborhood: string;
    booking_status: string;
    payment_status: string;
    check_in: string | Date;
    check_out: string | Date;
    nights: number;
    total_amount: string | number;
    created_at: string | Date;
  }>(
    `SELECT b.booking_reference, COALESCE(p.property_name, p.title) AS property_name,
            p.neighborhood, b.booking_status, b.payment_status,
            b.check_in, b.check_out, b.nights, b.total_amount, b.created_at
     FROM public.bookings b
     JOIN public.properties p ON p.id = b.property_id
     WHERE b.created_at BETWEEN $1::timestamptz AND $2::timestamptz
     ORDER BY b.created_at DESC LIMIT $3`,
    [win.startIso, win.endIso, limit]
  );
  return {
    dataset: 'bookings',
    window: win,
    columns: ['booking_reference', 'property_name', 'neighborhood', 'booking_status', 'payment_status', 'check_in', 'check_out', 'nights', 'total_amount', 'created_at'],
    rows: res.rows.map((r) => ({
      ...r,
      check_in: new Date(r.check_in).toISOString().slice(0, 10),
      check_out: new Date(r.check_out).toISOString().slice(0, 10),
      total_amount: Number(r.total_amount),
      created_at: new Date(r.created_at).toISOString(),
    })),
  };
}

export async function generateAnalyticsCsvExport(input: {
  adminUserId: string;
  adminEmail: string;
  dataset: 'bookings' | 'revenue' | 'properties' | 'customers' | 'security';
  filter: AnalyticsQueryFilter;
  ipAddress?: string;
}): Promise<{ filename: string; csv: string }> {
  const report = await runCustomReport({
    dataset: input.dataset,
    filter: { ...input.filter, limit: 200 },
  });

  const headerLine = report.columns.map(sanitizeCsvCell).join(',');
  const dataLines = report.rows.map((row) =>
    report.columns
      .map((col) => sanitizeCsvCell((row as Record<string, unknown>)[col]))
      .join(',')
  );
  const csv = [headerLine, ...dataLines].join('\r\n');

  await withTransaction(async (client) => {
    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'analytics.export_csv',
      entityType: 'analytics_export',
      entityId: input.dataset,
      newState: {
        dataset: input.dataset,
        rowsCount: report.rows.length,
        dateFrom: report.window.dateFromLabel,
        dateTo: report.window.dateToLabel,
      },
      reason: `Exported ${input.dataset} report (${report.rows.length} rows)`,
      ipAddress: input.ipAddress,
    });
  });

  const filename = `stayfinder-${input.dataset}-${report.window.dateFromLabel}-to-${report.window.dateToLabel}.csv`;
  return { filename, csv };
}
