import { useEffect, useState } from 'react';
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
import { apiRequest, formatINR } from '../lib/api';
import {
  fetchPropertyDetailsFromFirestore,
  isFirebaseSessionActive,
  sendMessageInFirestore,
  submitReviewInFirestore,
} from '../lib/firestoreDb';

interface PropertyDetailsViewProps {
  property: Property;
  user: UserProfile | null;
  isFavorite: boolean;
  initialCheckIn: string;
  initialCheckOut: string;
  initialGuests: number;
  onBack: () => void;
  onToggleFavorite: (id: string) => void;
  onShare: (p: Property) => void;
  onStartBooking: (
    property: Property,
    room: RoomInventory,
    checkIn: string,
    checkOut: string,
    guests: number,
    stayUnits: number
  ) => void;
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onNotifyToast: (msg: string) => void;
}

export function PropertyDetailsView({
  property,
  user,
  isFavorite,
  initialCheckIn,
  initialCheckOut,
  initialGuests,
  onBack,
  onToggleFavorite,
  onShare,
  onStartBooking,
  onOpenAuth,
  onNotifyToast,
}: PropertyDetailsViewProps) {
  const [activeImage, setActiveImage] = useState(0);
  const [reviews, setReviews] = useState<PropertyReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState(property.rooms[0]?.id || '');
  const [checkIn, setCheckIn] = useState(
    initialCheckIn || new Date(Date.now() + 86400000).toISOString().split('T')[0]
  );
  const [checkOut, setCheckOut] = useState(
    initialCheckOut ||
      new Date(
        Date.now() + (property.billingUnit === 'month' ? 31 : 4) * 86400000
      )
        .toISOString()
        .split('T')[0]
  );
  const [guests, setGuests] = useState(Math.min(initialGuests || 1, property.maxGuests));
  const [stayUnits, setStayUnits] = useState(1);

  // Messaging owner
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Review submission
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    let active = true;
    setActiveImage(0);
    setSelectedRoomId(property.rooms[0]?.id || '');
    setLoadingReviews(true);

    (async () => {
      try {
        const fsDetails = await fetchPropertyDetailsFromFirestore(property.id);
        if (fsDetails && active) {
          setReviews(fsDetails.reviews);
          return;
        }
        const res = await apiRequest<{ property: Property; reviews: PropertyReview[] }>(
          `/api/properties/${property.id}`
        );
        if (active) setReviews(res.reviews);
      } catch {
        if (active) setReviews([]);
      } finally {
        if (active) setLoadingReviews(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [property.id, property.rooms]);

  const selectedRoom =
    property.rooms.find((r) => r.id === selectedRoomId) || property.rooms[0];

  const basePrice = (selectedRoom?.price || property.price) * stayUnits;
  const serviceFee = Math.round(basePrice * 0.03);
  const deposit = property.billingUnit === 'month' ? property.securityDeposit : 0;

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth('customer');
      return;
    }
    if (!messageText.trim()) return;
    setSendingMsg(true);
    try {
      if (isFirebaseSessionActive()) {
        await sendMessageInFirestore({
          sender: user,
          propertyId: property.id,
          ownerId: property.ownerId,
          customerId: user.id,
          text: messageText.trim(),
        });
      } else {
        await apiRequest('/api/messages', {
          method: 'POST',
          body: JSON.stringify({
            propertyId: property.id,
            text: messageText.trim(),
          }),
        });
      }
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
    if (!user) {
      onOpenAuth('customer');
      return;
    }
    setSubmittingReview(true);
    try {
      if (isFirebaseSessionActive()) {
        const review = await submitReviewInFirestore({
          user,
          property,
          rating: reviewRating,
          comment: reviewComment,
        });
        setReviews((prev) => [review, ...prev]);
      } else {
        const res = await apiRequest<{ review: PropertyReview }>(
          `/api/properties/${property.id}/reviews`,
          {
            method: 'POST',
            body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
          }
        );
        setReviews((prev) => [res.review, ...prev]);
      }
      setReviewComment('');
      onNotifyToast('Thank you! Your verified stay review has been published.');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Could not post review.');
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
                const soldOut = room.availableUnits <= 0;
                return (
                  <button
                    key={room.id}
                    type="button"
                    disabled={soldOut}
                    onClick={() => {
                      setSelectedRoomId(room.id);
                      setGuests((g) => Math.min(g, room.maxGuests));
                    }}
                    className={`w-full text-left rounded-2xl border p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      soldOut
                        ? 'border-white/10 bg-white/5 opacity-50 cursor-not-allowed'
                        : isSelected
                          ? 'border-[#00D9FF] bg-cyan-500/15 shadow-[0_0_20px_rgba(0,217,255,0.2)]'
                          : 'border-white/15 bg-[#03102B]/60 hover:border-cyan-400/50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-base font-bold text-white">
                          {room.title}
                        </span>
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300">
                            <Check className="h-3.5 w-3.5" /> Selected
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-[#9BB5DB]">
                        {room.occupancyLabel} ·{' '}
                        <span className="text-emerald-300 tabular-nums">
                          {room.availableUnits} of {room.totalUnits} available
                        </span>
                      </div>
                      <div className="mt-2 text-[11px] text-[#B9C9E5]">
                        {room.highlights.join(' · ')}
                      </div>
                    </div>
                    <div className="sm:text-right shrink-0">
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
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {property.amenities.map((a) => (
                  <li key={a} className="flex items-center gap-2 text-xs text-[#D0DDF5]">
                    <Check className="h-3.5 w-3.5 text-[#00D9FF] shrink-0" />
                    <span>{a}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="sf-glass rounded-3xl p-6">
              <h2 className="font-display text-base font-bold text-white mb-3">
                House Rules &amp; Policies
              </h2>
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

            {loadingReviews ? (
              <div className="h-20 rounded-2xl bg-white/5 animate-pulse" />
            ) : reviews.length === 0 ? (
              <p className="text-xs text-[#9BB5DB]">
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
                        <span className="ml-2 text-[11px] font-normal text-emerald-300">
                          · Verified Stay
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
                Leave a review (requires confirmed stay)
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
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share your stay experience..."
                  className="flex-1 rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                >
                  {submittingReview ? 'Posting...' : 'Post Review'}
                </button>
              </div>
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
                  /{property.billingUnit}
                </span>
              </div>
              <div className="text-[11px] text-cyan-300 mt-0.5">
                {selectedRoom?.title}
              </div>
            </div>
            <div className="text-xs font-semibold text-emerald-300 tabular-nums">
              {selectedRoom?.availableUnits || 0} left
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
                onChange={(e) => setCheckIn(e.target.value)}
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
                min={checkIn}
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
                value={guests}
                onChange={(e) => setGuests(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              >
                {Array.from({ length: selectedRoom?.maxGuests || property.maxGuests }, (_, i) => i + 1).map(
                  (num) => (
                    <option key={num} value={num}>
                      {num} {num === 1 ? 'Guest' : 'Guests'}
                    </option>
                  )
                )}
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] text-[#A2BBE0]">
                Duration ({property.billingUnit === 'month' ? 'Months' : 'Nights'})
              </span>
              <select
                value={stayUnits}
                onChange={(e) => setStayUnits(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              >
                {[1, 2, 3, 4, 5, 6].map((u) => (
                  <option key={u} value={u}>
                    {u} {property.billingUnit === 'month' ? (u === 1 ? 'Month' : 'Months') : u === 1 ? 'Night' : 'Nights'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Transparent Price Breakdown */}
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5 space-y-2 text-xs">
            <div className="flex justify-between text-[#B9C9E5]">
              <span>
                {formatINR(selectedRoom?.price || property.price)} × {stayUnits}{' '}
                {property.billingUnit}
              </span>
              <span className="tabular-nums text-white">{formatINR(basePrice)}</span>
            </div>
            <div className="flex justify-between text-[#B9C9E5]">
              <span>Platform &amp; Verification Fee (3%)</span>
              <span className="tabular-nums text-white">{formatINR(serviceFee)}</span>
            </div>
            {deposit > 0 && (
              <div className="flex justify-between text-[#B9C9E5]">
                <span>Refundable Security Deposit</span>
                <span className="tabular-nums text-white">{formatINR(deposit)}</span>
              </div>
            )}
            <div className="border-t border-white/10 pt-2 flex justify-between font-bold text-white">
              <span>Estimated Total</span>
              <span className="tabular-nums text-cyan-300">
                {formatINR(basePrice + serviceFee + Math.round(serviceFee * 0.18) + deposit)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!selectedRoom || selectedRoom.availableUnits <= 0}
            onClick={() => {
              if (!selectedRoom) return;
              onStartBooking(property, selectedRoom, checkIn, checkOut, guests, stayUnits);
            }}
            className="w-full sf-cta-gradient rounded-2xl py-3.5 text-sm font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {property.bookingMode === 'instant'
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
