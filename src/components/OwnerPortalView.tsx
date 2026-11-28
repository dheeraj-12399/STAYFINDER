import { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type AccommodationCategory,
  type BookingMode,
  type BookingRecord,
  type MessageItem,
  type Property,
  type UserProfile,
  type VizagArea,
} from '../types/stayfinder';
import { apiRequest, formatINR } from '../lib/api';
import {
  createOwnerPropertyInFirestore,
  fetchOwnerDataFromFirestore,
  isFirebaseSessionActive,
  ownerBookingDecisionInFirestore,
  sendMessageInFirestore,
  toggleOwnerPropertyStatusInFirestore,
} from '../lib/firestoreDb';

interface OwnerPortalViewProps {
  user: UserProfile | null;
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onPropertyPublished: () => void;
  onNotifyToast: (msg: string) => void;
}

const IMAGE_PRESETS = [
  { label: 'Twilight Coastal Villa', url: '/src/assets/images/owner_modern_villa_1795456434263.jpg' },
  { label: 'Sea-View Apartment', url: '/src/assets/images/stay_coastal_apartment_1795456434049.jpg' },
  { label: 'Modern PG & Study Suite', url: '/src/assets/images/stay_pg_coliving_1795456433263.jpg' },
  { label: 'Boutique Hostel Lounge', url: '/src/assets/images/stay_hostel_lounge_1795456434884.jpg' },
  { label: 'Coastal Studio Loft', url: '/src/assets/images/stay_studio_loft_1795456433821.jpg' },
  { label: 'Beach Guest House', url: '/src/assets/images/stay_beach_guesthouse_1795456433614.jpg' },
];

export function OwnerPortalView({
  user,
  onOpenAuth,
  onPropertyPublished,
  onNotifyToast,
}: OwnerPortalViewProps) {
  const [ownerProperties, setOwnerProperties] = useState<Property[]>([]);
  const [ownerBookings, setOwnerBookings] = useState<BookingRecord[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);

  // New property form
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [area, setArea] = useState<VizagArea>('Beach Road');
  const [category, setCategory] = useState<AccommodationCategory>('Apartments');
  const [address, setAddress] = useState('');
  const [price, setPrice] = useState(18000);
  const [billingUnit, setBillingUnit] = useState<'month' | 'night'>('month');
  const [securityDeposit, setSecurityDeposit] = useState(15000);
  const [maxGuests, setMaxGuests] = useState(2);
  const [bookingMode, setBookingMode] = useState<BookingMode>('owner_approval');
  const [roomTitle, setRoomTitle] = useState('Primary Coastal Suite');
  const [availableUnits, setAvailableUnits] = useState(3);
  const [description, setDescription] = useState('');
  const [image, setImage] = useState(IMAGE_PRESETS[0].url);
  const [submitting, setSubmitting] = useState(false);

  // Reply thread
  const [replyBooking, setReplyBooking] = useState<BookingRecord | null>(null);
  const [replyText, setReplyText] = useState('');

  const isAuthorizedOwner = Boolean(
    user &&
      (user.role === 'owner' || user.email.toLowerCase() === 'dheerajchukka886@gmail.com')
  );

  const loadOwnerData = async () => {
    if (!user || !isAuthorizedOwner) return;
    setLoading(true);
    try {
      if (isFirebaseSessionActive()) {
        const fsData = await fetchOwnerDataFromFirestore(user.id);
        setOwnerProperties(fsData.properties);
        setOwnerBookings(fsData.bookings);
        setMessages(fsData.messages);
      } else {
        const [propsRes, bkgRes, msgRes] = await Promise.all([
          apiRequest<{ properties: Property[] }>('/api/owner/properties'),
          apiRequest<{ bookings: BookingRecord[] }>('/api/owner/bookings'),
          apiRequest<{ messages: MessageItem[] }>('/api/messages'),
        ]);
        setOwnerProperties(propsRes.properties);
        setOwnerBookings(bkgRes.bookings);
        setMessages(msgRes.messages);
      }
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load owner portal.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOwnerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  if (!user || !isAuthorizedOwner) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="sf-glass-glow rounded-3xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-cyan-400/50 bg-cyan-500/15 text-[#00D9FF]">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            StayFinder Owner Portal
          </h1>
          <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
            Owner management tools, property listing workflows, and guest booking approvals are
            strictly isolated behind owner-role backend authorization.
          </p>
          {user && user.role === 'customer' && (
            <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              You are currently signed in as a Customer ({user.email}). Switch to an Owner
              account to list or manage Visakhapatnam properties.
            </div>
          )}
          <button
            type="button"
            onClick={() => onOpenAuth('owner')}
            className="sf-cta-gradient rounded-full px-7 py-3 text-sm font-semibold text-white"
          >
            Sign In / Onboard as Property Owner
          </button>
        </div>
      </div>
    );
  }

  const handlePublishProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (isFirebaseSessionActive()) {
        await createOwnerPropertyInFirestore({
          owner: user,
          name,
          area,
          address,
          category,
          bookingMode,
          price,
          billingUnit,
          securityDeposit,
          maxGuests,
          description,
          roomTitle,
          availableUnits,
          image,
        });
      } else {
        await apiRequest('/api/owner/properties', {
          method: 'POST',
          body: JSON.stringify({
            name,
            area,
            address,
            category,
            bookingMode,
            price,
            billingUnit,
            securityDeposit,
            maxGuests,
            description,
            roomTitle,
            availableUnits,
            image,
          }),
        });
      }
      setName('');
      setAddress('');
      setDescription('');
      setShowCreate(false);
      onNotifyToast('Property published to Visakhapatnam StayFinder marketplace.');
      await loadOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to publish property.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (bookingId: string, decision: 'accept' | 'reject') => {
    try {
      if (isFirebaseSessionActive()) {
        await ownerBookingDecisionInFirestore(user.id, bookingId, decision);
      } else {
        await apiRequest(`/api/owner/bookings/${bookingId}/decision`, {
          method: 'POST',
          body: JSON.stringify({ decision }),
        });
      }
      onNotifyToast(
        decision === 'accept'
          ? 'Booking accepted! Customer notified to complete payment.'
          : 'Booking request declined.'
      );
      await loadOwnerData();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update booking.');
    }
  };

  const handleTogglePropertyStatus = async (prop: Property) => {
    const nextStatus = prop.status === 'published' ? 'paused' : 'published';
    try {
      if (isFirebaseSessionActive()) {
        await toggleOwnerPropertyStatusInFirestore(prop);
      } else {
        await apiRequest(`/api/owner/properties/${prop.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
      }
      await loadOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  return (
    <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-cyan-300">
            Authenticated Host Workspace · {user.name}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Owner Portal &amp; <span className="text-[#00D9FF]">Listing Manager</span>
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>{showCreate ? 'Close Listing Form' : 'List New Property'}</span>
        </button>
      </div>

      {/* Create Property Form */}
      {showCreate && (
        <form
          onSubmit={handlePublishProperty}
          className="sf-glass-glow rounded-3xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-white">
            Publish a Visakhapatnam Property
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Property Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Sea Breeze Co-Living MVP"
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Vizag Area</span>
              <select
                value={area}
                onChange={(e) => setArea(e.target.value as VizagArea)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              >
                {VIZAG_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AccommodationCategory)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              >
                {ACCOMMODATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Price (INR)</span>
              <input
                type="number"
                required
                min={500}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Billing Unit</span>
              <select
                value={billingUnit}
                onChange={(e) => setBillingUnit(e.target.value as 'month' | 'night')}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              >
                <option value="month">Per Month</option>
                <option value="night">Per Night</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Booking Workflow</span>
              <select
                value={bookingMode}
                onChange={(e) => setBookingMode(e.target.value as BookingMode)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              >
                <option value="owner_approval">Owner Approval</option>
                <option value="instant">Instant Booking (15-min Hold)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Room / Unit Title</span>
              <input
                type="text"
                value={roomTitle}
                onChange={(e) => setRoomTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Available Units</span>
              <input
                type="number"
                min={1}
                max={50}
                value={availableUnits}
                onChange={(e) => setAvailableUnits(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Property Photo</span>
              <select
                value={image}
                onChange={(e) => setImage(e.target.value)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              >
                {IMAGE_PRESETS.map((p) => (
                  <option key={p.url} value={p.url}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Full Street Address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, Landmark, Visakhapatnam"
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Description</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Highlight sea view, Wi-Fi, meals, proximity to beach/IT park"
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="sf-cta-gradient rounded-xl px-6 py-2.5 text-xs font-semibold text-white"
          >
            {submitting ? 'Publishing...' : 'Publish Verified Stay'}
          </button>
        </form>
      )}

      {/* Incoming Booking Requests */}
      <div className="sf-glass rounded-3xl p-6">
        <h2 className="font-display text-lg font-bold text-white mb-4">
          Incoming Booking Requests &amp; Guest Stays ({ownerBookings.length})
        </h2>
        {loading ? (
          <div className="h-24 rounded-2xl bg-white/5 animate-pulse" />
        ) : ownerBookings.length === 0 ? (
          <p className="text-xs text-[#9BB5DB]">No guest booking requests yet.</p>
        ) : (
          <div className="space-y-3">
            {ownerBookings.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-cyan-300">{b.referenceCode}</span>
                    <span>·</span>
                    <span className="font-semibold text-white">{b.status.replace('_', ' ')}</span>
                  </div>
                  <div className="mt-1 font-display text-base font-bold text-white">
                    {b.customerName} → {b.propertyName} ({b.roomTitle})
                  </div>
                  <div className="text-xs text-[#9BB5DB] tabular-nums">
                    {b.checkIn} to {b.checkOut} · {b.guests} guests · {formatINR(b.totalAmount)}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(b.status === 'awaiting_owner' || b.status === 'requested') && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDecision(b.id, 'accept')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/20 border border-emerald-400/50 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(b.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-500/15 border border-rose-400/40 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setReplyBooking(b)}
                    className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Message Guest</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Owner Properties */}
      <div className="sf-glass rounded-3xl p-6">
        <h2 className="font-display text-lg font-bold text-white mb-4">
          Your Visakhapatnam Listings ({ownerProperties.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {ownerProperties.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl border border-white/10 bg-[#03102B]/75 overflow-hidden flex flex-col"
            >
              <img
                src={p.images[0]}
                alt={p.name}
                referrerPolicy="no-referrer"
                className="h-36 w-full object-cover"
              />
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-cyan-300">{p.area}</span>
                    <span
                      className={
                        p.status === 'published' ? 'text-emerald-300' : 'text-amber-300'
                      }
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="mt-1 font-display text-base font-bold text-white">
                    {p.name}
                  </div>
                  <div className="text-xs text-[#9BB5DB] tabular-nums">
                    {formatINR(p.price)}/{p.billingUnit} · {p.category}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleTogglePropertyStatus(p)}
                  className="rounded-xl border border-cyan-400/30 bg-white/5 py-2 text-xs font-semibold text-white hover:border-cyan-300"
                >
                  {p.status === 'published' ? 'Pause Listing' : 'Publish Listing'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Owner Message Modal */}
      {replyBooking && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl sf-glass-glow p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Building2 className="h-4 w-4 text-cyan-300" />
                <span>Chat with {replyBooking.customerName}</span>
              </div>
              <button
                type="button"
                onClick={() => setReplyBooking(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-52 overflow-y-auto space-y-2 py-2">
              {messages
                .filter((m) => m.bookingId === replyBooking.id)
                .map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-2.5 text-xs ${
                      m.senderId === user.id
                        ? 'ml-auto bg-cyan-500/20 text-white max-w-[85%]'
                        : 'bg-white/10 text-slate-200 max-w-[85%]'
                    }`}
                  >
                    {m.text}
                  </div>
                ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!replyText.trim()) return;
                try {
                  if (isFirebaseSessionActive()) {
                    await sendMessageInFirestore({
                      sender: user,
                      propertyId: replyBooking.propertyId,
                      ownerId: user.id,
                      customerId: replyBooking.customerId,
                      bookingId: replyBooking.id,
                      text: replyText.trim(),
                    });
                  } else {
                    await apiRequest('/api/messages', {
                      method: 'POST',
                      body: JSON.stringify({
                        propertyId: replyBooking.propertyId,
                        bookingId: replyBooking.id,
                        text: replyText.trim(),
                      }),
                    });
                  }
                  setReplyText('');
                  await loadOwnerData();
                } catch (err) {
                  onNotifyToast(err instanceof Error ? err.message : 'Failed to send reply.');
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply to guest..."
                className="flex-1 rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="sf-cta-gradient rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
