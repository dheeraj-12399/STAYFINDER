import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  LifeBuoy,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { formatINR } from '../../lib/api';
import { fetchAdminOverview } from '../../lib/adminApi';
import type { AdminOverviewData, AdminSectionTab } from '../../types/admin';

interface AdminOverviewTabProps {
  onNavigateSection: (section: AdminSectionTab) => void;
}

export function AdminOverviewTab({ onNavigateSection }: AdminOverviewTabProps) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminOverview({
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform overview.');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const metrics = overview?.metrics;
  const maxSeriesRevenue = Math.max(
    1,
    ...(overview?.revenueSeries.map((pt) => pt.revenue) || [1])
  );

  return (
    <div className="space-y-6">
      {/* Date Filter Bar */}
      <div className="sf-glass rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#9BB5DB] mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#9BB5DB] mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-[#C7D7F2] hover:text-white"
            >
              Clear Dates
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="rounded-xl bg-rose-500/20 border border-rose-300/30 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !overview ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="sf-glass rounded-2xl h-28 animate-pulse bg-white/5" />
          ))}
        </div>
      ) : metrics ? (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sf-glass rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Total Users</span>
                <Users className="h-4 w-4 text-cyan-300" />
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {metrics.totalUsers}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.totalCustomers} customers · {metrics.totalOwners} owners ·{' '}
                {metrics.suspendedUsers} suspended
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateSection('verification')}
              className="sf-glass rounded-2xl p-4 space-y-1.5 text-left hover:border-cyan-300/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Pending Verification</span>
                <ShieldCheck className="h-4 w-4 text-amber-300" />
              </div>
              <div className="font-display text-2xl font-bold text-amber-300 tabular-nums">
                {metrics.pendingVerificationProperties}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.publishedProperties} live · {metrics.suspendedProperties} suspended
              </div>
            </button>

            <div className="sf-glass rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Total Properties</span>
                <Building2 className="h-4 w-4 text-cyan-300" />
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {metrics.totalProperties}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.publishedProperties} published · {metrics.rejectedProperties} rejected
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateSection('bookings')}
              className="sf-glass rounded-2xl p-4 space-y-1.5 text-left hover:border-cyan-300/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Total Bookings</span>
                <CalendarCheck className="h-4 w-4 text-emerald-300" />
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {metrics.totalBookings}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.confirmedBookings} confirmed · {metrics.pendingBookings} active holds
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('payments')}
              className="sf-glass rounded-2xl p-4 space-y-1.5 text-left hover:border-cyan-300/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Verified Revenue (INR)</span>
                <TrendingUp className="h-4 w-4 text-emerald-300" />
              </div>
              <div className="font-display text-2xl font-bold text-emerald-300 tabular-nums">
                {formatINR(metrics.totalRevenue)}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                Gross value: {formatINR(metrics.grossBookingValue)}
              </div>
            </button>

            <div className="sf-glass rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Refunded Tracked</span>
                <CreditCard className="h-4 w-4 text-rose-300" />
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {formatINR(metrics.refundedAmount)}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.cancelledBookings} cancelled · {metrics.completedBookings} completed
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateSection('support')}
              className="sf-glass rounded-2xl p-4 space-y-1.5 text-left hover:border-cyan-300/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Open Support Tickets</span>
                <LifeBuoy className="h-4 w-4 text-cyan-300" />
              </div>
              <div className="font-display text-2xl font-bold text-cyan-300 tabular-nums">
                {metrics.openSupportTickets}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">Click to view support queue</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('reviews')}
              className="sf-glass rounded-2xl p-4 space-y-1.5 text-left hover:border-cyan-300/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
                <span>Guest Reviews</span>
                <CheckCircle2 className="h-4 w-4 text-indigo-300" />
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {metrics.totalReviews}
              </div>
              <div className="text-[11px] text-[#B9C9E5]">
                {metrics.hiddenReviews} hidden by moderation
              </div>
            </button>
          </div>

          {/* Charts & Distributions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Monthly Revenue & Bookings Trend */}
            <div className="lg:col-span-2 sf-glass rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Monthly Revenue &amp; Booking Volume
                  </h3>
                  <p className="text-xs text-[#9BB5DB]">
                    Real verified payment totals and booking counts across recent months
                  </p>
                </div>
              </div>

              {overview.revenueSeries.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#9BB5DB]">
                  No bookings or verified payments recorded in this date window yet.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-end gap-3 h-44 pt-4 border-b border-white/10">
                    {overview.revenueSeries.map((pt) => {
                      const heightPct = Math.max(8, Math.round((pt.revenue / maxSeriesRevenue) * 100));
                      return (
                        <div
                          key={pt.period}
                          className="flex-1 flex flex-col items-center justify-end gap-1.5 min-w-[44px]"
                        >
                          <div className="text-[10px] text-cyan-200 font-semibold tabular-nums">
                            {formatINR(pt.revenue)}
                          </div>
                          <div
                            className="w-full max-w-[44px] rounded-t-lg bg-gradient-to-t from-[#087BFF] to-[#00D9FF] shadow-[0_0_14px_rgba(0,217,255,0.35)] transition-all"
                            style={{ height: `${heightPct}%` }}
                            title={`${pt.period}: ${formatINR(pt.revenue)} (${pt.bookings} bookings)`}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-3">
                    {overview.revenueSeries.map((pt) => (
                      <div key={pt.period} className="flex-1 text-center min-w-[44px]">
                        <div className="text-[11px] font-semibold text-white">{pt.period}</div>
                        <div className="text-[10px] text-[#9BB5DB]">{pt.bookings} bkgs</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Distributions */}
            <div className="sf-glass rounded-3xl p-5 space-y-5">
              <div>
                <h3 className="font-display text-sm font-bold text-white mb-2.5">
                  Bookings by Status
                </h3>
                {overview.bookingsByStatus.length === 0 ? (
                  <p className="text-xs text-[#9BB5DB]">No bookings yet.</p>
                ) : (
                  <div className="space-y-2">
                    {overview.bookingsByStatus.map((item) => {
                      const pct = Math.max(
                        6,
                        Math.round((item.count / Math.max(1, metrics.totalBookings)) * 100)
                      );
                      return (
                        <div key={item.label} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="capitalize text-[#D5E6FF]">
                              {item.label.replace(/_/g, ' ')}
                            </span>
                            <span className="font-semibold text-white tabular-nums">
                              {item.count}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#087BFF] to-[#00D9FF]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border-t border-white/10 pt-4">
                <h3 className="font-display text-sm font-bold text-white mb-2.5">
                  Top Vizag Neighborhoods
                </h3>
                {overview.propertiesByNeighborhood.length === 0 ? (
                  <p className="text-xs text-[#9BB5DB]">No properties registered yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {overview.propertiesByNeighborhood.slice(0, 6).map((item) => (
                      <div key={item.label} className="flex items-center justify-between text-xs">
                        <span className="text-[#D5E6FF] truncate">{item.label}</span>
                        <span className="rounded-md bg-cyan-500/15 border border-cyan-400/25 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Recent Bookings & Moderation Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="sf-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">Recent Bookings</h3>
                <button
                  type="button"
                  onClick={() => onNavigateSection('bookings')}
                  className="text-xs font-semibold text-cyan-300 hover:text-white"
                >
                  View All →
                </button>
              </div>
              {overview.recentBookings.length === 0 ? (
                <p className="text-xs text-[#9BB5DB] py-6 text-center">No bookings recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {overview.recentBookings.slice(0, 5).map((b) => (
                    <div
                      key={b.id}
                      className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {b.propertyName} · <span className="text-cyan-300">{b.referenceCode}</span>
                        </div>
                        <div className="text-[11px] text-[#9BB5DB] truncate">
                          {b.customerName} ({b.bookingStatus.replace(/_/g, ' ')})
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-white tabular-nums">
                          {formatINR(b.totalAmount)}
                        </div>
                        <div className="text-[10px] text-[#9BB5DB]">{b.paymentStatus}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sf-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">
                  Recent Property Moderation
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateSection('verification')}
                  className="text-xs font-semibold text-cyan-300 hover:text-white"
                >
                  Verification Queue →
                </button>
              </div>
              {overview.recentModeration.length === 0 ? (
                <p className="text-xs text-[#9BB5DB] py-6 text-center">
                  No property moderation events recorded yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {overview.recentModeration.slice(0, 5).map((m) => (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white truncate">{m.propertyName}</span>
                        <span className="uppercase rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                          {m.action}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        By {m.adminName} · {new Date(m.createdAt).toLocaleString('en-IN')}
                      </div>
                      {m.reason && (
                        <div className="text-[11px] text-amber-200/90">Reason: {m.reason}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
