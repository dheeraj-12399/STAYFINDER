import {
  ArrowRight,
  BedDouble,
  Bell,
  Building2,
  CalendarCheck,
  Check,
  Clock,
  IndianRupee,
  MessageSquare,
  Plus,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatINR, formatShortDate } from '../../lib/api';
import type { BookingRecord, OwnerDashboardData } from '../../types/stayfinder';
import { getOwnerBookingStatusBadge } from './ownerStatusHelpers';

export type OwnerSectionTab =
  | 'dashboard'
  | 'properties'
  | 'bookings'
  | 'messages'
  | 'notifications'
  | 'profile';

interface OwnerDashboardPanelProps {
  dashboard: OwnerDashboardData | null;
  loading: boolean;
  onNavigateTab: (tab: OwnerSectionTab) => void;
  onCreateProperty: () => void;
  onDecision: (booking: BookingRecord, decision: 'accept' | 'reject') => void;
  onOpenThread: (threadId: string) => void;
}

export function OwnerDashboardPanel({
  dashboard,
  loading,
  onNavigateTab,
  onCreateProperty,
  onDecision,
  onOpenThread,
}: OwnerDashboardPanelProps) {
  if (loading && !dashboard) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="sf-glass rounded-2xl h-28 animate-pulse bg-white/5" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="sf-glass rounded-3xl h-56 animate-pulse bg-white/5" />
          <div className="sf-glass rounded-3xl h-56 animate-pulse bg-white/5" />
        </div>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="sf-glass rounded-3xl p-8 text-center text-sm text-[#B9C9E5]">
        Unable to load dashboard metrics. Please try refreshing.
      </div>
    );
  }

  const { metrics, recentBookings, recentMessages, recentNotifications } = dashboard;
  const maxMonthlyRev = Math.max(
    1,
    ...metrics.monthlyRevenue.map((m) => Number(m.revenue) || 0)
  );

  return (
    <div className="space-y-6">
      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sf-glass rounded-2xl p-4 space-y-2 border border-cyan-400/20">
          <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
            <span>Paid Revenue (Confirmed)</span>
            <IndianRupee className="h-4 w-4 text-[#00D9FF]" />
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {formatINR(metrics.totalPaidRevenue)}
          </div>
          <div className="text-[11px] text-[#B9C9E5] tabular-nums">
            Pending Guest Payment: {formatINR(metrics.pendingPaymentAmount)}
          </div>
        </div>

        <div className="sf-glass rounded-2xl p-4 space-y-2 border border-cyan-400/20">
          <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
            <span>Properties &amp; Inventory</span>
            <Building2 className="h-4 w-4 text-[#00D9FF]" />
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {metrics.totalProperties}{' '}
            <span className="text-xs font-medium text-[#9BB5DB]">
              ({metrics.totalRooms} rooms · {metrics.totalUnits} units)
            </span>
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#B9C9E5] tabular-nums">
            <span className="text-emerald-300">{metrics.publishedProperties} Live</span>
            <span className="text-cyan-300">{metrics.pendingApprovalProperties} Pending</span>
            <span className="text-slate-300">{metrics.draftProperties} Draft</span>
            <span className="text-amber-300">{metrics.pausedProperties} Paused</span>
          </div>
        </div>

        <div className="sf-glass rounded-2xl p-4 space-y-2 border border-cyan-400/20">
          <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
            <span>Bookings &amp; Approvals</span>
            <CalendarCheck className="h-4 w-4 text-[#00D9FF]" />
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {metrics.totalBookings}{' '}
            <span className="text-xs font-medium text-amber-300">
              ({metrics.pendingBookingRequests} awaiting action)
            </span>
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#B9C9E5] tabular-nums">
            <span className="text-emerald-300">{metrics.confirmedBookings} Confirmed</span>
            <span>{metrics.completedBookings} Completed</span>
            <span className="text-rose-300">{metrics.cancelledBookings} Cancelled</span>
          </div>
        </div>

        <div className="sf-glass rounded-2xl p-4 space-y-2 border border-cyan-400/20">
          <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
            <span>30-Day Occupancy &amp; Stays</span>
            <TrendingUp className="h-4 w-4 text-[#00D9FF]" />
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {metrics.occupancyRate30d !== null ? `${metrics.occupancyRate30d}%` : '—'}
          </div>
          <div className="text-[11px] text-[#B9C9E5] tabular-nums">
            {metrics.upcomingCheckIns} Check-ins · {metrics.upcomingCheckOuts} Active Check-outs
          </div>
        </div>
      </div>

      {/* Empty Onboarding Callout if Owner has Zero Properties */}
      {metrics.totalProperties === 0 && (
        <div className="sf-glass-glow rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-white">
              List Your First Visakhapatnam Property
            </h2>
            <p className="text-xs sm:text-sm text-[#B9C9E5]">
              Add property details, configure room units and INR pricing, upload photos to Supabase
              Storage, and submit for platform verification.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateProperty}
            className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white shrink-0 self-start sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            <span>Create First Property</span>
          </button>
        </div>
      )}

      {/* Charts / Breakdown Row (Real DB aggregates only) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="sf-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Monthly Paid Revenue
              </h2>
              <p className="text-[11px] text-[#9BB5DB]">
                Settled customer bookings across your Visakhapatnam listings
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('bookings')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white"
            >
              <span>All Bookings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {metrics.monthlyRevenue.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-6 text-center text-xs text-[#9BB5DB]">
              No paid booking revenue recorded yet. Revenue bars appear once guests complete
              payments.
            </div>
          ) : (
            <div className="space-y-2.5">
              {metrics.monthlyRevenue.map((item) => {
                const widthPct = Math.max(8, Math.round((item.revenue / maxMonthlyRev) * 100));
                return (
                  <div key={item.month} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#D5E6FF] font-medium">{item.month}</span>
                      <span className="text-white font-semibold">
                        {formatINR(item.revenue)} · {item.bookings} booking
                        {item.bookings === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#087BFF] to-[#00D9FF]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Listing Status Breakdown */}
        <div className="sf-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Portfolio Status Overview
              </h2>
              <p className="text-[11px] text-[#9BB5DB]">
                Real-time visibility &amp; verification state in Supabase
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('properties')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white"
            >
              <span>Manage Listings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {metrics.totalProperties === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-6 text-center text-xs text-[#9BB5DB]">
              Create your first property to track verification, paused listings, and room units.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-3">
                <div className="text-emerald-200 font-semibold tabular-nums text-lg">
                  {metrics.publishedProperties}
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Live &amp; Verified</div>
              </div>
              <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/10 p-3">
                <div className="text-cyan-200 font-semibold tabular-nums text-lg">
                  {metrics.pendingApprovalProperties}
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Pending Approval</div>
              </div>
              <div className="rounded-2xl border border-slate-400/30 bg-slate-500/10 p-3">
                <div className="text-slate-200 font-semibold tabular-nums text-lg">
                  {metrics.draftProperties}
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Drafts</div>
              </div>
              <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3">
                <div className="text-amber-200 font-semibold tabular-nums text-lg">
                  {metrics.pausedProperties}
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Paused</div>
              </div>
              <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3">
                <div className="text-rose-200 font-semibold tabular-nums text-lg">
                  {metrics.rejectedProperties + metrics.suspendedProperties}
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Rejected / Suspended</div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/5 p-3">
                <div className="text-white font-semibold tabular-nums text-lg flex items-center gap-1">
                  <BedDouble className="h-4 w-4 text-cyan-300" />
                  <span>{metrics.totalUnits}</span>
                </div>
                <div className="text-[#B9C9E5] text-[11px]">Total Bookable Units</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Bookings + Recent Messages & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 sf-glass rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">
              Recent Booking Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('bookings')}
              className="text-xs font-semibold text-cyan-300 hover:text-white"
            >
              Manage All ({metrics.totalBookings})
            </button>
          </div>

          {recentBookings.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-6 text-center text-xs text-[#9BB5DB]">
              No bookings received yet across your listings.
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentBookings.map((b) => {
                const badge = getOwnerBookingStatusBadge(b.status);
                const awaitingAction =
                  b.status === 'pending' ||
                  b.status === 'awaiting_owner' ||
                  b.status === 'requested';
                return (
                  <div
                    key={b.id}
                    className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono text-cyan-300">{b.referenceCode}</span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.toneClass}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-white truncate">
                        {b.customerName} · {b.propertyName} ({b.roomTitle})
                      </div>
                      <div className="text-[11px] text-[#9BB5DB] tabular-nums">
                        {formatShortDate(b.checkIn)} – {formatShortDate(b.checkOut)} ·{' '}
                        {b.quantity || 1} unit(s) · {formatINR(b.totalAmount)}
                      </div>
                    </div>

                    {awaitingAction ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onDecision(b, 'accept')}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Accept</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecision(b, 'reject')}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Decline</span>
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#9BB5DB] flex items-center gap-1 shrink-0">
                        <Clock className="h-3 w-3" />
                        <span>{formatShortDate(b.createdAt)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="sf-glass rounded-3xl p-5 space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4 text-cyan-300" />
                <span>Guest Messages</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('messages')}
                className="text-[11px] font-semibold text-cyan-300 hover:text-white"
              >
                Open Inbox
              </button>
            </div>

            {recentMessages.length === 0 ? (
              <p className="text-xs text-[#9BB5DB]">No guest messages yet.</p>
            ) : (
              <div className="space-y-2">
                {recentMessages.slice(0, 3).map((c) => (
                  <button
                    key={c.threadId}
                    type="button"
                    onClick={() => onOpenThread(c.threadId)}
                    className="w-full text-left rounded-xl border border-white/10 bg-[#03102B]/75 p-2.5 hover:border-cyan-400/40 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white truncate">{c.customerName}</span>
                      {c.unreadCount > 0 && (
                        <span className="rounded bg-cyan-500/25 border border-cyan-400/50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                          {c.unreadCount} new
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-cyan-300 truncate">{c.propertyName}</div>
                    <div className="text-[11px] text-[#9BB5DB] truncate mt-0.5">
                      {c.lastMessageText}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-white/10 pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <Bell className="h-4 w-4 text-cyan-300" />
                <span>Notifications</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('notifications')}
                className="text-[11px] font-semibold text-cyan-300 hover:text-white"
              >
                View All
              </button>
            </div>

            {recentNotifications.length === 0 ? (
              <p className="text-xs text-[#9BB5DB]">No notifications yet.</p>
            ) : (
              <div className="space-y-2">
                {recentNotifications.slice(0, 3).map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-2.5 text-xs ${
                      n.read
                        ? 'border-white/10 bg-[#03102B]/55 text-[#B9C9E5]'
                        : 'border-cyan-400/35 bg-cyan-500/10 text-white'
                    }`}
                  >
                    <div className="font-semibold truncate">{n.title}</div>
                    <div className="text-[11px] opacity-85 line-clamp-2 mt-0.5">{n.body}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
