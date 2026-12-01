import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Bell,
  Building2,
  CalendarCheck,
  Camera,
  Edit3,
  Eye,
  LayoutDashboard,
  MailCheck,
  MapPin,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import { apiRequest, formatINR, setAuthToken } from '../lib/api';
import { auth, reload, sendEmailVerification } from '../lib/firebase';
import {
  cancelOwnerBookingApi,
  changeOwnerPropertyStatusApi,
  decideOwnerBookingApi,
  deleteOwnerPropertyApi,
  fetchOwnerBookingsApi,
  fetchOwnerDashboard,
  fetchOwnerMessagesApi,
  fetchOwnerNotificationsApi,
  fetchOwnerProperties,
  markAllOwnerNotificationsReadApi,
  markOwnerNotificationReadApi,
  markOwnerThreadReadApi,
  sendOwnerMessageApi,
} from '../lib/ownerApi';
import type {
  AppNotification,
  BookingRecord,
  MessageItem,
  OwnerConversationSummary,
  OwnerDashboardData,
  OwnerPropertyRecord,
  UserProfile,
} from '../types/stayfinder';
import {
  OwnerDashboardPanel,
  type OwnerSectionTab,
} from './owner/OwnerDashboardPanel';
import { OwnerPropertyEditorModal } from './owner/OwnerPropertyEditorModal';
import { OwnerRoomManagerModal } from './owner/OwnerRoomManagerModal';
import { OwnerPhotoGalleryModal } from './owner/OwnerPhotoGalleryModal';
import { OwnerPropertyPreviewModal } from './owner/OwnerPropertyPreviewModal';
import {
  OwnerBookingsPanel,
  type OwnerBookingFilter,
} from './owner/OwnerBookingsPanel';
import { OwnerMessagesPanel } from './owner/OwnerMessagesPanel';
import { OwnerNotificationsPanel } from './owner/OwnerNotificationsPanel';
import { OwnerProfilePanel } from './owner/OwnerProfilePanel';
import {
  OwnerConfirmDialog,
  getOwnerPropertyStatusBadge,
} from './owner/ownerStatusHelpers';

interface OwnerPortalViewProps {
  user: UserProfile | null;
  categories?: string[];
  neighborhoods?: string[];
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onPropertyPublished: () => void;
  onUserUpdated?: (updated: UserProfile) => void;
  onOpenOnboarding?: () => void;
  onNotifyToast: (msg: string) => void;
}

export function OwnerPortalView({
  user,
  categories = [],
  neighborhoods = [],
  onOpenAuth,
  onPropertyPublished,
  onUserUpdated,
  onOpenOnboarding,
  onNotifyToast,
}: OwnerPortalViewProps) {
  const [activeTab, setActiveTab] = useState<OwnerSectionTab>('dashboard');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<OwnerDashboardData | null>(null);
  const [properties, setProperties] = useState<OwnerPropertyRecord[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [bookingFilter, setBookingFilter] = useState<OwnerBookingFilter>('all');
  const [conversations, setConversations] = useState<OwnerConversationSummary[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [draftMessageBooking, setDraftMessageBooking] = useState<BookingRecord | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);

  // Properties filter & modals
  const [propertyFilter, setPropertyFilter] = useState<
    'all' | 'live' | 'pending' | 'draft' | 'paused' | 'rejected'
  >('all');
  const [editorTarget, setEditorTarget] = useState<OwnerPropertyRecord | 'new' | null>(null);
  const [roomsPropertyId, setRoomsPropertyId] = useState<string | null>(null);
  const [galleryPropertyId, setGalleryPropertyId] = useState<string | null>(null);
  const [previewPropertyId, setPreviewPropertyId] = useState<string | null>(null);
  const [deletePropertyTarget, setDeletePropertyTarget] =
    useState<OwnerPropertyRecord | null>(null);
  const [deletingProperty, setDeletingProperty] = useState(false);
  const [busyPropertyId, setBusyPropertyId] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const t = window.setInterval(() => setVerifyCooldown((p) => (p <= 1 ? 0 : p - 1)), 1000);
    return () => window.clearInterval(t);
  }, [verifyCooldown]);

  const isAuthorizedOwner = Boolean(
    user &&
      user.role === 'owner' &&
      user.accountStatus !== 'suspended' &&
      user.accountStatus !== 'deleted'
  );

  const loadAllOwnerData = useCallback(
    async (filterOverride?: OwnerBookingFilter) => {
      if (!user || !isAuthorizedOwner) return;
      setLoading(true);
      setLoadError(null);
      const effectiveFilter = filterOverride ?? bookingFilter;
      try {
        const [dashRes, propsRes, bkgRes, msgRes, notifRes] = await Promise.all([
          fetchOwnerDashboard(),
          fetchOwnerProperties(),
          fetchOwnerBookingsApi(effectiveFilter),
          fetchOwnerMessagesApi(),
          fetchOwnerNotificationsApi(),
        ]);
        setDashboard(dashRes.dashboard);
        setProperties(propsRes.properties);
        setBookings(bkgRes.bookings);
        setConversations(msgRes.conversations);
        setMessages(msgRes.messages);
        setNotifications(notifRes.notifications);
        setUnreadNotifCount(notifRes.unreadCount);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load owner workspace.';
        setLoadError(msg);
      } finally {
        setLoading(false);
      }
    },
    [user, isAuthorizedOwner, bookingFilter]
  );

  useEffect(() => {
    void loadAllOwnerData();
  }, [loadAllOwnerData]);

  const roomsProperty = useMemo(
    () => properties.find((p) => p.id === roomsPropertyId) || null,
    [properties, roomsPropertyId]
  );
  const galleryProperty = useMemo(
    () => properties.find((p) => p.id === galleryPropertyId) || null,
    [properties, galleryPropertyId]
  );
  const previewProperty = useMemo(
    () => properties.find((p) => p.id === previewPropertyId) || null,
    [properties, previewPropertyId]
  );

  const unreadMessageCount = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  const filteredProperties = useMemo(() => {
    if (propertyFilter === 'all') return properties;
    if (propertyFilter === 'live') {
      return properties.filter(
        (p) => p.listingStatus === 'published' && p.verificationStatus === 'verified'
      );
    }
    if (propertyFilter === 'pending') {
      return properties.filter(
        (p) => p.listingStatus === 'published' && p.verificationStatus === 'pending'
      );
    }
    if (propertyFilter === 'draft') {
      return properties.filter((p) => p.listingStatus === 'draft');
    }
    if (propertyFilter === 'paused') {
      return properties.filter((p) => p.listingStatus === 'unpublished');
    }
    return properties.filter((p) => p.verificationStatus === 'rejected');
  }, [properties, propertyFilter]);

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
            Owner dashboards, property listing workflows, Supabase Storage galleries, and guest
            booking approvals are protected behind server-verified Property Owner authorization.
          </p>
          {user && user.role === 'customer' && (
            <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              You are currently signed in as a Customer ({user.email}). Sign in or register with a
              Property Owner account to list and manage Visakhapatnam properties.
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

  const handlePropertyStatusAction = async (
    prop: OwnerPropertyRecord,
    action: 'save_draft' | 'submit' | 'pause' | 'resume'
  ) => {
    if (busyPropertyId === prop.id) return;
    setBusyPropertyId(prop.id);
    try {
      await changeOwnerPropertyStatusApi(prop.id, action);
      const labelMap: Record<typeof action, string> = {
        save_draft: 'Property moved to Drafts.',
        submit: 'Property submitted for platform admin verification.',
        pause: 'Property paused and hidden from customer search.',
        resume: 'Property resumed.',
      };
      onNotifyToast(labelMap[action]);
      await loadAllOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update property status.');
    } finally {
      setBusyPropertyId(null);
    }
  };

  const handleConfirmDeleteProperty = async () => {
    if (!deletePropertyTarget) return;
    setDeletingProperty(true);
    try {
      await deleteOwnerPropertyApi(deletePropertyTarget.id);
      setDeletePropertyTarget(null);
      onNotifyToast('Property and associated gallery photos removed.');
      await loadAllOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to delete property.');
      setDeletePropertyTarget(null);
    } finally {
      setDeletingProperty(false);
    }
  };

  const handleDecideBooking = async (
    bookingId: string,
    decision: 'accept' | 'reject',
    reason?: string
  ) => {
    try {
      await decideOwnerBookingApi(bookingId, decision, reason);
      onNotifyToast(
        decision === 'accept'
          ? 'Booking accepted! 30-minute payment hold created for guest.'
          : 'Booking request declined and guest notified.'
      );
      await loadAllOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update booking.');
    }
  };

  const handleCancelBooking = async (bookingId: string, reason?: string) => {
    try {
      await cancelOwnerBookingApi(bookingId, reason);
      onNotifyToast('Booking cancelled and room inventory released.');
      await loadAllOwnerData();
      onPropertyPublished();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to cancel booking.');
    }
  };

  const handleSelectThread = async (threadId: string) => {
    setSelectedThreadId(threadId);
    const conv = conversations.find((c) => c.threadId === threadId);
    if (conv && conv.unreadCount > 0) {
      await markOwnerThreadReadApi(threadId).catch(() => {});
      setConversations((prev) =>
        prev.map((c) => (c.threadId === threadId ? { ...c, unreadCount: 0 } : c))
      );
    }
  };

  const handleOpenMessageFromBooking = async (booking: BookingRecord) => {
    setActiveTab('messages');
    const existing = conversations.find(
      (c) =>
        c.bookingId === booking.id ||
        (c.propertyId === booking.propertyId && c.customerId === booking.customerId)
    );
    if (existing) {
      setDraftMessageBooking(null);
      await handleSelectThread(existing.threadId);
    } else {
      setDraftMessageBooking(booking);
      setSelectedThreadId(booking.id);
    }
  };

  const navItems: Array<{
    id: OwnerSectionTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'properties', label: 'Properties', icon: Building2, badge: properties.length || undefined },
    {
      id: 'bookings',
      label: 'Bookings',
      icon: CalendarCheck,
      badge: dashboard?.metrics.pendingBookingRequests || undefined,
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: MessageSquare,
      badge: unreadMessageCount || undefined,
    },
    {
      id: 'notifications',
      label: 'Alerts',
      icon: Bell,
      badge: unreadNotifCount || undefined,
    },
    { id: 'profile', label: 'Profile', icon: UserCircle2 },
  ];

  return (
    <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-cyan-300">
            Owner Workspace · {user.name}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Owner Portal &amp; <span className="text-[#00D9FF]">Property Manager</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-[#D5E6FF] hover:text-white hover:border-cyan-400/40"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              <span>Owner Guide</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAllOwnerData()}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-[#D5E6FF] hover:text-white hover:border-cyan-400/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setEditorTarget('new')}
            className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Add Property</span>
          </button>
        </div>
      </div>

      {!user.emailVerified && (
        <div className="rounded-2xl border border-amber-400/45 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <MailCheck className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-white">
                Verify your email before submitting listings for approval
              </div>
              <p className="text-[11px] text-amber-100/90 mt-0.5">
                You can draft properties, configure rooms, and upload photos now. Verified email is
                required before submitting a property to StayFinder moderation.
              </p>
            </div>
          </div>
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
                  onNotifyToast('Verification link sent to your email.');
                } catch (err) {
                  onNotifyToast(
                    err instanceof Error ? err.message : 'Unable to send verification email.'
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
                  onNotifyToast(
                    res.user.emailVerified
                      ? 'Email verified! You can now submit listings.'
                      : 'Still pending — click the link in your email first.'
                  );
                } catch (err) {
                  onNotifyToast(err instanceof Error ? err.message : 'Unable to refresh status.');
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
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-xs font-semibold transition-all ${
                active
                  ? 'sf-cta-gradient text-white shadow-[0_6px_22px_rgba(8,123,255,0.3)]'
                  : 'border border-white/15 bg-[#03102B]/75 text-[#B9C9E5] hover:border-cyan-400/40 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    active ? 'bg-black/30 text-white' : 'bg-cyan-500/20 text-cyan-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loadError && (
        <div className="rounded-2xl border border-rose-400/45 bg-rose-500/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-rose-200">{loadError}</div>
          <button
            type="button"
            onClick={() => void loadAllOwnerData()}
            className="rounded-xl border border-rose-300/40 bg-rose-500/20 px-4 py-1.5 text-xs font-semibold text-white self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {/* TAB 1: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <OwnerDashboardPanel
          dashboard={dashboard}
          loading={loading}
          onNavigateTab={setActiveTab}
          onCreateProperty={() => setEditorTarget('new')}
          onDecision={(b, d) => void handleDecideBooking(b.id, d)}
          onOpenThread={(threadId) => {
            setActiveTab('messages');
            void handleSelectThread(threadId);
          }}
        />
      )}

      {/* TAB 2: PROPERTIES */}
      {activeTab === 'properties' && (
        <div className="space-y-4">
          <div className="sf-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `All (${properties.length})`],
                  ['live', 'Published & Verified'],
                  ['pending', 'Pending Approval'],
                  ['draft', 'Drafts'],
                  ['paused', 'Paused'],
                  ['rejected', 'Rejected'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPropertyFilter(key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    propertyFilter === key
                      ? 'sf-cta-gradient text-white'
                      : 'border border-white/15 bg-white/5 text-[#B9C9E5] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loading && properties.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="sf-glass rounded-3xl h-72 animate-pulse bg-white/5" />
              ))}
            </div>
          ) : filteredProperties.length === 0 ? (
            <div className="sf-glass rounded-3xl p-10 text-center space-y-3">
              <Building2 className="h-9 w-9 text-cyan-300 mx-auto" />
              <div className="font-display text-base font-bold text-white">
                {properties.length === 0
                  ? 'No properties created yet'
                  : 'No properties match this status filter'}
              </div>
              <p className="text-xs text-[#9BB5DB] max-w-md mx-auto">
                Add a Visakhapatnam PG, hostel, flat, apartment, or stay, configure room inventory,
                and upload photos directly to Supabase Storage.
              </p>
              <button
                type="button"
                onClick={() => setEditorTarget('new')}
                className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white"
              >
                <Plus className="h-4 w-4" />
                <span>Add Property</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProperties.map((prop) => {
                const badge = getOwnerPropertyStatusBadge(
                  prop.listingStatus,
                  prop.verificationStatus
                );
                const coverUrl =
                  prop.coverImageUrl ||
                  prop.images[0]?.imageUrl ||
                  '/src/assets/images/owner_modern_villa_1795456434263.jpg';
                const minRoomPrice =
                  prop.rooms.length > 0
                    ? Math.min(...prop.rooms.map((r) => r.discountPrice ?? r.pricePerNight))
                    : null;
                const priceUnit = prop.rooms[0]?.billingUnit || 'night';

                return (
                  <div
                    key={prop.id}
                    className="sf-glass rounded-3xl overflow-hidden flex flex-col border border-white/15"
                  >
                    <div className="relative h-44 bg-[#03102B]">
                      <img
                        src={coverUrl}
                        alt={prop.title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#03102B] via-transparent to-black/35" />
                      <span
                        className={`absolute top-3 left-3 rounded-md border px-2.5 py-1 text-[10px] font-bold backdrop-blur-md ${badge.toneClass}`}
                      >
                        {badge.label}
                      </span>
                      <span className="absolute top-3 right-3 rounded-md border border-white/20 bg-black/60 px-2 py-0.5 text-[10px] text-cyan-200">
                        {prop.categoryName}
                      </span>
                      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 text-[#D5E6FF] font-medium truncate">
                          <MapPin className="h-3.5 w-3.5 text-[#00D9FF] shrink-0" />
                          {prop.neighborhood}, {prop.city}
                        </span>
                        {prop.reviewCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-white font-semibold shrink-0">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {prop.averageRating.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <h3 className="font-display text-base font-bold text-white line-clamp-1">
                          {prop.propertyName || prop.title}
                        </h3>
                        <div className="text-xs text-[#B9C9E5] tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            {minRoomPrice !== null ? (
                              <strong className="text-[#00D9FF]">
                                From {formatINR(minRoomPrice)}/{priceUnit}
                              </strong>
                            ) : (
                              <span className="text-amber-300">No rooms configured</span>
                            )}
                          </span>
                          <span>
                            {prop.rooms.length} room type{prop.rooms.length === 1 ? '' : 's'} ·{' '}
                            {prop.totalUnits} unit{prop.totalUnits === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9BB5DB] leading-snug">
                          {badge.hint}
                        </div>
                        {(prop.suspensionReason || prop.rejectionReason) && (
                          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-100 leading-snug">
                            <strong className="font-semibold">Admin Note:</strong>{' '}
                            {prop.suspensionReason || prop.rejectionReason}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 pt-1 border-t border-white/10">
                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditorTarget(prop)}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 py-1.5 text-[11px] font-semibold text-white hover:border-cyan-400/50"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoomsPropertyId(prop.id)}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
                          >
                            <BedDouble className="h-3 w-3" />
                            <span>Rooms ({prop.rooms.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGalleryPropertyId(prop.id)}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
                          >
                            <Camera className="h-3 w-3" />
                            <span>Photos ({prop.images.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewPropertyId(prop.id)}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 py-1.5 text-[11px] font-semibold text-[#D5E6FF] hover:text-white"
                          >
                            <Eye className="h-3 w-3" />
                            <span>View</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {(prop.listingStatus === 'draft' ||
                            prop.verificationStatus === 'rejected') && (
                            <button
                              type="button"
                              disabled={busyPropertyId === prop.id}
                              onClick={() => {
                                if (prop.rooms.length === 0) {
                                  onNotifyToast('Add at least one room before submitting for approval.');
                                  setRoomsPropertyId(prop.id);
                                  return;
                                }
                                void handlePropertyStatusAction(prop, 'submit');
                              }}
                              className="flex-1 sf-cta-gradient inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>
                                {busyPropertyId === prop.id
                                  ? 'Submitting...'
                                  : prop.verificationStatus === 'rejected'
                                    ? 'Resubmit for Approval'
                                    : 'Submit for Approval'}
                              </span>
                            </button>
                          )}

                          {prop.listingStatus === 'published' &&
                            prop.verificationStatus !== 'rejected' && (
                              <button
                                type="button"
                                disabled={busyPropertyId === prop.id}
                                onClick={() => void handlePropertyStatusAction(prop, 'pause')}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
                              >
                                <PauseCircle className="h-3.5 w-3.5" />
                                <span>{busyPropertyId === prop.id ? 'Updating...' : 'Pause Listing'}</span>
                              </button>
                            )}

                          {prop.listingStatus === 'unpublished' && (
                            <button
                              type="button"
                              disabled={busyPropertyId === prop.id}
                              onClick={() => void handlePropertyStatusAction(prop, 'resume')}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                            >
                              <PlayCircle className="h-3.5 w-3.5" />
                              <span>{busyPropertyId === prop.id ? 'Updating...' : 'Resume Listing'}</span>
                            </button>
                          )}

                          {prop.listingStatus === 'suspended' && (
                            <div className="flex-1 rounded-xl border border-rose-400/35 bg-rose-500/10 py-2 text-center text-[11px] font-semibold text-rose-200">
                              Moderation Hold
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setDeletePropertyTarget(prop)}
                            title="Delete property"
                            className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-2 text-rose-200 hover:bg-rose-500/25"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BOOKINGS */}
      {activeTab === 'bookings' && (
        <OwnerBookingsPanel
          bookings={bookings}
          activeFilter={bookingFilter}
          loading={loading}
          onChangeFilter={(nextFilter) => {
            setBookingFilter(nextFilter);
            void loadAllOwnerData(nextFilter);
          }}
          onDecideBooking={handleDecideBooking}
          onCancelBooking={handleCancelBooking}
          onMessageGuest={(bkg) => void handleOpenMessageFromBooking(bkg)}
        />
      )}

      {/* TAB 4: MESSAGES */}
      {activeTab === 'messages' && (
        <OwnerMessagesPanel
          ownerId={user.id}
          conversations={conversations}
          messages={messages}
          selectedThreadId={selectedThreadId}
          draftBooking={draftMessageBooking}
          loading={loading}
          onSelectThread={(threadId) => void handleSelectThread(threadId)}
          onSendMessage={async (payload) => {
            try {
              const res = await sendOwnerMessageApi(payload);
              setDraftMessageBooking(null);
              setSelectedThreadId(res.message.threadId);
              await loadAllOwnerData();
              onNotifyToast('Reply sent to guest.');
            } catch (err) {
              onNotifyToast(err instanceof Error ? err.message : 'Unable to send reply.');
            }
          }}
        />
      )}

      {/* TAB 5: NOTIFICATIONS */}
      {activeTab === 'notifications' && (
        <OwnerNotificationsPanel
          notifications={notifications}
          unreadCount={unreadNotifCount}
          loading={loading}
          onMarkSingleRead={async (id) => {
            await markOwnerNotificationReadApi(id);
            await loadAllOwnerData();
          }}
          onMarkAllRead={async () => {
            await markAllOwnerNotificationsReadApi();
            await loadAllOwnerData();
          }}
        />
      )}

      {/* TAB 6: PROFILE */}
      {activeTab === 'profile' && (
        <OwnerProfilePanel
          user={user}
          onUserUpdated={(updated) => {
            if (onUserUpdated) onUserUpdated(updated);
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {/* MODALS */}
      {editorTarget !== null && (
        <OwnerPropertyEditorModal
          property={editorTarget === 'new' ? null : editorTarget}
          categories={categories}
          neighborhoods={neighborhoods}
          onClose={() => setEditorTarget(null)}
          onSaved={async () => {
            await loadAllOwnerData();
            onPropertyPublished();
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {roomsProperty && (
        <OwnerRoomManagerModal
          property={roomsProperty}
          onClose={() => setRoomsPropertyId(null)}
          onUpdated={async () => {
            await loadAllOwnerData();
            onPropertyPublished();
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {galleryProperty && (
        <OwnerPhotoGalleryModal
          targetType="property"
          targetId={galleryProperty.id}
          targetName={galleryProperty.title}
          initialImages={galleryProperty.images}
          onClose={() => setGalleryPropertyId(null)}
          onUpdated={async () => {
            await loadAllOwnerData();
            onPropertyPublished();
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {previewProperty && (
        <OwnerPropertyPreviewModal
          property={previewProperty}
          onClose={() => setPreviewPropertyId(null)}
        />
      )}

      <OwnerConfirmDialog
        open={Boolean(deletePropertyTarget)}
        title={`Delete Property "${deletePropertyTarget?.title || ''}"?`}
        description="This permanently removes the property, its rooms, and all uploaded Supabase Storage photos. Properties with booking history or active guest holds cannot be deleted (pause the listing instead)."
        confirmLabel="Delete Property"
        destructive
        loading={deletingProperty}
        onConfirm={() => void handleConfirmDeleteProperty()}
        onCancel={() => setDeletePropertyTarget(null)}
      />
    </div>
  );
}
