import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  MapPin,
  MessageSquare,
  Share2,
  ShieldCheck,
  Star,
  Users,
  Zap,
} from 'lucide-react';
import type {
  Property,
  PropertyReview,
  RoomInventory,
  UserProfile,
} from '../types/stayfinder';
import { apiRequest, formatINR, formatShortDate } from '../lib/api';

interface QuoteSummary {
  billingUnit: 'night' | 'month';
  nights: number;
  durationUnits: number;
  quantity: number;
  guests: number;
  unitPrice: number;
  originalUnitPrice: number;
  discountPerUnit: number;
  baseAmount: number;
  serviceFee: number;
  gstAmount: number;
  depositAmount: number;
  totalAmount: number;
  availableUnits: number;
  isAvailableForDates: boolean;
}

interface PropertyDetailsViewProps {
  property: Property;
  user: UserProfile | null;
  isFavorite: boolean;
  initialCheckIn: string;
  initialCheckOut: string;
  initialGuests: number;
  initialQuantity?: number;
  onBack: () => void;
  onToggleFavorite: (id: string) => void;
  onShare: (p: Property) => void;
  onStartBooking: (
    property: Property,
    room: RoomInventory,
    checkIn: string,
    checkOut: string,
    guests: number,
    stayUnits: number,
    quantity: number,
    quote: QuoteSummary | null
  ) => void;
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onNotifyToast: (msg: string) => void;
}

function addDaysIso(baseDate: string, days: number): string {
  const ms = Date.parse(`${baseDate}T00:00:00Z`);
  if (Number.isNaN(ms)) {
    return new Date(Date.now() + days * 86400000).toISOString().split('T')[0];
  }
  return new Date(ms + days * 86400000).toISOString().split('T')[0];
}

export function PropertyDetailsView({
  property: initialProperty,
  user,
  isFavorite,
  initialCheckIn,
  initialCheckOut,
  initialGuests,
  initialQuantity = 1,
  onBack,
  onToggleFavorite,
  onShare,
  onStartBooking,
  onOpenAuth,
  onNotifyToast,
}: PropertyDetailsViewProps) {
  const [property, setProperty] = useState<Property>(initialProperty);
  const [activeImage, setActiveImage] = useState(0);
  const [reviews, setReviews] = useState<PropertyReview[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  const defaultCheckIn = useMemo(
    () => initialCheckIn || new Date(Date.now() + 86400000).toISOString().split('T')[0],
    [initialCheckIn]
  );
  const defaultCheckOut = useMemo(
    () =>
      initialCheckOut ||
      addDaysIso(defaultCheckIn, initialProperty.billingUnit === 'month' ? 30 : 3),
    [initialCheckOut, defaultCheckIn, initialProperty.billingUnit]
  );

  const [selectedRoomId, setSelectedRoomId] = useState(initialProperty.rooms[0]?.id || '');
  const [checkIn, setCheckIn] = useState(defaultCheckIn);
  const [checkOut, setCheckOut] = useState(defaultCheckOut);
  const [guests, setGuests] = useState(
    Math.min(Math.max(1, initialGuests || 1), Math.max(1, initialProperty.maxGuests))
  );
  const [quantity, setQuantity] = useState(Math.max(1, initialQuantity || 1));

  // Authoritative server availability & quote
  const [quote, setQuote] = useState<QuoteSummary | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Messaging owner
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Review submission
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadPropertyDetails = async (targetId: string, inDate?: string, outDate?: string) => {
    setLoadingDetails(true);
    setDetailsError(null);
    try {
      const qs = new URLSearchParams();
      if (inDate && outDate && outDate > inDate) {
        qs.set('checkIn', inDate);
        qs.set('checkOut', outDate);
      }
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const res = await apiRequest<{ property: Property; reviews: PropertyReview[] }>(
        `/api/properties/${targetId}${queryStr}`
      );
      setProperty(res.property);
      setReviews(res.reviews);
      setSelectedRoomId((prev) =>
        res.property.rooms.some((r) => r.id === prev) ? prev : res.property.rooms[0]?.id || ''
      );
    } catch (err) {
      setDetailsError(
        err instanceof Error ? err.message : 'Unable to load property details from Supabase.'
      );
    } finally {
      setLoadingDetails(false);
    }
  };

  useEffect(() => {
    setProperty(initialProperty);
    setActiveImage(0);
    setSelectedRoomId(initialProperty.rooms[0]?.id || '');
    void loadPropertyDetails(initialProperty.id, checkIn, checkOut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProperty.id]);

  const selectedRoom =
    property.rooms.find((r) => r.id === selectedRoomId) || property.rooms[0];

  // Fetch authoritative server quote & availability whenever dates/room/guests/quantity change
  useEffect(() => {
    if (!selectedRoom || !checkIn || !checkOut) return;
    if (checkOut <= checkIn) {
      setQuote(null);
      setQuoteError('Check-out date must be after check-in date.');
      return;
    }

    let active = true;
    setQuoteLoading(true);
    setQuoteError(null);

    apiRequest<{ quote: QuoteSummary }>('/api/bookings/quote', {
      method: 'POST',
      body: JSON.stringify({
        propertyId: property.id,
        roomId: selectedRoom.id,
        checkIn,
        checkOut,
        guests,
        quantity,
      }),
    })
      .then((res) => {
        if (active) setQuote(res.quote);
      })
      .catch((err) => {
        if (active) {
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Unable to check availability.');
        }
      })
      .finally(() => {
        if (active) setQuoteLoading(false);
      });

    return () => {
      active = false;
    };
  }, [property.id, selectedRoom, checkIn, checkOut, guests, quantity]);

  const computedStayUnits = useMemo(() => {
    if (quote) return quote.durationUnits;
    const inMs = Date.parse(`${checkIn}T00:00:00Z`);
    const outMs = Date.parse(`${checkOut}T00:00:00Z`);
    const nights =
      !Number.isNaN(inMs) && !Number.isNaN(outMs) && outMs > inMs
        ? Math.max(1, Math.round((outMs - inMs) / 86400000))
        : 1;
    return (selectedRoom?.billingUnit || property.billingUnit) === 'month'
      ? Math.max(1, Math.round(nights / 30))
      : nights;
  }, [quote, checkIn, checkOut, selectedRoom?.billingUnit, property.billingUnit]);

  const activeBillingUnit = selectedRoom?.billingUnit || property.billingUnit;
  const fallbackBase = (selectedRoom?.price || property.price) * computedStayUnits * quantity;
  const fallbackServiceFee = Math.round(fallbackBase * 0.03);
  const fallbackGst = Math.round(fallbackServiceFee * 0.18);
  const fallbackDeposit =
    activeBillingUnit === 'month' ? property.securityDeposit * quantity : 0;

  const displayBase = quote ? quote.baseAmount : fallbackBase;
  const displayServiceFee = quote ? quote.serviceFee : fallbackServiceFee;
  const displayGst = quote ? quote.gstAmount : fallbackGst;
  const displayDeposit = quote ? quote.depositAmount : fallbackDeposit;
  const displayTotal = quote
    ? quote.totalAmount
    : fallbackBase + fallbackServiceFee + fallbackGst + fallbackDeposit;
  const displayAvailableUnits = quote
    ? quote.availableUnits
    : selectedRoom?.availableUnits || 0;
  const maxGuestsAllowed = (selectedRoom?.maxGuests || property.maxGuests) * quantity;

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth('customer');
      return;
    }
    if (!messageText.trim()) return;
    setSendingMsg(true);
    try {
      await apiRequest('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: property.id,
          text: messageText.trim(),
        }),
      });
      setMessageText('');
      setMessageOpen(false);
      onNotifyToast(`Message sent to ${property.ownerName}. View replies in Account -> Messages.`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReview) return;
    if (!user) {
      onOpenAuth('customer');
      return;
    }
    const trimmed = reviewComment.trim();
    if (trimmed.length < 8) {
      setReviewError('Please write at least 8 characters describing your stay.');
      return;
    }
    setReviewError(null);
    setSubmittingReview(true);
    try {
      const res = await apiRequest<{
        review: PropertyReview;
        averageRating: number;
        reviewCount: number;
      }>(`/api/properties/${property.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: trimmed }),
      });
      setReviews((prev) => [res.review, ...prev]);
      setProperty((prev) => ({
        ...prev,
        rating: res.averageRating,
        reviewCount: res.reviewCount,
      }));
      setReviewComment('');
      onNotifyToast('Thank you! Your verified stay review has been published.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not post review.';
      setReviewError(msg);
      onNotifyToast(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 pt-4 pb-28 md:pb-14">
      {/* Top Action Bar */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-[#071A3E]/80 px-4 py-2 text-xs font-semibold text-white hover:border-cyan-300 transition-colors"
        >
          <ArrowLeft className="h-4 w-4 text-cyan-300" />
          <span>Back to Stays</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onShare(property)}
            className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-[#071A3E]/80 px-3.5 py-2 text-xs font-medium text-white hover:border-cyan-300"
          >
            <Share2 className="h-3.5 w-3.5 text-cyan-300" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(property.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-[#071A3E]/80 px-3.5 py-2 text-xs font-medium text-white hover:border-cyan-300"
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                isFavorite ? 'fill-rose-500 text-rose-500' : 'text-cyan-300'
              }`}
            />
            <span>{isFavorite ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </div>

      {detailsError && (
        <div className="mb-5 sf-glass rounded-2xl p-4 border border-rose-400/40 flex items-center justify-between gap-3">
          <span className="text-xs text-rose-200">{detailsError}</span>
          <button
            type="button"
            onClick={() => loadPropertyDetails(property.id, checkIn, checkOut)}
            className="rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {/* Large Photo Gallery */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-6">
        <div className="lg:col-span-9 relative h-[280px] sm:h-[420px] rounded-3xl overflow-hidden border border-cyan-400/30 bg-[#020D24]">
          <img
            src={property.images[activeImage] || property.images[0]}
            alt={`${property.name} photo ${activeImage + 1}`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#020D24]/80 via-transparent to-transparent" />

          {property.images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={() =>
                  setActiveImage((i) => (i - 1 + property.images.length) % property.images.length)
                }
                className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-[#03102B]/80 border border-cyan-400/40 flex items-center justify-center text-white hover:border-cyan-300"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => setActiveImage((i) => (i + 1) % property.images.length)}
                className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-[#03102B]/80 border border-cyan-400/40 flex items-center justify-center text-white hover:border-cyan-300"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-cyan-200 mb-1">
                <span>{property.category}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verified Visakhapatnam Property
                </span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                {property.name}
              </h1>
            </div>
            <div className="text-right text-xs text-[#C7D7F2] tabular-nums">
              {activeImage + 1} / {property.images.length}
            </div>
          </div>
        </div>

        {/* Thumbnails column */}
        <div className="lg:col-span-3 flex lg:flex-col gap-3 overflow-x-auto lg:overflow-visible">
          {property.images.map((img, idx) => (
            <button
              key={img + idx}
              type="button"
              onClick={() => setActiveImage(idx)}
              className={`relative flex-shrink-0 w-32 lg:w-full h-24 lg:h-[130px] rounded-2xl overflow-hidden border transition-all ${
                activeImage === idx
                  ? 'border-[#00D9FF] shadow-[0_0_20px_rgba(0,217,255,0.4)]'
                  : 'border-white/15 opacity-75 hover:opacity-100'
              }`}
            >
              <img
                src={img}
                alt={`Preview ${idx + 1}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      </div>

      {/* Main 2-column Details & Booking Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Details Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Location & Quick Meta */}
          <div className="sf-glass rounded-3xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-cyan-200">
                  <MapPin className="h-4 w-4 text-[#00D9FF]" />
                  <span>{property.address}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#B9C9E5]">
                  <span className="inline-flex items-center gap-1 font-semibold text-white tabular-nums">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {property.rating.toFixed(1)} · {reviews.length || property.reviewCount} reviews
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    {property.bookingMode === 'instant' ? (
                      <>
                        <Zap className="h-3.5 w-3.5 text-[#00D9FF]" />
                        Instant Booking (15-min hold)
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5 text-amber-300" />
                        Owner-Approved Booking
                      </>
                    )}
                  </span>
                  <span>·</span>
                  <span>Hosted by {property.ownerName}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMessageOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-full border border-cyan-400/45 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Message Host</span>
              </button>
            </div>

            {messageOpen && (
              <form
                onSubmit={handleSendMessage}
                className="mt-4 rounded-2xl border border-cyan-400/30 bg-[#03102B]/80 p-4"
              >
                <label className="text-xs font-semibold text-cyan-200">
                  Ask {property.ownerName} about availability, meals, or move-in timing
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Hi! Is this room available from next week?"
                    className="flex-1 rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg}
                    className="rounded-xl sf-cta-gradient px-4 py-2 text-xs font-semibold text-white"
                  >
                    {sendingMsg ? 'Sending...' : 'Send'}
                  </button>
                </div>
              </form>
            )}

            <p className="mt-4 text-sm leading-relaxed text-[#D0DDF5]">
              {property.description}
            </p>
          </div>

          {/* Room & Inventory Selection */}
          <div className="sf-glass rounded-3xl p-6">
            <h2 className="font-display text-lg font-bold text-white mb-4">
              Select Room or Inventory Unit
            </h2>
            <div className="space-y-3">
              {property.rooms.map((room) => {
                const isSelected = room.id === selectedRoom?.id;
                const roomAvail = isSelected && quote ? quote.availableUnits : room.availableUnits;
                const soldOut = roomAvail <= 0;
                return (
                  <button
                    key={room.id}
                    type="button"
                    disabled={soldOut}
                    onClick={() => {
                      setSelectedRoomId(room.id);
                      setGuests((g) => Math.min(g, room.maxGuests * quantity));
                    }}
                    className={`w-full text-left rounded-2xl border p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                      soldOut
                        ? 'border-white/10 bg-white/5 opacity-50 cursor-not-allowed'
                        : isSelected
                          ? 'border-[#00D9FF] bg-cyan-500/15 shadow-[0_0_20px_rgba(0,217,255,0.2)]'
                          : 'border-white/15 bg-[#03102B]/60 hover:border-cyan-400/50'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {room.images && room.images.length > 0 && (
                        <img
                          src={room.images[0]}
                          alt={room.title}
                          referrerPolicy="no-referrer"
                          className="h-16 w-20 rounded-xl object-cover shrink-0 border border-white/15"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-base font-bold text-white">
                            {room.title}
                          </span>
                          {room.roomType && (
                            <span className="text-[11px] text-cyan-200/80">· {room.roomType}</span>
                          )}
                          {isSelected && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300">
                              <Check className="h-3.5 w-3.5" /> Selected
                            </span>
                          )}
                        </div>
                        {room.description && (
                          <p className="mt-1 text-xs text-[#B9C9E5] line-clamp-2">
                            {room.description}
                          </p>
                        )}
                        <div className="mt-1 text-xs text-[#9BB5DB]">
                          {room.occupancyLabel} ·{' '}
                          <span
                            className={`tabular-nums ${
                              roomAvail > 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {roomAvail} of {room.totalUnits} available
                          </span>
                        </div>
                        <div className="mt-1.5 text-[11px] text-[#B9C9E5]">
                          {room.highlights.join(' · ')}
                        </div>
                      </div>
                    </div>
                    <div className="sm:text-right shrink-0">
                      {room.originalPrice && room.originalPrice > room.price && (
                        <div className="text-xs text-slate-400 line-through tabular-nums">
                          {formatINR(room.originalPrice)}
                        </div>
                      )}
                      <div className="font-display text-lg font-bold text-white tabular-nums">
                        {formatINR(room.price)}
                        <span className="text-xs font-normal text-[#9BB5DB]">
                          /{room.billingUnit}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amenities & Rules */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="sf-glass rounded-3xl p-6">
              <h2 className="font-display text-base font-bold text-white mb-3">
                Included Amenities
              </h2>
              {property.amenities.length === 0 ? (
                <p className="text-xs text-[#9BB5DB]">Standard property amenities included.</p>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {property.amenities.map((a) => (
                    <li key={a} className="flex items-center gap-2 text-xs text-[#D0DDF5]">
                      <Check className="h-3.5 w-3.5 text-[#00D9FF] shrink-0" />
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="sf-glass rounded-3xl p-6">
              <h2 className="font-display text-base font-bold text-white mb-3">
                House Rules &amp; Policies
              </h2>
              {property.rules.length === 0 && property.policies.length === 0 ? (
                <p className="text-xs text-[#9BB5DB]">
                  Government ID required at check-in. Standard cancellation rules apply.
                </p>
              ) : (
                <ul className="space-y-2 text-xs text-[#B9C9E5]">
                  {property.rules.map((r) => (
                    <li key={r}>• {r}</li>
                  ))}
                  {property.policies.map((p) => (
                    <li key={p} className="text-cyan-200">
                      • {p}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Location Map Card */}
          <div className="sf-glass rounded-3xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Visakhapatnam Neighborhood Location
                </h2>
                <p className="text-xs text-[#9BB5DB]">{property.address}</p>
              </div>
              <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                {property.coordinates.lat.toFixed(4)}° N, {property.coordinates.lng.toFixed(4)}° E
              </span>
            </div>
            <div className="relative h-44 rounded-2xl overflow-hidden border border-cyan-400/25 bg-[#03102B]">
              <img
                src="/src/assets/images/vizag_aerial_beach_1795456434057.jpg"
                alt="Visakhapatnam coastal map view"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-55"
              />
              <div className="absolute inset-0 bg-[#04132F]/55 flex items-center justify-center">
                <div className="sf-glass-glow rounded-2xl px-4 py-2.5 flex items-center gap-2.5">
                  <MapPin className="h-5 w-5 text-[#00D9FF]" />
                  <div>
                    <div className="text-xs font-bold text-white">{property.area}</div>
                    <div className="text-[11px] text-cyan-200">Visakhapatnam, Andhra Pradesh</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Genuine Reviews */}
          <div className="sf-glass rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold text-white">
                Verified Guest Reviews ({reviews.length})
              </h2>
              <div className="flex items-center gap-1.5 text-sm font-bold text-amber-300 tabular-nums">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                <span>{property.rating.toFixed(1)}</span>
              </div>
            </div>

            {loadingDetails ? (
              <div className="h-20 rounded-2xl bg-white/5 animate-pulse" />
            ) : reviews.length === 0 ? (
              <p className="text-xs text-[#9BB5DB] mb-4">
                No reviews published yet for this property.
              </p>
            ) : (
              <div className="space-y-3 mb-5">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl border border-white/10 bg-[#03102B]/65 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-white">
                        {rev.authorName}
                        {rev.verifiedStay && (
                          <span className="ml-2 text-[11px] font-normal text-emerald-300">
                            · Verified Stay
                          </span>
                        )}
                        <span className="ml-2 text-[11px] font-normal text-[#9BB5DB]">
                          · {formatShortDate(rev.createdAt)}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-amber-300 tabular-nums">
                        ★ {rev.rating.toFixed(1)}
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-[#C7D7F2] leading-relaxed">
                      {rev.comment}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Review Form */}
            <form
              onSubmit={handleSubmitReview}
              className="border-t border-white/10 pt-4 space-y-3"
            >
              <div className="text-xs font-semibold text-cyan-200">
                Leave a review (requires confirmed or completed stay)
              </div>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className="p-1"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        star <= reviewRating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-500'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => {
                    setReviewComment(e.target.value);
                    if (reviewError) setReviewError(null);
                  }}
                  aria-invalid={Boolean(reviewError)}
                  placeholder="Share your stay experience (min 8 characters)..."
                  className="flex-1 rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-60"
                >
                  {submittingReview ? 'Posting...' : 'Post Review'}
                </button>
              </div>
              {reviewError && (
                <p role="alert" className="text-xs text-rose-300">
                  {reviewError}
                </p>
              )}
              {user && !user.emailVerified && (
                <p className="text-[11px] text-amber-200/90">
                  Verify your email in Profile &rarr; Account Security before publishing reviews.
                </p>
              )}
            </form>
          </div>
        </div>

        {/* Right Persistent Booking Action Panel */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 sf-glass-glow rounded-3xl p-6 space-y-4">
          <div className="flex items-baseline justify-between border-b border-white/10 pb-3">
            <div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {formatINR(selectedRoom?.price || property.price)}
                <span className="text-xs font-normal text-[#9BB5DB]">
                  /{activeBillingUnit}
                </span>
              </div>
              <div className="text-[11px] text-cyan-300 mt-0.5">
                {selectedRoom?.title}
              </div>
            </div>
            <div
              className={`text-xs font-semibold tabular-nums ${
                displayAvailableUnits > 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {quoteLoading ? 'Checking...' : `${displayAvailableUnits} left for dates`}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] text-[#A2BBE0] flex items-center gap-1">
                <Calendar className="h-3 w-3 text-cyan-300" /> Check-in
              </span>
              <input
                type="date"
                value={checkIn}
                min={new Date().toISOString().split('T')[0]}
                onChange={(e) => {
                  const nextIn = e.target.value;
                  setCheckIn(nextIn);
                  if (checkOut && nextIn && checkOut <= nextIn) {
                    setCheckOut(addDaysIso(nextIn, activeBillingUnit === 'month' ? 30 : 1));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[#A2BBE0] flex items-center gap-1">
                <Calendar className="h-3 w-3 text-cyan-300" /> Check-out
              </span>
              <input
                type="date"
                value={checkOut}
                min={addDaysIso(checkIn, 1)}
                onChange={(e) => setCheckOut(e.target.value)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] text-[#A2BBE0] flex items-center gap-1">
                <Users className="h-3 w-3 text-cyan-300" /> Guests
              </span>
              <select
                value={Math.min(guests, maxGuestsAllowed)}
                onChange={(e) => setGuests(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              >
                {Array.from({ length: Math.max(1, maxGuestsAllowed) }, (_, i) => i + 1).map(
                  (num) => (
                    <option key={num} value={num}>
                      {num} {num === 1 ? 'Guest' : 'Guests'}
                    </option>
                  )
                )}
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] text-[#A2BBE0]">Rooms / Units</span>
              <select
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              >
                {Array.from(
                  { length: Math.max(1, selectedRoom?.totalUnits || 1) },
                  (_, i) => i + 1
                ).map((u) => (
                  <option key={u} value={u}>
                    {u} {u === 1 ? 'Unit' : 'Units'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {quoteError && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {quoteError}
            </div>
          )}

          {/* Transparent Server-Calculated Price Breakdown */}
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5 space-y-2 text-xs">
            <div className="flex justify-between text-[#B9C9E5]">
              <span>
                {formatINR(selectedRoom?.price || property.price)} × {computedStayUnits}{' '}
                {activeBillingUnit}
                {computedStayUnits > 1 ? 's' : ''} × {quantity} {quantity > 1 ? 'units' : 'unit'}
              </span>
              <span className="tabular-nums text-white">{formatINR(displayBase)}</span>
            </div>
            {quote && quote.discountPerUnit > 0 && (
              <div className="flex justify-between text-emerald-300">
                <span>Room Discount Applied</span>
                <span className="tabular-nums">
                  −{formatINR(quote.discountPerUnit * quote.durationUnits * quote.quantity)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#B9C9E5]">
              <span>Platform &amp; Verification Fee (3%)</span>
              <span className="tabular-nums text-white">{formatINR(displayServiceFee)}</span>
            </div>
            <div className="flex justify-between text-[#B9C9E5]">
              <span>GST on Service Fee (18%)</span>
              <span className="tabular-nums text-white">{formatINR(displayGst)}</span>
            </div>
            {displayDeposit > 0 && (
              <div className="flex justify-between text-[#B9C9E5]">
                <span>Refundable Security Deposit</span>
                <span className="tabular-nums text-white">{formatINR(displayDeposit)}</span>
              </div>
            )}
            <div className="border-t border-white/10 pt-2 flex justify-between font-bold text-white">
              <span>Estimated Total</span>
              <span className="tabular-nums text-cyan-300">{formatINR(displayTotal)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={
              !selectedRoom ||
              quoteLoading ||
              Boolean(quoteError) ||
              (quote ? !quote.isAvailableForDates : displayAvailableUnits < quantity)
            }
            onClick={() => {
              if (!selectedRoom) return;
              onStartBooking(
                property,
                selectedRoom,
                checkIn,
                checkOut,
                Math.min(guests, maxGuestsAllowed),
                computedStayUnits,
                quantity,
                quote
              );
            }}
            className="w-full sf-cta-gradient rounded-2xl py-3.5 text-sm font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {displayAvailableUnits < quantity
              ? 'Not Enough Units for Selected Dates'
              : property.bookingMode === 'instant'
                ? 'Hold & Book Instantly'
                : 'Request Owner Approval'}
          </button>

          <p className="text-[11px] text-center text-[#9BB5DB]">
            {property.bookingMode === 'instant'
              ? 'Creates a 15-minute inventory hold before payment confirmation.'
              : 'No payment charged until the host approves your request.'}
          </p>
        </aside>
      </div>
    </div>
  );
}
