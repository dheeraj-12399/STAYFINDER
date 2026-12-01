import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Mail,
  MessageSquare,
  Phone,
  Search,
  User,
  X,
} from 'lucide-react';
import { formatINR, formatShortDate } from '../../lib/api';
import type { BookingRecord } from '../../types/stayfinder';
import { OwnerConfirmDialog, getOwnerBookingStatusBadge } from './ownerStatusHelpers';

export type OwnerBookingFilter =
  | 'all'
  | 'pending'
  | 'confirmed'
  | 'upcoming'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

interface OwnerBookingsPanelProps {
  bookings: BookingRecord[];
  activeFilter: OwnerBookingFilter;
  loading: boolean;
  onChangeFilter: (filter: OwnerBookingFilter) => void;
  onDecideBooking: (
    bookingId: string,
    decision: 'accept' | 'reject',
    reason?: string
  ) => Promise<void>;
  onCancelBooking: (bookingId: string, reason?: string) => Promise<void>;
  onMessageGuest: (booking: BookingRecord) => void;
}

const FILTER_OPTIONS: Array<{ id: OwnerBookingFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function OwnerBookingsPanel({
  bookings,
  activeFilter,
  loading,
  onChangeFilter,
  onDecideBooking,
  onCancelBooking,
  onMessageGuest,
}: OwnerBookingsPanelProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasonModal, setReasonModal] = useState<{
    mode: 'reject' | 'cancel';
    booking: BookingRecord;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');

  const filteredBookings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return bookings;
    return bookings.filter(
      (b) =>
        b.referenceCode.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.customerEmail.toLowerCase().includes(q) ||
        b.propertyName.toLowerCase().includes(q) ||
        b.roomTitle.toLowerCase().includes(q)
    );
  }, [bookings, searchTerm]);

  const handleAccept = async (booking: BookingRecord) => {
    setBusyId(booking.id);
    try {
      await onDecideBooking(booking.id, 'accept');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReasonAction = async () => {
    if (!reasonModal) return;
    setBusyId(reasonModal.booking.id);
    try {
      if (reasonModal.mode === 'reject') {
        await onDecideBooking(
          reasonModal.booking.id,
          'reject',
          reasonText.trim() || undefined
        );
      } else {
        await onCancelBooking(reasonModal.booking.id, reasonText.trim() || undefined);
      }
      setReasonModal(null);
      setReasonText('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="sf-glass rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onChangeFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeFilter === f.id
                    ? 'sf-cta-gradient text-white'
                    : 'border border-white/15 bg-white/5 text-[#B9C9E5] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search ref, guest, or property..."
              className="w-full rounded-xl border border-cyan-400/30 bg-[#03102B] pl-8 pr-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        {loading && bookings.length === 0 ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-28 rounded-2xl bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/65 p-10 text-center space-y-1.5">
            <div className="text-sm font-semibold text-white">No bookings match this filter</div>
            <p className="text-xs text-[#9BB5DB]">
              Guest reservation requests, payment-pending holds, and confirmed stays appear here in
              real time.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredBookings.map((b) => {
              const badge = getOwnerBookingStatusBadge(b.status);
              const awaitingApproval =
                b.status === 'pending' ||
                b.status === 'awaiting_owner' ||
                b.status === 'requested';
              const canHostCancel =
                b.status === 'payment_pending' || b.status === 'confirmed';
              const isBusy = busyId === b.id;

              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-white/15 bg-[#03102B]/80 p-4 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-cyan-300">
                          {b.referenceCode}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.toneClass}`}
                        >
                          {badge.label}
                        </span>
                        <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-[#B9C9E5] capitalize">
                          Payment: {b.paymentStatus || 'unpaid'}
                        </span>
                        {b.holdExpiresAt && b.status === 'payment_pending' && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-200">
                            <Clock className="h-3 w-3" />
                            Hold expires{' '}
                            {new Date(b.holdExpiresAt).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>

                      <div className="font-display text-base font-bold text-white">
                        {b.propertyName} — <span className="text-cyan-200">{b.roomTitle}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#D5E6FF] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-cyan-300" />
                          {formatShortDate(b.checkIn)} → {formatShortDate(b.checkOut)} (
                          {b.stayUnits} {b.billingUnit}
                          {b.stayUnits === 1 ? '' : 's'})
                        </span>
                        <span>
                          {b.quantity || 1} unit(s) · {b.guests} guest(s)
                        </span>
                        <span className="font-bold text-[#00D9FF]">
                          Total: {formatINR(b.totalAmount)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#9BB5DB]">
                        <span className="inline-flex items-center gap-1 text-white">
                          <User className="h-3 w-3 text-cyan-300" />
                          {b.customerName}
                        </span>
                        {b.customerEmail && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {b.customerEmail}
                          </span>
                        )}
                        {b.customerPhone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {b.customerPhone}
                          </span>
                        )}
                      </div>

                      {b.notes && (
                        <div className="text-[11px] text-cyan-100/90 bg-white/5 rounded-lg px-2.5 py-1.5 border border-white/10">
                          Guest note: &ldquo;{b.notes}&rdquo;
                        </div>
                      )}
                      {b.cancellationReason && (
                        <div className="text-[11px] text-rose-200 bg-rose-500/10 rounded-lg px-2.5 py-1.5 border border-rose-400/25">
                          Reason: {b.cancellationReason}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {awaitingApproval && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAccept(b)}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{isBusy ? 'Processing...' : 'Accept & Hold'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setReasonText('');
                              setReasonModal({ mode: 'reject', booking: b });
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Decline</span>
                          </button>
                        </>
                      )}

                      {canHostCancel && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setReasonText('');
                            setReasonModal({ mode: 'cancel', booking: b });
                          }}
                          className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                        >
                          Cancel Booking
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onMessageGuest(b)}
                        className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Message Guest</span>
                      </button>
                    </div>
                  </div>

                  {/* Financial Breakdown Bar */}
                  <div className="border-t border-white/10 pt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#9BB5DB] tabular-nums">
                    <span>Base Stay: {formatINR(b.baseAmount)}</span>
                    <span>Service Fee: {formatINR(b.serviceFee)}</span>
                    <span>GST: {formatINR(b.gstAmount)}</span>
                    <span>Deposit: {formatINR(b.depositAmount)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <OwnerConfirmDialog
        open={Boolean(reasonModal)}
        title={
          reasonModal?.mode === 'reject'
            ? `Decline Request ${reasonModal.booking.referenceCode}?`
            : `Cancel Booking ${reasonModal?.booking.referenceCode}?`
        }
        description={
          reasonModal?.mode === 'reject'
            ? 'The guest will be notified immediately and no inventory hold will be created.'
            : 'Cancelling releases any reserved inventory hold immediately and notifies the guest.'
        }
        confirmLabel={reasonModal?.mode === 'reject' ? 'Decline Booking' : 'Confirm Cancellation'}
        destructive
        loading={Boolean(reasonModal && busyId === reasonModal.booking.id)}
        onConfirm={() => void handleConfirmReasonAction()}
        onCancel={() => setReasonModal(null)}
      >
        <label className="block">
          <span className="text-[11px] text-[#A6BFE4]">Reason shown to guest (optional)</span>
          <input
            type="text"
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder={
              reasonModal?.mode === 'reject'
                ? 'e.g., Scheduled room maintenance during these dates'
                : 'e.g., Property maintenance conflict'
            }
            className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
          />
        </label>
      </OwnerConfirmDialog>
    </div>
  );
}
