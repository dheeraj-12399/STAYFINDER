import { useState } from 'react';
import {
  Bell,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Heart,
  LogOut,
  MessageSquare,
  Receipt,
  Search,
  Send,
  Shield,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  AppNotification,
  BookingRecord,
  BookingStatus,
  MessageItem,
  Property,
  SavedSearch,
  UserProfile,
} from '../types/stayfinder';
import { apiRequest, formatINR } from '../lib/api';
import { PropertyCard } from './PropertyCard';

interface AccountAndBookingsViewProps {
  mode: 'saved' | 'bookings' | 'profile';
  user: UserProfile | null;
  favoriteProperties: Property[];
  favoriteIds: string[];
  savedSearches: SavedSearch[];
  bookings: BookingRecord[];
  notifications: AppNotification[];
  messages: MessageItem[];
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onToggleFavorite: (id: string) => void;
  onOpenDetails: (p: Property) => void;
  onShare: (p: Property) => void;
  onRunSavedSearch: (search: SavedSearch) => void;
  onDeleteSavedSearch: (id: string) => void;
  onPayBooking: (bookingId: string) => Promise<void>;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onSendMessage: (propertyId: string, bookingId: string | undefined, text: string) => Promise<void>;
  onUpdateProfile: (name: string, phone: string) => Promise<void>;
  onLogout: () => void;
  onSwitchToOwnerPortal: () => void;
}

const STATUS_META: Record<
  BookingStatus,
  { label: string; color: string }
> = {
  requested: { label: 'Requested', color: 'text-sky-300 border-sky-400/40 bg-sky-500/15' },
  awaiting_owner: {
    label: 'Awaiting Owner Response',
    color: 'text-amber-300 border-amber-400/40 bg-amber-500/15',
  },
  accepted: {
    label: 'Accepted',
    color: 'text-cyan-300 border-cyan-400/40 bg-cyan-500/15',
  },
  payment_pending: {
    label: 'Payment Pending',
    color: 'text-amber-200 border-amber-400/50 bg-amber-500/20',
  },
  confirmed: {
    label: 'Confirmed',
    color: 'text-emerald-300 border-emerald-400/45 bg-emerald-500/15',
  },
  rejected: {
    label: 'Rejected',
    color: 'text-rose-300 border-rose-400/40 bg-rose-500/15',
  },
  cancelled: {
    label: 'Cancelled',
    color: 'text-slate-300 border-white/20 bg-white/10',
  },
  completed: {
    label: 'Completed',
    color: 'text-indigo-200 border-indigo-400/40 bg-indigo-500/15',
  },
};

export function AccountAndBookingsView({
  mode,
  user,
  favoriteProperties,
  favoriteIds,
  savedSearches,
  bookings,
  notifications,
  messages,
  onOpenAuth,
  onToggleFavorite,
  onOpenDetails,
  onShare,
  onRunSavedSearch,
  onDeleteSavedSearch,
  onPayBooking,
  onCancelBooking,
  onSendMessage,
  onUpdateProfile,
  onLogout,
  onSwitchToOwnerPortal,
}: AccountAndBookingsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [receiptBooking, setReceiptBooking] = useState<BookingRecord | null>(null);
  const [activeChatBooking, setActiveChatBooking] = useState<BookingRecord | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [profileSection, setProfileSection] = useState<
    'details' | 'payments' | 'notifications' | 'messages' | 'support'
  >('details');
  const [editName, setEditName] = useState(user?.name || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="sf-glass-glow rounded-3xl p-8 space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-cyan-400/40 bg-cyan-500/15 text-[#00D9FF]">
            {mode === 'saved' ? (
              <Heart className="h-6 w-6" />
            ) : mode === 'bookings' ? (
              <CalendarCheck className="h-6 w-6" />
            ) : (
              <UserIcon className="h-6 w-6" />
            )}
          </div>
          <h2 className="font-display text-2xl font-bold text-white">
            Sign in to access{' '}
            {mode === 'saved'
              ? 'Saved Stays'
              : mode === 'bookings'
                ? 'My Bookings'
                : 'Your Account'}
          </h2>
          <p className="text-xs text-[#B9C9E5] leading-relaxed">
            Sync your saved Visakhapatnam stays, manage active booking holds, download INR
            receipts, and message verified hosts securely.
          </p>
          <button
            type="button"
            onClick={() => onOpenAuth('customer')}
            className="sf-cta-gradient rounded-full px-7 py-3 text-sm font-semibold text-white"
          >
            Sign In / Continue with Google
          </button>
        </div>
      </div>
    );
  }

  // --- SAVED VIEW ---
  if (mode === 'saved') {
    return (
      <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14 space-y-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Saved Stays &amp; <span className="text-[#00D9FF]">Search Alerts</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#B8C7E0]">
            Your shortlisted Visakhapatnam properties and saved search presets.
          </p>
        </div>

        {/* Saved Searches */}
        <div>
          <h2 className="font-display text-base font-bold text-white mb-3">
            Saved Search Alerts ({savedSearches.length})
          </h2>
          {savedSearches.length === 0 ? (
            <div className="sf-glass rounded-2xl p-5 text-xs text-[#9BB5DB]">
              No saved search alerts yet. Save any filter combination from the Explore tab.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {savedSearches.map((srch) => (
                <div
                  key={srch.id}
                  className="sf-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{srch.label}</div>
                    <div className="text-xs text-[#9BB5DB] mt-0.5 tabular-nums">
                      {srch.area} · {srch.category} · ≤ {formatINR(srch.maxBudget)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunSavedSearch(srch)}
                      className="rounded-xl bg-cyan-500/20 border border-cyan-400/40 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete saved search"
                      onClick={() => onDeleteSavedSearch(srch.id)}
                      className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Favourite Properties */}
        <div>
          <h2 className="font-display text-base font-bold text-white mb-3">
            Favourite Properties ({favoriteProperties.length})
          </h2>
          {favoriteProperties.length === 0 ? (
            <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
              Tap the heart icon on any Visakhapatnam stay to save it here.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {favoriteProperties.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  isFavorite={favoriteIds.includes(prop.id)}
                  onToggleFavorite={onToggleFavorite}
                  onOpenDetails={onOpenDetails}
                  onShare={onShare}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- MY BOOKINGS VIEW ---
  if (mode === 'bookings') {
    const filtered =
      statusFilter === 'all' ? bookings : bookings.filter((b) => b.status === statusFilter);

    return (
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              My <span className="text-[#00D9FF]">Bookings</span>
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#B8C7E0]">
              Track owner approvals, active 15-minute holds, verified payments, and INR receipts.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                'all',
                'awaiting_owner',
                'payment_pending',
                'confirmed',
                'cancelled',
                'rejected',
              ] as const
            ).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition-colors ${
                  statusFilter === st
                    ? 'border-cyan-300 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/15 bg-white/5 text-[#B9C9E5] hover:text-white'
                }`}
              >
                {st === 'all' ? 'All' : STATUS_META[st].label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="sf-glass rounded-3xl p-12 text-center">
            <CalendarCheck className="mx-auto h-8 w-8 text-cyan-300 mb-3" />
            <h3 className="font-display text-lg font-bold text-white">No bookings found</h3>
            <p className="mt-1 text-xs text-[#B9C9E5]">
              Your Visakhapatnam reservations and active holds will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((bkg) => {
              const meta = STATUS_META[bkg.status];
              const isBusy = busyId === bkg.id;
              return (
                <div
                  key={bkg.id}
                  className="sf-glass rounded-3xl p-4 sm:p-5 flex flex-col md:flex-row gap-5 items-stretch md:items-center justify-between"
                >
                  <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center min-w-0">
                    <img
                      src={bkg.propertyImage}
                      alt={bkg.propertyName}
                      referrerPolicy="no-referrer"
                      className="h-24 w-full sm:w-32 rounded-2xl object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-cyan-300">
                          {bkg.referenceCode}
                        </span>
                        <span
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${meta.color}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-lg font-bold text-white truncate">
                        {bkg.propertyName}
                      </h3>
                      <div className="mt-0.5 text-xs text-[#B9C9E5]">
                        {bkg.roomTitle} · {bkg.propertyArea}, Visakhapatnam
                      </div>
                      <div className="mt-1 text-xs text-[#9BB5DB] tabular-nums">
                        {bkg.checkIn} → {bkg.checkOut} · {bkg.guests}{' '}
                        {bkg.guests === 1 ? 'Guest' : 'Guests'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end justify-between gap-3 shrink-0 border-t md:border-t-0 border-white/10 pt-3 md:pt-0">
                    <div className="md:text-right">
                      <div className="font-display text-xl font-bold text-white tabular-nums">
                        {formatINR(bkg.totalAmount)}
                      </div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {bkg.paymentId ? `Paid · ${bkg.paymentId}` : 'Total INR Breakdown'}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(bkg.status === 'payment_pending' || bkg.status === 'accepted') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(bkg.id);
                            try {
                              await onPayBooking(bkg.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white"
                        >
                          {isBusy ? 'Verifying...' : 'Complete Payment'}
                        </button>
                      )}

                      {bkg.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => setReceiptBooking(bkg)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          <span>Receipt</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setActiveChatBooking(bkg)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Message Host</span>
                      </button>

                      {(bkg.status === 'awaiting_owner' ||
                        bkg.status === 'payment_pending' ||
                        bkg.status === 'confirmed') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(bkg.id);
                            try {
                              await onCancelBooking(bkg.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Receipt Modal */}
        {receiptBooking && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl sf-glass-glow p-6 relative">
              <button
                type="button"
                onClick={() => setReceiptBooking(null)}
                className="absolute right-4 top-4 h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold mb-1">
                <CheckCircle2 className="h-4 w-4" />
                <span>Verified Payment Receipt</span>
              </div>
              <h3 className="font-display text-xl font-bold text-white">
                {receiptBooking.propertyName}
              </h3>
              <div className="mt-1 font-mono text-xs text-cyan-300">
                Ref: {receiptBooking.referenceCode} · Payment: {receiptBooking.paymentId}
              </div>
              <div className="mt-4 rounded-2xl border border-white/10 bg-[#03102B]/80 p-4 space-y-2 text-xs">
                <div className="flex justify-between text-[#B9C9E5]">
                  <span>Base Stay Amount</span>
                  <span className="tabular-nums text-white">
                    {formatINR(receiptBooking.baseAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-[#B9C9E5]">
                  <span>Service Fee &amp; GST</span>
                  <span className="tabular-nums text-white">
                    {formatINR(receiptBooking.serviceFee + receiptBooking.gstAmount)}
                  </span>
                </div>
                {receiptBooking.depositAmount > 0 && (
                  <div className="flex justify-between text-[#B9C9E5]">
                    <span>Refundable Deposit</span>
                    <span className="tabular-nums text-white">
                      {formatINR(receiptBooking.depositAmount)}
                    </span>
                  </div>
                )}
                <div className="border-t border-white/10 pt-2 flex justify-between font-bold text-white text-sm">
                  <span>Total Paid ({receiptBooking.paymentMethod})</span>
                  <span className="tabular-nums text-emerald-300">
                    {formatINR(receiptBooking.totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Customer-Owner Message Modal */}
        {activeChatBooking && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl sf-glass-glow p-5 relative flex flex-col max-h-[82vh]">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div>
                  <div className="text-xs font-semibold text-cyan-300">
                    {activeChatBooking.referenceCode}
                  </div>
                  <h3 className="font-display text-base font-bold text-white">
                    {activeChatBooking.propertyName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveChatBooking(null)}
                  className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
                {messages
                  .filter(
                    (m) =>
                      m.bookingId === activeChatBooking.id ||
                      m.propertyId === activeChatBooking.propertyId
                  )
                  .map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-2xl p-3 text-xs max-w-[85%] ${
                        m.senderId === user.id
                          ? 'ml-auto bg-[#087BFF]/30 border border-cyan-400/40 text-white'
                          : 'bg-white/10 border border-white/10 text-[#D5E3FA]'
                      }`}
                    >
                      <div className="text-[10px] font-semibold text-cyan-300 mb-0.5">
                        {m.senderName} ({m.senderRole})
                      </div>
                      <div>{m.text}</div>
                    </div>
                  ))}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  await onSendMessage(
                    activeChatBooking.propertyId,
                    activeChatBooking.id,
                    chatInput.trim()
                  );
                  setChatInput('');
                }}
                className="pt-3 border-t border-white/10 flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Write a message to the host..."
                  className="flex-1 rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white flex items-center gap-1"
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

  // --- CUSTOMER PROFILE & ACCOUNT ---
  const paidBookings = bookings.filter((b) => b.paidAt);

  return (
    <div className="mx-auto max-w-[1260px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar */}
        <div className="lg:col-span-4 sf-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-3 pb-4 border-b border-white/10">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#087BFF] to-[#00D9FF] font-display text-lg font-bold text-white">
              {user.avatarInitials}
            </div>
            <div className="min-w-0">
              <div className="font-display text-base font-bold text-white truncate">
                {user.name}
              </div>
              <div className="text-xs text-cyan-300 truncate">{user.email}</div>
              <div className="text-[11px] text-[#9BB5DB]">
                {user.authProvider === 'google' ? 'Google Authenticated' : 'Email Account'} ·{' '}
                {user.role.toUpperCase()}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            {(
              [
                { id: 'details', label: 'Personal Details & Security', icon: Shield },
                { id: 'payments', label: 'Payment History & Receipts', icon: CreditCard },
                { id: 'notifications', label: 'Notification Center', icon: Bell },
                { id: 'messages', label: 'Host Messages', icon: MessageSquare },
                { id: 'support', label: 'StayFinder Support', icon: Clock },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProfileSection(tab.id)}
                  className={`w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium transition-colors ${
                    profileSection === tab.id
                      ? 'bg-cyan-500/20 border border-cyan-400/40 text-white'
                      : 'text-[#B9C9E5] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 text-cyan-300" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/10 space-y-2">
            <button
              type="button"
              onClick={onSwitchToOwnerPortal}
              className="w-full rounded-xl border border-cyan-400/40 bg-cyan-500/10 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
            >
              Open Owner Portal
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 sf-glass rounded-3xl p-6">
          {profileSection === 'details' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingProfile(true);
                try {
                  await onUpdateProfile(editName || user.name, editPhone || user.phone);
                } finally {
                  setSavingProfile(false);
                }
              }}
              className="space-y-4"
            >
              <h2 className="font-display text-xl font-bold text-white">
                Personal Details &amp; Account Security
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Full Name</span>
                  <input
                    type="text"
                    value={editName || user.name}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2.5 text-sm text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Phone Number</span>
                  <input
                    type="tel"
                    value={editPhone || user.phone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2.5 text-sm text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Verified Email</span>
                  <input
                    type="email"
                    disabled
                    value={user.email}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#03102B]/50 px-3 py-2.5 text-sm text-slate-400"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Primary City</span>
                  <input
                    type="text"
                    disabled
                    value="Visakhapatnam, Andhra Pradesh"
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#03102B]/50 px-3 py-2.5 text-sm text-slate-400"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="sf-cta-gradient rounded-xl px-6 py-2.5 text-xs font-semibold text-white"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          )}

          {profileSection === 'payments' && (
            <div className="space-y-4">
              <h2 className="font-display text-xl font-bold text-white">
                Payment History &amp; Receipts
              </h2>
              {paidBookings.length === 0 ? (
                <p className="text-xs text-[#9BB5DB]">No completed INR payments yet.</p>
              ) : (
                <div className="space-y-3">
                  {paidBookings.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">{b.propertyName}</div>
                        <div className="text-xs text-[#9BB5DB] font-mono">
                          {b.paymentId} · {b.paymentMethod}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-display text-base font-bold text-emerald-300 tabular-nums">
                          {formatINR(b.totalAmount)}
                        </div>
                        <div className="text-[11px] text-[#9BB5DB]">{b.referenceCode}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {profileSection === 'notifications' && (
            <div className="space-y-3">
              <h2 className="font-display text-xl font-bold text-white">Notification Center</h2>
              {notifications.length === 0 ? (
                <p className="text-xs text-[#9BB5DB]">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5"
                  >
                    <div className="text-xs font-semibold text-cyan-200">{n.title}</div>
                    <div className="mt-0.5 text-xs text-[#C7D7F2]">{n.body}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {profileSection === 'messages' && (
            <div className="space-y-3">
              <h2 className="font-display text-xl font-bold text-white">
                Customer-Owner Messages
              </h2>
              {messages.length === 0 ? (
                <p className="text-xs text-[#9BB5DB]">
                  No conversations yet. Open any property or booking to message its host.
                </p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5"
                  >
                    <div className="flex justify-between text-[11px] text-cyan-300 mb-1">
                      <span>
                        {m.senderName} ({m.senderRole})
                      </span>
                      <span>{new Date(m.createdAt).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="text-xs text-white">{m.text}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {profileSection === 'support' && (
            <div className="space-y-3">
              <h2 className="font-display text-xl font-bold text-white">
                Visakhapatnam Dedicated Support
              </h2>
              <p className="text-xs text-[#B9C9E5] leading-relaxed">
                Need help with check-in, refundable deposit terms, or owner verification in
                Visakhapatnam? Our local coastal support desk assists verified guests daily from
                7:00 AM to 11:00 PM IST.
              </p>
              <div className="rounded-2xl border border-cyan-400/25 bg-[#03102B]/75 p-4 text-xs text-[#D5E3FA] space-y-1">
                <div>Desk: Sector 4, MVP Colony, Visakhapatnam 530017</div>
                <div>Support Email: support@stayfinder.in</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
