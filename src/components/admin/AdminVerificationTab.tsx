import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  BedDouble,
  CheckCircle2,
  Eye,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  fetchAdminProperties,
  fetchAdminPropertyDetail,
  moderateAdminPropertyApi,
} from '../../lib/adminApi';
import type { AdminPropertyDetail, AdminPropertyListItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminVerificationTabProps {
  onNotifyToast: (msg: string) => void;
  onDataChanged?: () => void;
}

export function AdminVerificationTab({
  onNotifyToast,
  onDataChanged,
}: AdminVerificationTabProps) {
  const [statusFilter, setStatusFilter] = useState<'pending' | 'verified' | 'rejected' | 'suspended' | 'all'>('pending');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminPropertyListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailProperty, setDetailProperty] = useState<AdminPropertyDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [reasonModal, setReasonModal] = useState<{
    property: AdminPropertyListItem;
    action: 'reject' | 'suspend';
  } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [notesText, setNotesText] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminProperties({
        q: query,
        verificationStatus:
          statusFilter === 'suspended' || statusFilter === 'all' ? undefined : statusFilter,
        listingStatus: statusFilter === 'suspended' ? 'suspended' : undefined,
        page,
        limit: 15,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification queue.');
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, page]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleOpenInspect = async (propertyId: string) => {
    setDetailLoading(true);
    try {
      const detail = await fetchAdminPropertyDetail(propertyId);
      setDetailProperty(detail);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load property details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleQuickAction = async (
    property: AdminPropertyListItem,
    action: 'approve' | 'restore',
    reason?: string
  ) => {
    setSubmittingId(property.id);
    try {
      const updated = await moderateAdminPropertyApi(property.id, action, { reason });
      onNotifyToast(
        action === 'approve'
          ? `${property.propertyName} approved and verified.`
          : `${property.propertyName} restored.`
      );
      if (detailProperty?.id === property.id) {
        setDetailProperty(updated);
      }
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Moderation update failed.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleSubmitReasonModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonModal) return;
    if (reasonText.trim().length < 5) {
      onNotifyToast('Please provide a clear moderation reason (at least 5 characters).');
      return;
    }
    setSubmittingId(reasonModal.property.id);
    try {
      const updated = await moderateAdminPropertyApi(reasonModal.property.id, reasonModal.action, {
        reason: reasonText.trim(),
        notes: notesText.trim() || undefined,
      });
      onNotifyToast(
        reasonModal.action === 'reject'
          ? `${reasonModal.property.propertyName} rejected.`
          : `${reasonModal.property.propertyName} suspended from public search.`
      );
      if (detailProperty?.id === reasonModal.property.id) {
        setDetailProperty(updated);
      }
      setReasonModal(null);
      setReasonText('');
      setNotesText('');
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Moderation update failed.');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & Search Bar */}
      <div className="sf-glass rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['pending', 'Pending Approval'],
              ['verified', 'Verified'],
              ['rejected', 'Rejected'],
              ['suspended', 'Suspended'],
              ['all', 'All Properties'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStatusFilter(key);
                setPage(1);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === key
                  ? 'sf-cta-gradient text-white'
                  : 'border border-white/15 bg-white/5 text-[#B9C9E5] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search property, owner, area..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7E9AC4] focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="rounded-xl border border-white/15 bg-white/5 p-2 text-cyan-200 hover:border-cyan-400/50"
            title="Refresh queue"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="sf-glass rounded-2xl h-28 animate-pulse bg-white/5" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="sf-glass rounded-3xl p-10 text-center space-y-2">
          <ShieldCheck className="h-9 w-9 text-cyan-300 mx-auto" />
          <div className="font-display text-base font-bold text-white">
            No properties in this verification filter
          </div>
          <p className="text-xs text-[#9BB5DB]">
            Properties submitted by owners for review appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((prop) => (
            <div
              key={prop.id}
              className="sf-glass rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <img
                  src={prop.coverImageUrl || '/src/assets/images/owner_modern_villa_1795456434263.jpg'}
                  alt={prop.propertyName}
                  className="h-20 w-28 rounded-xl object-cover shrink-0 bg-[#03102B]"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                      {prop.propertyName}
                    </h3>
                    <span className="rounded-md border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                      {prop.verificationStatus}
                    </span>
                    <span className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-[#D5E6FF]">
                      {prop.listingStatus}
                    </span>
                  </div>
                  <div className="text-xs text-[#B9C9E5] flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-cyan-300" />
                      {prop.neighborhood}, {prop.city}
                    </span>
                    <span>{prop.categoryName}</span>
                    <span>
                      {prop.roomsCount} rooms ({prop.totalUnits} units) · From{' '}
                      {formatINR(prop.minPrice)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9BB5DB]">
                    Owner: <strong className="text-white">{prop.ownerName}</strong> ({prop.ownerEmail})
                  </div>
                  {(prop.rejectionReason || prop.suspensionReason) && (
                    <div className="text-[11px] text-rose-200 bg-rose-500/10 border border-rose-400/30 rounded-lg px-2.5 py-1 inline-block">
                      Reason: {prop.suspensionReason || prop.rejectionReason}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleOpenInspect(prop.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:border-cyan-400/50"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Inspect</span>
                </button>

                {prop.verificationStatus !== 'verified' && (
                  <button
                    type="button"
                    disabled={submittingId === prop.id}
                    onClick={() => void handleQuickAction(prop, 'approve')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Approve</span>
                  </button>
                )}

                {prop.verificationStatus !== 'rejected' && (
                  <button
                    type="button"
                    disabled={submittingId === prop.id}
                    onClick={() => {
                      setReasonModal({ property: prop, action: 'reject' });
                      setReasonText('');
                      setNotesText('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-60"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Reject</span>
                  </button>
                )}

                {prop.listingStatus === 'suspended' ? (
                  <button
                    type="button"
                    disabled={submittingId === prop.id}
                    onClick={() => void handleQuickAction(prop, 'restore', 'Compliance verified and restored')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submittingId === prop.id}
                    onClick={() => {
                      setReasonModal({ property: prop, action: 'suspend' });
                      setReasonText('');
                      setNotesText('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Suspend</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} properties)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white disabled:opacity-40"
            >
              Previous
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

      {/* Moderation Reason Modal */}
      {reasonModal && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReasonModal}
            className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                {reasonModal.action === 'reject' ? 'Reject Property Submission' : 'Suspend Property'}
              </h3>
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#B9C9E5]">
              Property: <strong className="text-white">{reasonModal.property.propertyName}</strong>.
              This reason will be logged in the audit trail and shown to the owner.
            </p>
            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Required Moderation Reason *
              </label>
              <textarea
                required
                rows={3}
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                placeholder="Explain compliance issue, missing verification, or policy violation..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Internal Moderation Notes (Optional)
              </label>
              <input
                type="text"
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder="Notes for admin team..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(submittingId)}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {submittingId ? 'Submitting...' : reasonModal.action === 'reject' ? 'Confirm Rejection' : 'Confirm Suspension'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Property Full Inspection Modal */}
      {(detailProperty || detailLoading) && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl sf-glass-glow p-6 space-y-5">
            {detailLoading && !detailProperty ? (
              <div className="py-16 text-center text-xs text-[#9BB5DB]">
                Loading complete property inspection details...
              </div>
            ) : detailProperty ? (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-white">
                      {detailProperty.propertyName}
                    </h2>
                    <div className="text-xs text-[#9BB5DB] mt-1">
                      {detailProperty.neighborhood}, {detailProperty.city} · {detailProperty.address}
                    </div>
                    <div className="text-xs text-cyan-200 mt-1">
                      Owner: {detailProperty.ownerName} ({detailProperty.ownerEmail}
                      {detailProperty.ownerPhone ? ` · ${detailProperty.ownerPhone}` : ''})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailProperty(null)}
                    className="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Photos */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-white">
                    Gallery ({detailProperty.images.length} images)
                  </div>
                  {detailProperty.images.length === 0 ? (
                    <p className="text-xs text-[#9BB5DB]">No gallery photos uploaded.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {detailProperty.images.map((img) => (
                        <div key={img.id} className="relative rounded-xl overflow-hidden h-28 bg-[#03102B]">
                          <img
                            src={img.imageUrl}
                            alt={img.caption || detailProperty.propertyName}
                            className="h-full w-full object-cover"
                          />
                          {img.isCover && (
                            <span className="absolute top-1.5 left-1.5 rounded bg-cyan-500/80 px-1.5 py-0.5 text-[9px] font-bold text-[#020D24]">
                              COVER
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Description & Amenities */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 space-y-2">
                    <div className="text-xs font-semibold text-cyan-200">Description &amp; Rules</div>
                    <p className="text-xs text-[#D5E6FF] leading-relaxed">
                      {detailProperty.description || 'No description provided.'}
                    </p>
                    {detailProperty.rules.length > 0 && (
                      <ul className="list-disc pl-4 text-[11px] text-[#9BB5DB] space-y-0.5">
                        {detailProperty.rules.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 space-y-2">
                    <div className="text-xs font-semibold text-cyan-200">
                      Amenities &amp; Policies
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {detailProperty.amenities.map((a) => (
                        <span
                          key={a}
                          className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-[#D5E6FF]"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] text-[#9BB5DB] pt-1">
                      Booking mode: <strong className="text-white">{detailProperty.bookingMode}</strong> ·
                      Deposit: <strong className="text-white">{formatINR(detailProperty.securityDeposit)}</strong>
                    </div>
                  </div>
                </div>

                {/* Rooms */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-white">
                    Configured Rooms ({detailProperty.rooms.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {detailProperty.rooms.map((rm) => (
                      <div
                        key={rm.id}
                        className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-bold text-white flex items-center gap-1.5">
                            <BedDouble className="h-3.5 w-3.5 text-cyan-300" />
                            {rm.roomName}
                          </div>
                          <div className="text-[11px] text-[#9BB5DB]">
                            Cap: {rm.capacity} · Units: {rm.totalUnits} · {rm.billingUnit}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-bold text-cyan-300">
                            {formatINR(rm.discountPrice ?? rm.pricePerNight)}
                          </div>
                          <div className="text-[10px] text-[#9BB5DB]">
                            {rm.isAvailable ? 'Available' : 'Unavailable'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Moderation History */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-white">Moderation History</div>
                  {detailProperty.moderationHistory.length === 0 ? (
                    <p className="text-xs text-[#9BB5DB]">No moderation decisions recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailProperty.moderationHistory.map((h) => (
                        <div
                          key={h.id}
                          className="rounded-xl border border-white/10 bg-[#03102B]/70 p-3 text-xs space-y-1"
                        >
                          <div className="flex justify-between">
                            <span className="font-bold uppercase text-cyan-200">{h.action}</span>
                            <span className="text-[11px] text-[#9BB5DB]">
                              {h.adminName} · {new Date(h.createdAt).toLocaleString('en-IN')}
                            </span>
                          </div>
                          {h.reason && <div className="text-[#D5E6FF]">Reason: {h.reason}</div>}
                          {h.notes && <div className="text-[#9BB5DB]">Notes: {h.notes}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
