import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Edit3,
  Heart,
  LogOut,
  MailCheck,
  MessageSquare,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { signOut } from 'firebase/auth';
import type {
  AppNotification,
  BookingRecord,
  BookingStatus,
  MessageItem,
  Property,
  SavedSearch,
  UserProfile,
} from '../types/stayfinder';
import { apiRequest, formatINR, setAuthToken } from '../lib/api';
import {
  EmailAuthProvider,
  auth,
  googleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
} from '../lib/firebase';
import { validateFullNameInput, validateOptionalPhoneInput } from '../lib/validation';
import { PropertyCard } from './PropertyCard';
import { SupportTicketsPanel } from './SupportTicketsPanel';
import { EmptyState } from './ui/EmptyState';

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
  onExploreStays?: () => void;
  onToggleFavorite: (id: string) => void;
  onOpenDetails: (p: Property) => void;
  onShare: (p: Property) => void;
  onRunSavedSearch: (search: SavedSearch) => void;
  onRenameSavedSearch?: (id: string, nextName: string) => Promise<void>;
  onDeleteSavedSearch: (id: string) => void;
  onPayBooking: (bookingId: string) => Promise<void>;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onSendMessage: (propertyId: string, bookingId: string | undefined, text: string) => Promise<void>;
  onMarkSingleNotificationRead?: (id: string) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onUpdateProfile: (name: string, phone: string) => Promise<void>;
  onUserUpdated?: (user: UserProfile) => void;
  onAccountDeleted?: () => void;
  onOpenOnboarding?: () => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  onNotifyToast?: (msg: string) => void;
  onLogout: () => void;
  onSwitchToOwnerPortal: () => void;
}

const STATUS_META: Record<
  BookingStatus,
  { label: string; color: string }
> = {
  pending: {
    label: 'Awaiting Owner Approval',
    color: 'text-amber-300 border-amber-400/40 bg-amber-500/15',
  },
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
  expired: {
    label: 'Hold Expired',
    color: 'text-slate-300 border-white/20 bg-white/10',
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
  onExploreStays,
  onToggleFavorite,
  onOpenDetails,
  onShare,
  onRunSavedSearch,
  onRenameSavedSearch,
  onDeleteSavedSearch,
  onPayBooking,
  onCancelBooking,
  onSendMessage,
  onMarkSingleNotificationRead,
  onMarkAllNotificationsRead,
  onUpdateProfile,
  onUserUpdated,
  onAccountDeleted,
  onOpenOnboarding,
  onOpenPrivacy,
  onOpenTerms,
  onNotifyToast,
  onLogout,
  onSwitchToOwnerPortal,
}: AccountAndBookingsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'past' | BookingStatus>('all');
  const [receiptBooking, setReceiptBooking] = useState<BookingRecord | null>(null);
  const [receiptDetails, setReceiptDetails] = useState<{
    receiptNumber?: string;
    paymentMethod?: string | null;
    transactionReference?: string | null;
  } | null>(null);
  const [activeChatBooking, setActiveChatBooking] = useState<BookingRecord | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingSearchId, setEditingSearchId] = useState<string | null>(null);
  const [editingSearchLabel, setEditingSearchLabel] = useState('');

  const [profileSection, setProfileSection] = useState<
    'details' | 'payments' | 'notifications' | 'messages' | 'support'
  >('details');
  const [editName, setEditName] = useState(user?.name || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const t = window.setInterval(() => setVerifyCooldown((p) => (p <= 1 ? 0 : p - 1)), 1000);
    return () => window.clearInterval(t);
  }, [verifyCooldown]);

  useEffect(() => {
    if (user) {
      setEditName(user.name);
      setEditPhone(user.phone);
      setProfileErrors({});
    }
  }, [user]);

  const openBookingReceipt = async (bkg: BookingRecord) => {
    setReceiptBooking(bkg);
    setReceiptDetails({
      receiptNumber: bkg.receipt?.receiptNumber || bkg.paymentId || undefined,
      paymentMethod: bkg.paymentMethod,
      transactionReference: bkg.paymentId,
    });
    try {
      const res = await apiRequest<{
        receipt: { receiptNumber: string } | null;
        payments: Array<{ transactionReference: string | null; paymentMethod: string | null }>;
      }>(`/api/bookings/${bkg.id}/receipt`);
      setReceiptDetails({
        receiptNumber: res.receipt?.receiptNumber || bkg.paymentId || undefined,
        paymentMethod: res.payments[0]?.paymentMethod || bkg.paymentMethod,
        transactionReference: res.payments[0]?.transactionReference || bkg.paymentId,
      });
    } catch {
      // Keep summary details from booking object
    }
  };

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
            <EmptyState
              compact
              icon={<Search className="h-5 w-5" />}
              title="No saved search alerts yet"
              description="Save any neighborhood, budget, or category filter preset from Explore to revisit it quickly."
              actionLabel={onExploreStays ? 'Browse Visakhapatnam Stays' : undefined}
              onAction={onExploreStays}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {savedSearches.map((srch) => {
                const isEditing = editingSearchId === srch.id;
                return (
                  <div
                    key={srch.id}
                    className="sf-glass rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (onRenameSavedSearch && editingSearchLabel.trim()) {
                              await onRenameSavedSearch(srch.id, editingSearchLabel.trim());
                            }
                            setEditingSearchId(null);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={editingSearchLabel}
                            onChange={(e) => setEditingSearchLabel(e.target.value)}
                            className="w-full rounded-lg border border-cyan-400/40 bg-[#03102B] px-2 py-1 text-xs text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save name"
                            className="rounded-lg bg-cyan-500/20 px-2 py-1 text-xs text-cyan-200"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="text-sm font-semibold text-white truncate">{srch.label}</div>
                      )}
                      <div className="text-xs text-[#9BB5DB] mt-0.5 tabular-nums">
                        {srch.area} · {srch.category} · ≤ {formatINR(srch.maxBudget)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onRenameSavedSearch && !isEditing && (
                        <button
                          type="button"
                          aria-label="Rename saved search"
                          onClick={() => {
                            setEditingSearchId(srch.id);
                            setEditingSearchLabel(srch.label);
                          }}
                          className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-[#B9C9E5] hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Run saved search"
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
                );
              })}
            </div>
          )}
        </div>

        {/* Favourite Properties */}
        <div>
          <h2 className="font-display text-base font-bold text-white mb-3">
            Favourite Properties ({favoriteProperties.length})
          </h2>
          {favoriteProperties.length === 0 ? (
            <EmptyState
              icon={<Heart className="h-6 w-6" />}
              title="Your shortlist is empty"
              description="Tap the heart icon on any verified Visakhapatnam stay to compare options here."
              actionLabel={onExploreStays ? 'Explore Verified Stays' : undefined}
              onAction={onExploreStays}
            />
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
    const todayIso = new Date().toISOString().split('T')[0];
    const filtered = bookings.filter((b) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'upcoming') {
        return (
          b.checkOut >= todayIso &&
          ['pending', 'awaiting_owner', 'payment_pending', 'confirmed'].includes(b.status)
        );
      }
      if (statusFilter === 'past') {
        return (
          b.checkOut < todayIso ||
          ['completed', 'cancelled', 'rejected', 'expired'].includes(b.status)
        );
      }
      return b.status === statusFilter;
    });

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
                'upcoming',
                'past',
                'pending',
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
                {st === 'all'
                  ? 'All'
                  : st === 'upcoming'
                    ? 'Upcoming'
                    : st === 'past'
                      ? 'Past'
                      : STATUS_META[st].label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<CalendarCheck className="h-6 w-6" />}
            title="No bookings match this filter"
            description="Your Visakhapatnam reservations, 15-minute payment holds, and past stays will appear here."
            actionLabel={statusFilter !== 'all' ? 'Show All Bookings' : onExploreStays ? 'Find a Stay' : undefined}
            onAction={
              statusFilter !== 'all' ? () => setStatusFilter('all') : onExploreStays
            }
          />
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
                        {bkg.quantity && bkg.quantity > 1 ? ` · ${bkg.quantity} units` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end justify-between gap-3 shrink-0 border-t md:border-t-0 border-white/10 pt-3 md:pt-0">
                    <div className="md:text-right">
                      <div className="font-display text-xl font-bold text-white tabular-nums">
                        {formatINR(bkg.totalAmount)}
                      </div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {bkg.receipt?.receiptNumber || bkg.paymentId
                          ? `Paid · ${bkg.receipt?.receiptNumber || bkg.paymentId}`
                          : 'Total INR Breakdown'}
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

                      {(bkg.status === 'confirmed' || bkg.status === 'completed' || Boolean(bkg.receipt)) && (
                        <button
                          type="button"
                          onClick={() => openBookingReceipt(bkg)}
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

                      {(bkg.status === 'pending' ||
                        bkg.status === 'awaiting_owner' ||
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
                Ref: {receiptBooking.referenceCode} · Receipt:{' '}
                {receiptDetails?.receiptNumber || receiptBooking.paymentId || 'Confirmed'}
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
                  if (!chatInput.trim() || sendingChat) return;
                  setSendingChat(true);
                  try {
                    await onSendMessage(
                      activeChatBooking.propertyId,
                      activeChatBooking.id,
                      chatInput.trim()
                    );
                    setChatInput('');
                  } finally {
                    setSendingChat(false);
                  }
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
                  disabled={sendingChat || !chatInput.trim()}
                  aria-label="Send message to host"
                  className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white flex items-center gap-1 disabled:opacity-50"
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
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 py-2 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/40 hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                <span>Replay StayFinder Guide</span>
              </button>
            )}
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
            {(onOpenPrivacy || onOpenTerms) && (
              <div className="flex items-center justify-center gap-3 pt-1 text-[11px] text-[#9BB5DB]">
                {onOpenPrivacy && (
                  <button type="button" onClick={onOpenPrivacy} className="hover:text-cyan-300">
                    Privacy Policy
                  </button>
                )}
                {onOpenTerms && (
                  <button type="button" onClick={onOpenTerms} className="hover:text-cyan-300">
                    Terms
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 sf-glass rounded-3xl p-6">
          {profileSection === 'details' && (
            <div className="space-y-6">
              {/* Email verification banner */}
              <div
                className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  user.emailVerified
                    ? 'border-emerald-400/35 bg-emerald-500/10'
                    : 'border-amber-400/45 bg-amber-500/10'
                }`}
              >
                <div className="flex items-start gap-3">
                  <MailCheck
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      user.emailVerified ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-bold text-white">
                      {user.emailVerified ? 'Email Verified' : 'Email Verification Pending'}
                    </div>
                    <p className="text-[11px] text-[#C7D7F2] mt-0.5">
                      {user.emailVerified
                        ? `${user.email} is verified for reviews, bookings, and property publishing.`
                        : `Verify ${user.email} to unlock property publishing and verified stay reviews.`}
                    </p>
                  </div>
                </div>
                {!user.emailVerified && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={verifyBusy || verifyCooldown > 0}
                      onClick={async () => {
                        if (!auth.currentUser) return;
                        setVerifyBusy(true);
                        try {
                          await sendEmailVerification(auth.currentUser, {
                            url: window.location.origin,
                          });
                          setVerifyCooldown(60);
                          onNotifyToast?.('Verification link sent to your email.');
                        } catch (err) {
                          onNotifyToast?.(
                            err instanceof Error
                              ? err.message
                              : 'Unable to send verification email.'
                          );
                        } finally {
                          setVerifyBusy(false);
                        }
                      }}
                      className="rounded-xl border border-amber-300/45 bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-100 disabled:opacity-50"
                    >
                      {verifyCooldown > 0 ? `Resend (${verifyCooldown}s)` : 'Resend Email'}
                    </button>
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={async () => {
                        if (!auth.currentUser) return;
                        setVerifyBusy(true);
                        try {
                          await reload(auth.currentUser);
                          const freshToken = await auth.currentUser.getIdToken(true);
                          setAuthToken(freshToken);
                          const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${freshToken}` },
                            body: JSON.stringify({}),
                          });
                          onUserUpdated?.(res.user);
                          onNotifyToast?.(
                            res.user.emailVerified
                              ? 'Email verification confirmed!'
                              : 'Still pending — click the link in your email first.'
                          );
                        } catch (err) {
                          onNotifyToast?.(
                            err instanceof Error ? err.message : 'Unable to refresh status.'
                          );
                        } finally {
                          setVerifyBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white"
                    >
                      <RefreshCw className={`h-3 w-3 ${verifyBusy ? 'animate-spin' : ''}`} />
                      <span>Refresh Status</span>
                    </button>
                  </div>
                )}
              </div>

              <form
                noValidate
                onSubmit={async (e) => {
                  e.preventDefault();
                  const nextErrs: Record<string, string> = {};
                  const nErr = validateFullNameInput(editName);
                  const pErr = validateOptionalPhoneInput(editPhone);
                  if (nErr) nextErrs.name = nErr;
                  if (pErr) nextErrs.phone = pErr;
                  if (Object.keys(nextErrs).length > 0) {
                    setProfileErrors(nextErrs);
                    return;
                  }
                  setProfileErrors({});
                  setSavingProfile(true);
                  try {
                    await onUpdateProfile(editName.trim(), editPhone.trim());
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
                      value={editName}
                      onChange={(e) => {
                        setEditName(e.target.value);
                        setProfileErrors((prev) => ({ ...prev, name: '' }));
                      }}
                      aria-invalid={Boolean(profileErrors.name)}
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                    />
                    {profileErrors.name && (
                      <span className="mt-1 block text-[11px] text-rose-300">
                        {profileErrors.name}
                      </span>
                    )}
                  </label>
                  <label className="block">
                    <span className="text-xs text-[#A6BFE4]">Phone Number</span>
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => {
                        setEditPhone(e.target.value);
                        setProfileErrors((prev) => ({ ...prev, phone: '' }));
                      }}
                      aria-invalid={Boolean(profileErrors.phone)}
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                    />
                    {profileErrors.phone && (
                      <span className="mt-1 block text-[11px] text-rose-300">
                        {profileErrors.phone}
                      </span>
                    )}
                  </label>
                  <label className="block">
                    <span className="text-xs text-[#A6BFE4]">
                      {user.emailVerified ? 'Verified Email' : 'Email Address (Unverified)'}
                    </span>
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
                  className="sf-cta-gradient rounded-xl px-6 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </button>
              </form>

              {/* Self-serve Account Deletion Danger Zone */}
              <div className="pt-5 border-t border-white/10">
                <div className="rounded-2xl border border-rose-500/35 bg-rose-500/5 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                        <ShieldAlert className="h-4 w-4 text-rose-300" />
                        <span>Delete Account &amp; Personal Data</span>
                      </div>
                      <p className="text-[11px] text-[#C7D7F2] leading-relaxed">
                        Permanently removes saved stays, searches, notifications, and personal
                        identifiers, cancels unpaid holds, and revokes active sign-in sessions.
                      </p>
                    </div>
                    {!deleteOpen && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteOpen(true);
                          setDeleteError(null);
                        }}
                        className="shrink-0 rounded-xl border border-rose-400/45 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                      >
                        Delete Account
                      </button>
                    )}
                  </div>

                  {deleteOpen && (
                    <div className="space-y-3 pt-2 border-t border-rose-400/20">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block">
                          <span className="text-[11px] text-rose-200">
                            Type <strong className="font-mono">DELETE MY ACCOUNT</strong> to confirm
                          </span>
                          <input
                            type="text"
                            value={deletePhrase}
                            onChange={(e) => setDeletePhrase(e.target.value)}
                            placeholder="DELETE MY ACCOUNT"
                            className="mt-1 w-full rounded-xl border border-rose-400/40 bg-[#03102B] px-3 py-2 text-xs text-white focus:outline-none"
                          />
                        </label>
                        {user.authProvider === 'email' && (
                          <label className="block">
                            <span className="text-[11px] text-rose-200">
                              Current Password (Re-authentication)
                            </span>
                            <input
                              type="password"
                              value={deletePassword}
                              onChange={(e) => setDeletePassword(e.target.value)}
                              placeholder="Enter your password"
                              className="mt-1 w-full rounded-xl border border-rose-400/40 bg-[#03102B] px-3 py-2 text-xs text-white focus:outline-none"
                            />
                          </label>
                        )}
                      </div>

                      {deleteError && (
                        <div className="rounded-xl border border-rose-400/45 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                          {deleteError}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingAccount || deletePhrase !== 'DELETE MY ACCOUNT'}
                          onClick={async () => {
                            if (!auth.currentUser) {
                              setDeleteError('Sign in again before deleting your account.');
                              return;
                            }
                            setDeleteError(null);
                            setDeletingAccount(true);
                            try {
                              if (user.authProvider === 'google') {
                                await reauthenticateWithPopup(auth.currentUser, googleAuthProvider);
                              } else {
                                if (!deletePassword) {
                                  setDeleteError('Enter your current password to re-authenticate.');
                                  setDeletingAccount(false);
                                  return;
                                }
                                const cred = EmailAuthProvider.credential(
                                  user.email,
                                  deletePassword
                                );
                                await reauthenticateWithCredential(auth.currentUser, cred);
                              }
                              const freshToken = await auth.currentUser.getIdToken(true);
                              setAuthToken(freshToken);
                              await apiRequest('/api/account/delete', {
                                method: 'POST',
                                headers: { Authorization: `Bearer ${freshToken}` },
                                body: JSON.stringify({ confirmPhrase: deletePhrase }),
                              });
                              await signOut(auth).catch(() => {});
                              await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
                              setAuthToken(null);
                              onAccountDeleted?.();
                            } catch (err) {
                              setDeleteError(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to delete account. Please sign in again and retry.'
                              );
                            } finally {
                              setDeletingAccount(false);
                            }
                          }}
                          className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {deletingAccount
                            ? 'Deleting Account...'
                            : user.authProvider === 'google'
                              ? 'Verify with Google & Permanently Delete'
                              : 'Permanently Delete Account'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingAccount}
                          onClick={() => {
                            setDeleteOpen(false);
                            setDeletePhrase('');
                            setDeletePassword('');
                            setDeleteError(null);
                          }}
                          className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-[#D5E6FF]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {profileSection === 'payments' && (
            <div className="space-y-4">
              <h2 className="font-display text-xl font-bold text-white">
                Payment History &amp; Receipts
              </h2>
              {paidBookings.length === 0 ? (
                <EmptyState
                  compact
                  icon={<CreditCard className="h-5 w-5" />}
                  title="No completed INR payments yet"
                  description="Verified payments and downloadable receipts from confirmed stays will appear here."
                  actionLabel={onExploreStays ? 'Explore Stays' : undefined}
                  onAction={onExploreStays}
                />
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-bold text-white">Notification Center</h2>
                {onMarkAllNotificationsRead && notifications.some((n) => !n.read) && (
                  <button
                    type="button"
                    onClick={() => void onMarkAllNotificationsRead()}
                    className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Bell className="h-5 w-5" />}
                  title="You're all caught up"
                  description="Booking confirmations, hold timers, and platform updates will appear here."
                />
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-2xl border p-3.5 flex items-start justify-between gap-3 ${
                      n.read
                        ? 'border-white/10 bg-[#03102B]/55 opacity-80'
                        : 'border-cyan-400/35 bg-[#03102B]/85'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-cyan-200">{n.title}</div>
                      <div className="mt-0.5 text-xs text-[#C7D7F2]">{n.body}</div>
                    </div>
                    {!n.read && onMarkSingleNotificationRead && (
                      <button
                        type="button"
                        onClick={() => void onMarkSingleNotificationRead(n.id)}
                        className="shrink-0 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                      >
                        Mark read
                      </button>
                    )}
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
                <EmptyState
                  compact
                  icon={<Compass className="h-5 w-5" />}
                  title="No host conversations yet"
                  description="Open any Visakhapatnam stay or booking to message its verified host directly."
                  actionLabel={onExploreStays ? 'Browse Stays' : undefined}
                  onAction={onExploreStays}
                />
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

          {profileSection === 'support' && <SupportTicketsPanel bookings={bookings} />}
        </div>
      </div>
    </div>
  );
}
