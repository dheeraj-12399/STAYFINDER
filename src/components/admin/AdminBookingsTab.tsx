import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Eye, RefreshCw, Search, X, XCircle } from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  fetchAdminBookingDetail,
  fetchAdminBookings,
  interveneAdminBookingApi,
} from '../../lib/adminApi';
import type { AdminBookingDetail, AdminBookingListItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';
import { isStepUpError } from './AdminMfaGateModal';

interface AdminBookingsTabProps {
  onNotifyToast: (msg: string) => void;
  onRequestStepUp?: (retryAction: () => Promise<void>) => void;
  onDataChanged?: () => void;
}

export function AdminBookingsTab({
  onNotifyToast,
  onRequestStepUp,
  onDataChanged,
}: AdminBookingsTabProps) {
  const [query, setQuery] = useState('');
  const [bookingStatus, setBookingStatus] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [bookings, setBookings] = useState<AdminBookingListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<AdminBookingDetail | null>(null);
  const [interveneModal, setInterveneModal] = useState<{
    booking: AdminBookingListItem;
    action: 'cancel' | 'expire' | 'complete';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminBookings({
        q: query,
        bookingStatus,
        paymentStatus,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 20,
      });
      setBookings(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [query, bookingStatus, paymentStatus, dateFrom, dateTo, page, onNotifyToast]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleInspect = async (id: string) => {
    try {
      const res = await fetchAdminBookingDetail(id);
      setDetail(res);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load booking detail.');
    }
  };

  const executeIntervene = async (
    targetBooking: AdminBookingListItem,
    action: 'cancel' | 'expire' | 'complete',
    trimmedReason: string
  ) => {
    setSubmitting(true);
    try {
      const updated = await interveneAdminBookingApi(
        targetBooking.id,
        action,
        trimmedReason
      );
      onNotifyToast(`Booking ${targetBooking.referenceCode} updated (${action}).`);
      if (detail?.booking.id === targetBooking.id) {
        setDetail(updated);
      }
      setInterveneModal(null);
      setReason('');
      await loadBookings();
      onDataChanged?.();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeIntervene(targetBooking, action, trimmedReason));
        return;
      }
      onNotifyToast(err instanceof Error ? err.message : 'Booking intervention failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIntervene = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interveneModal) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      onNotifyToast('Please provide a clear reason (min 5 characters).');
      return;
    }
    await executeIntervene(interveneModal.booking, interveneModal.action, trimmedReason);
  };

  return (
    <div className="space-y-4">
      <div className="sf-glass rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Ref code, guest, owner, property..."
            className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <select
          value={bookingStatus}
          onChange={(e) => {
            setBookingStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">All Booking Status</option>
          <option value="pending">Pending</option>
          <option value="awaiting_owner">Awaiting Owner</option>
          <option value="payment_pending">Payment Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="rejected">Declined</option>
          <option value="expired">Expired</option>
        </select>

        <select
          value={paymentStatus}
          onChange={(e) => {
            setPaymentStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">All Payment Status</option>
          <option value="unpaid">Unpaid</option>
          <option value="pending">Pending</option>
          <option value="paid">Paid</option>
          <option value="refunded">Refunded</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        />

        <div className="flex gap-2">
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void loadBookings()}
            className="rounded-xl border border-white/15 bg-white/5 px-2.5 text-cyan-200 hover:border-cyan-400/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="sf-glass rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Reference / Stay</th>
                <th className="px-4 py-3">Guest &amp; Owner</th>
                <th className="px-4 py-3">Dates &amp; Units</th>
                <th className="px-4 py-3">Total (INR)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Intervention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#9BB5DB]">
                    {loading ? 'Loading bookings...' : 'No bookings match these filters.'}
                  </td>
                </tr>
              ) : (
                bookings.map((b) => {
                  const canCancel = !['cancelled', 'rejected', 'expired', 'completed'].includes(
                    b.bookingStatus
                  );
                  const canExpire = ['pending', 'awaiting_owner', 'payment_pending'].includes(
                    b.bookingStatus
                  );
                  const canComplete = b.bookingStatus === 'confirmed';

                  return (
                    <tr key={b.id} className="hover:bg-white/5">
                      <td className="px-4 py-3">
                        <div className="font-mono text-[11px] font-bold text-cyan-300">
                          {b.referenceCode}
                        </div>
                        <div className="font-semibold text-white">{b.propertyName}</div>
                        <div className="text-[11px] text-[#9BB5DB]">{b.roomTitle}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-white">{b.customerName}</div>
                        <div className="text-[11px] text-[#9BB5DB]">Host: {b.ownerName}</div>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-[#D5E6FF]">
                        <div>
                          {b.checkIn} → {b.checkOut}
                        </div>
                        <div className="text-[#9BB5DB]">
                          {b.nights} {b.billingUnit}(s) · {b.quantity} unit(s) · {b.guests} guest(s)
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div className="font-bold text-white">{formatINR(b.totalAmount)}</div>
                        <div className="text-[11px] text-[#9BB5DB]">
                          Pay: <span className="capitalize">{b.paymentStatus}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 capitalize">
                          {b.bookingStatus.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleInspect(b.id)}
                            className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-white hover:border-cyan-400/50"
                            title="Inspect booking"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canExpire && (
                            <button
                              type="button"
                              onClick={() => {
                                setInterveneModal({ booking: b, action: 'expire' });
                                setReason('');
                              }}
                              className="rounded-lg border border-amber-400/40 bg-amber-500/15 p-1.5 text-amber-200"
                              title="Release stale hold"
                            >
                              <Clock className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canComplete && (
                            <button
                              type="button"
                              onClick={() => {
                                setInterveneModal({ booking: b, action: 'complete' });
                                setReason('');
                              }}
                              className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 p-1.5 text-emerald-200"
                              title="Mark stay completed"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setInterveneModal({ booking: b, action: 'cancel' });
                                setReason('');
                              }}
                              className="rounded-lg border border-rose-400/40 bg-rose-500/15 p-1.5 text-rose-200"
                              title="Admin cancel & release inventory"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} bookings)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {interveneModal && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleIntervene}
            className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white capitalize">
                Admin Intervention: {interveneModal.action} Booking
              </h3>
              <button
                type="button"
                onClick={() => setInterveneModal(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#B9C9E5]">
              Booking <strong className="text-cyan-300">{interveneModal.booking.referenceCode}</strong>{' '}
              at {interveneModal.booking.propertyName}. Cancelling or expiring releases active room
              inventory holds safely inside a database transaction.
            </p>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Required audit reason (min 5 characters)..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInterveneModal(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white"
              >
                {submitting ? 'Applying...' : 'Confirm Intervention'}
              </button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  {detail.booking.propertyName} ({detail.booking.referenceCode})
                </h3>
                <p className="text-xs text-[#9BB5DB]">
                  Guest: {detail.booking.customerName} ({detail.booking.customerEmail}) · Host:{' '}
                  {detail.booking.ownerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#9BB5DB]">Room &amp; Dates</span>
                <span className="text-white">
                  {detail.booking.roomTitle} · {detail.booking.checkIn} → {detail.booking.checkOut}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9BB5DB]">Subtotal / Service Fee / GST</span>
                <span className="text-white tabular-nums">
                  {formatINR(detail.booking.subtotal)} + {formatINR(detail.booking.serviceFee)} +{' '}
                  {formatINR(detail.booking.gstAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9BB5DB]">Refundable Security Deposit</span>
                <span className="text-white tabular-nums">
                  {formatINR(detail.booking.depositAmount)}
                </span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5 font-bold">
                <span className="text-cyan-200">Total Amount</span>
                <span className="text-cyan-300 tabular-nums">
                  {formatINR(detail.booking.totalAmount)}
                </span>
              </div>
            </div>

            {detail.payments.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-white">Payment Records</div>
                {detail.payments.map((p) => (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-[#03102B]/70 p-3 text-xs flex justify-between">
                    <div>
                      <div className="text-white font-semibold">{p.transactionReference || p.id}</div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {p.paymentMethod} · {p.paymentStatus} · Refund: {p.refundStatus}
                      </div>
                    </div>
                    <div className="font-bold text-emerald-300 tabular-nums">
                      {formatINR(p.amount)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
