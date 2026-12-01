import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Eye, RefreshCw, RotateCcw, Search, X, XCircle } from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  fetchAdminProperties,
  fetchAdminPropertyDetail,
  moderateAdminPropertyApi,
} from '../../lib/adminApi';
import type { AdminPropertyDetail, AdminPropertyListItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminPropertiesTabProps {
  categories: string[];
  neighborhoods: string[];
  onNotifyToast: (msg: string) => void;
  onDataChanged?: () => void;
}

export function AdminPropertiesTab({
  categories,
  neighborhoods,
  onNotifyToast,
  onDataChanged,
}: AdminPropertiesTabProps) {
  const [query, setQuery] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('all');
  const [listingStatus, setListingStatus] = useState('all');
  const [neighborhood, setNeighborhood] = useState('all');
  const [category, setCategory] = useState('all');
  const [bookingMode, setBookingMode] = useState('all');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminPropertyListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AdminPropertyDetail | null>(null);
  const [reasonPrompt, setReasonPrompt] = useState<{
    id: string;
    name: string;
    action: 'reject' | 'suspend';
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadProperties = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminProperties({
        q: query,
        verificationStatus,
        listingStatus,
        neighborhood,
        category,
        bookingMode,
        page,
        limit: 15,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load platform properties.');
    } finally {
      setLoading(false);
    }
  }, [query, verificationStatus, listingStatus, neighborhood, category, bookingMode, page, onNotifyToast]);

  useEffect(() => {
    void loadProperties();
  }, [loadProperties]);

  const handleAction = async (
    id: string,
    name: string,
    action: 'approve' | 'reject' | 'suspend' | 'restore',
    reason?: string
  ) => {
    setSubmittingId(id);
    try {
      const updated = await moderateAdminPropertyApi(id, action, { reason });
      onNotifyToast(`${name} updated (${action}).`);
      if (detail?.id === id) setDetail(updated);
      await loadProperties();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update property.');
    } finally {
      setSubmittingId(null);
    }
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
            placeholder="Search property, owner, email..."
            className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <select
          value={verificationStatus}
          onChange={(e) => {
            setVerificationStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">All Verification</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
        </select>

        <select
          value={listingStatus}
          onChange={(e) => {
            setListingStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">All Listing Status</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="unpublished">Paused</option>
          <option value="suspended">Suspended</option>
        </select>

        <select
          value={neighborhood}
          onChange={(e) => {
            setNeighborhood(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">All Areas</option>
          {neighborhoods.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadProperties()}
            className="rounded-xl border border-white/15 bg-white/5 px-2.5 text-cyan-200 hover:border-cyan-400/50"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="lg:col-span-6 flex items-center justify-between text-[11px] text-[#9BB5DB]">
          <div className="flex items-center gap-2">
            <span>Booking Mode:</span>
            {(['all', 'instant', 'owner_approval'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setBookingMode(m);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1 ${
                  bookingMode === m
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'bg-white/5 text-[#9BB5DB]'
                }`}
              >
                {m === 'all' ? 'All' : m === 'instant' ? 'Instant' : 'Owner Approval'}
              </button>
            ))}
          </div>
          <span>{pagination.total} properties found</span>
        </div>
      </div>

      <div className="sf-glass rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Property</th>
                <th className="px-4 py-3">Owner</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Inventory / Price</th>
                <th className="px-4 py-3">Bookings</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#9BB5DB]">
                    {loading ? 'Loading properties...' : 'No properties match your filters.'}
                  </td>
                </tr>
              ) : (
                items.map((p) => (
                  <tr key={p.id} className="hover:bg-white/5">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{p.propertyName}</div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {p.neighborhood} · {p.categoryName} · {p.bookingMode}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-white">{p.ownerName}</div>
                      <div className="text-[11px] text-[#9BB5DB]">{p.ownerEmail}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <span className="rounded bg-cyan-500/15 border border-cyan-400/30 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                          {p.verificationStatus}
                        </span>
                        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-[#D5E6FF]">
                          {p.listingStatus}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="text-white font-semibold">{formatINR(p.minPrice)}</div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {p.roomsCount} rooms · {p.totalUnits} units
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-[#D5E6FF]">
                      {p.bookingsCount} · ★ {p.averageRating.toFixed(1)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const full = await fetchAdminPropertyDetail(p.id);
                              setDetail(full);
                            } catch (err) {
                              onNotifyToast(
                                err instanceof Error ? err.message : 'Unable to load details.'
                              );
                            }
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-white hover:border-cyan-400/50"
                          title="Inspect"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {p.verificationStatus !== 'verified' && (
                          <button
                            type="button"
                            disabled={submittingId === p.id}
                            onClick={() => void handleAction(p.id, p.propertyName, 'approve')}
                            className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 p-1.5 text-emerald-200"
                            title="Approve"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {p.verificationStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={submittingId === p.id}
                            onClick={() => {
                              setReasonPrompt({ id: p.id, name: p.propertyName, action: 'reject' });
                              setReasonInput('');
                            }}
                            className="rounded-lg border border-rose-400/40 bg-rose-500/15 p-1.5 text-rose-200"
                            title="Reject"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {p.listingStatus === 'suspended' ? (
                          <button
                            type="button"
                            disabled={submittingId === p.id}
                            onClick={() =>
                              void handleAction(
                                p.id,
                                p.propertyName,
                                'restore',
                                'Restored by administrator'
                              )
                            }
                            className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 p-1.5 text-cyan-200"
                            title="Restore"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={submittingId === p.id}
                            onClick={() => {
                              setReasonPrompt({ id: p.id, name: p.propertyName, action: 'suspend' });
                              setReasonInput('');
                            }}
                            className="rounded-lg border border-amber-400/40 bg-amber-500/15 p-1.5 text-amber-200"
                            title="Suspend"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
          <span>
            Page {pagination.page} of {pagination.totalPages}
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

      {reasonPrompt && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white capitalize">
                {reasonPrompt.action} {reasonPrompt.name}
              </h3>
              <button
                type="button"
                onClick={() => setReasonPrompt(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Enter moderation reason (minimum 5 characters)..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReasonPrompt(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (reasonInput.trim().length < 5) {
                    onNotifyToast('Moderation reason must be at least 5 characters.');
                    return;
                  }
                  const target = reasonPrompt;
                  setReasonPrompt(null);
                  void handleAction(target.id, target.name, target.action, reasonInput.trim());
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">{detail.propertyName}</h3>
                <p className="text-xs text-[#9BB5DB]">
                  {detail.neighborhood}, {detail.city} · Owner: {detail.ownerName} ({detail.ownerEmail})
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
            <p className="text-xs text-[#D5E6FF]">{detail.description || 'No description.'}</p>
            <div className="text-xs text-[#9BB5DB]">
              Rooms: {detail.rooms.length} · Images: {detail.images.length} · Moderation Events:{' '}
              {detail.moderationHistory.length}
            </div>
            {detail.moderationHistory.length > 0 && (
              <div className="space-y-2">
                {detail.moderationHistory.map((h) => (
                  <div key={h.id} className="rounded-xl border border-white/10 bg-[#03102B]/70 p-3 text-xs">
                    <div className="flex justify-between">
                      <span className="font-semibold uppercase text-cyan-200">{h.action}</span>
                      <span className="text-[#9BB5DB]">
                        {h.adminName} · {new Date(h.createdAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    {h.reason && <div className="text-[#D5E6FF] mt-1">{h.reason}</div>}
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
