import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from 'lucide-react';
import type {
  BookingRecord,
  Property,
  RoomInventory,
  UserProfile,
} from '../types/stayfinder';
import { apiRequest, formatINR } from '../lib/api';
import { trackAnalyticsEvent } from '../lib/analytics';
import { validateFullNameInput, validateOptionalPhoneInput } from '../lib/validation';

interface QuotePreview {
  baseAmount: number;
  serviceFee: number;
  gstAmount: number;
  depositAmount: number;
  totalAmount: number;
  durationUnits: number;
}

interface BookingModalProps {
  open: boolean;
  property: Property | null;
  room: RoomInventory | null;
  checkIn: string;
  checkOut: string;
  guests: number;
  stayUnits: number;
  quantity?: number;
  quote?: QuotePreview | null;
  user: UserProfile | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onBookingCompleted: (booking: BookingRecord) => void;
  onViewBookings: () => void;
}

export function BookingModal({
  open,
  property,
  room,
  checkIn,
  checkOut,
  guests,
  stayUnits,
  quantity = 1,
  quote,
  user,
  onClose,
  onRequireAuth,
  onBookingCompleted,
  onViewBookings,
}: BookingModalProps) {
  const [guestName, setGuestName] = useState(user?.name || '');
  const [guestPhone, setGuestPhone] = useState(user?.phone || '');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<BookingRecord | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('UPI (GPay / PhonePe)');
  const [paying, setPaying] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    if (user) {
      setGuestName(user.name);
      setGuestPhone(user.phone);
    }
  }, [user]);

  useEffect(() => {
    if (!open) {
      setCreatedBooking(null);
      setError(null);
      setIdempotencyKey(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      );
    }
  }, [open]);

  useEffect(() => {
    if (!createdBooking?.holdExpiresAt || createdBooking.status !== 'payment_pending') {
      return;
    }
    const update = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(createdBooking.holdExpiresAt!).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(diff);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [createdBooking]);

  if (!open || !property || !room) return null;

  const durationUnits = quote ? quote.durationUnits : stayUnits;
  const baseAmount = quote ? quote.baseAmount : room.price * durationUnits * quantity;
  const serviceFee = quote ? quote.serviceFee : Math.round(baseAmount * 0.03);
  const gstAmount = quote ? quote.gstAmount : Math.round(serviceFee * 0.18);
  const depositAmount =
    quote
      ? quote.depositAmount
      : room.billingUnit === 'month'
        ? property.securityDeposit * quantity
        : 0;
  const totalAmount = quote
    ? quote.totalAmount
    : baseAmount + serviceFee + gstAmount + depositAmount;

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    const nameErr = validateFullNameInput(guestName);
    if (nameErr) {
      setError(nameErr);
      return;
    }
    const phoneErr = validateOptionalPhoneInput(guestPhone);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ booking: BookingRecord }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: property.id,
          roomId: room.id,
          checkIn,
          checkOut,
          guests,
          quantity,
          notes,
        }),
      });
      setCreatedBooking(res.booking);
      setIdempotencyKey(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `pay-${res.booking.id}-${Date.now()}`
      );
      trackAnalyticsEvent({
        eventName: 'booking_created',
        area: property.area,
        category: property.category,
        propertyId: property.id,
        metadata: {
          bookingMode: property.bookingMode,
          status: res.booking.status,
          quantity,
        },
      });
      onBookingCompleted(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayNow = async () => {
    if (!createdBooking || paying) return;
    setError(null);
    setPaying(true);
    try {
      const res = await apiRequest<{ booking: BookingRecord }>(
        `/api/bookings/${createdBooking.id}/pay`,
        {
          method: 'POST',
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ paymentMethod }),
        }
      );
      setCreatedBooking(res.booking);
      trackAnalyticsEvent({
        eventName: 'payment_completed',
        area: property.area,
        category: property.category,
        propertyId: property.id,
        metadata: {
          paymentMethod,
        },
      });
      onBookingCompleted(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment verification failed.');
    } finally {
      setPaying(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const isAwaitingOwner =
    createdBooking?.status === 'pending' || createdBooking?.status === 'awaiting_owner';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-lg rounded-3xl sf-glass-glow p-6 my-8">
        <button
          type="button"
          aria-label="Close booking dialog"
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        {/* STEP 1: GUEST DETAILS & REVIEW */}
        {!createdBooking && (
          <form onSubmit={handleSubmitBooking} className="space-y-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-cyan-300 font-semibold">
                {property.bookingMode === 'instant' ? (
                  <>
                    <Zap className="h-3.5 w-3.5" />
                    <span>Instant Hold &amp; Payment Flow</span>
                  </>
                ) : (
                  <>
                    <Clock className="h-3.5 w-3.5 text-amber-300" />
                    <span>Owner-Approved Request Flow</span>
                  </>
                )}
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-white">
                {property.name}
              </h3>
              <p className="text-xs text-[#9BB5DB]">
                {room.title} · {checkIn} to {checkOut} · {guests} {guests === 1 ? 'Guest' : 'Guests'} ·{' '}
                {quantity} {quantity === 1 ? 'Unit' : 'Units'}
              </p>
            </div>

            {!user && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center justify-between gap-2">
                <span>Please sign in to hold inventory and track your booking.</span>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="rounded-xl bg-amber-400/20 px-3 py-1.5 font-semibold text-white shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Guest Full Name</span>
                <input
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-sm text-white focus:border-cyan-300 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Contact Phone</span>
                <input
                  type="tel"
                  required
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-sm text-white focus:border-cyan-300 focus:outline-none"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Arrival / Preference Notes (Optional)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Late evening arrival around 8 PM"
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-sm text-white focus:border-cyan-300 focus:outline-none"
              />
            </label>

            <div className="rounded-2xl border border-white/10 bg-[#03102B]/80 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-[#B9C9E5]">
                <span>
                  Stay Charges ({durationUnits} {room.billingUnit}
                  {durationUnits > 1 ? 's' : ''} × {quantity} {quantity > 1 ? 'units' : 'unit'})
                </span>
                <span className="tabular-nums text-white">{formatINR(baseAmount)}</span>
              </div>
              <div className="flex justify-between text-[#B9C9E5]">
                <span>Service Fee (3%) &amp; GST (18%)</span>
                <span className="tabular-nums text-white">
                  {formatINR(serviceFee + gstAmount)}
                </span>
              </div>
              {depositAmount > 0 && (
                <div className="flex justify-between text-[#B9C9E5]">
                  <span>Refundable Security Deposit</span>
                  <span className="tabular-nums text-white">{formatINR(depositAmount)}</span>
                </div>
              )}
              <div className="border-t border-white/10 pt-2 flex justify-between text-sm font-bold text-white">
                <span>Total Payable (INR)</span>
                <span className="tabular-nums text-[#00D9FF]">{formatINR(totalAmount)}</span>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full sf-cta-gradient rounded-2xl py-3.5 text-sm font-semibold text-white"
            >
              {submitting
                ? 'Submitting...'
                : property.bookingMode === 'instant'
                  ? 'Create 15-Min Hold & Proceed to Pay'
                  : 'Submit Booking Request'}
            </button>
          </form>
        )}

        {/* STEP 2A: PAYMENT PENDING (INSTANT HOLD) */}
        {createdBooking && createdBooking.status === 'payment_pending' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-cyan-300">
                  Inventory Hold Active · {createdBooking.referenceCode}
                </div>
                <h3 className="font-display text-xl font-bold text-white">
                  Complete Payment to Confirm
                </h3>
              </div>
              <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 font-mono text-xs font-bold text-amber-200 tabular-nums">
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')} left
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#03102B]/80 p-4 flex items-center justify-between">
              <div className="text-xs text-[#B9C9E5]">Amount Due</div>
              <div className="font-display text-2xl font-bold text-[#00D9FF] tabular-nums">
                {formatINR(createdBooking.totalAmount)}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#A6BFE4]">Select Payment Method</div>
              {[
                { label: 'UPI (GPay / PhonePe)', icon: Smartphone },
                { label: 'Credit / Debit Card', icon: CreditCard },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => setPaymentMethod(m.label)}
                    className={`w-full flex items-center gap-3 rounded-xl border px-3.5 py-3 text-xs font-semibold transition-colors ${
                      paymentMethod === m.label
                        ? 'border-[#00D9FF] bg-cyan-500/15 text-white'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4 text-cyan-300" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={paying || secondsLeft === 0}
              onClick={handlePayNow}
              className="w-full sf-cta-gradient rounded-2xl py-3.5 text-sm font-semibold text-white flex items-center justify-center gap-2"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>
                {paying
                  ? 'Verifying Payment...'
                  : `Verify & Pay ${formatINR(createdBooking.totalAmount)}`}
              </span>
            </button>
          </div>
        )}

        {/* STEP 2B: AWAITING OWNER APPROVAL */}
        {createdBooking && isAwaitingOwner && (
          <div className="text-center space-y-4 py-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15 text-amber-300">
              <Clock className="h-7 w-7" />
            </div>
            <div>
              <div className="font-mono text-xs text-cyan-300">
                Reference: {createdBooking.referenceCode}
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-white">
                Awaiting Owner Response
              </h3>
              <p className="mt-1.5 text-xs text-[#B9C9E5] leading-relaxed">
                Your booking request for {createdBooking.propertyName} has been sent to the host.
                Once accepted, you will receive a notification to complete payment.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-white"
              >
                Continue Exploring
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewBookings();
                }}
                className="flex-1 sf-cta-gradient rounded-xl py-2.5 text-xs font-semibold text-white"
              >
                Track in My Bookings
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: BACKEND CONFIRMED */}
        {createdBooking && createdBooking.status === 'confirmed' && (
          <div className="text-center space-y-4 py-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/15 text-emerald-300">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <div className="font-mono text-xs text-emerald-300">
                Confirmed · {createdBooking.referenceCode} · Receipt{' '}
                {createdBooking.receipt?.receiptNumber || createdBooking.paymentId}
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-white">
                Stay Confirmed in Visakhapatnam
              </h3>
              <p className="mt-1.5 text-xs text-[#B9C9E5]">
                {createdBooking.propertyName} ({createdBooking.roomTitle}) · Paid{' '}
                <strong className="text-white tabular-nums">
                  {formatINR(createdBooking.totalAmount)}
                </strong>{' '}
                via {createdBooking.paymentMethod}.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-white"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewBookings();
                }}
                className="flex-1 sf-cta-gradient rounded-xl py-2.5 text-xs font-semibold text-white"
              >
                View Receipt &amp; Pass
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
