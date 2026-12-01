import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, RefreshCw, Search, Star, X } from 'lucide-react';
import { fetchAdminReviews, moderateAdminReviewApi } from '../../lib/adminApi';
import type { AdminReviewItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminReviewsTabProps {
  onNotifyToast: (msg: string) => void;
  onDataChanged?: () => void;
}

export function AdminReviewsTab({ onNotifyToast, onDataChanged }: AdminReviewsTabProps) {
  const [query, setQuery] = useState('');
  const [visibility, setVisibility] = useState('all');
  const [rating, setRating] = useState('0');
  const [page, setPage] = useState(1);

  const [reviews, setReviews] = useState<AdminReviewItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [hideTarget, setHideTarget] = useState<AdminReviewItem | null>(null);
  const [hideReason, setHideReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminReviews({
        q: query,
        visibility,
        rating: Number(rating) || undefined,
        page,
        limit: 20,
      });
      setReviews(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load reviews.');
    } finally {
      setLoading(false);
    }
  }, [query, visibility, rating, page, onNotifyToast]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const handleModerate = async (
    review: AdminReviewItem,
    action: 'hide' | 'restore',
    reason?: string
  ) => {
    setBusyId(review.id);
    try {
      const res = await moderateAdminReviewApi(review.id, action, reason);
      onNotifyToast(
        action === 'hide'
          ? `Review hidden. Property rating updated to ${res.averageRating}/5 (${res.reviewCount}).`
          : `Review restored. Property rating updated to ${res.averageRating}/5.`
      );
      await loadReviews();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to moderate review.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="sf-glass rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative w-64">
            <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search review text, property, guest..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={visibility}
            onChange={(e) => {
              setVisibility(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
          >
            <option value="all">All Reviews</option>
            <option value="visible">Visible</option>
            <option value="hidden">Hidden</option>
          </select>
          <select
            value={rating}
            onChange={(e) => {
              setRating(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
          >
            <option value="0">All Ratings</option>
            <option value="5">5 Stars</option>
            <option value="4">4 Stars</option>
            <option value="3">3 Stars</option>
            <option value="2">2 Stars</option>
            <option value="1">1 Star</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadReviews()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 self-start md:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh ({pagination.total})</span>
        </button>
      </div>

      {reviews.length === 0 ? (
        <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
          {loading ? 'Loading reviews...' : 'No reviews match this filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div
              key={r.id}
              className={`sf-glass rounded-2xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                r.isHidden ? 'opacity-75 border-rose-400/35' : ''
              }`}
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-white">{r.propertyName}</span>
                  <span className="text-[11px] text-[#9BB5DB]">({r.neighborhood})</span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {r.rating}/5
                  </span>
                  {r.isHidden && (
                    <span className="rounded-md bg-rose-500/20 border border-rose-400/40 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                      HIDDEN
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#D5E6FF] leading-relaxed">{r.comment}</p>
                <div className="text-[11px] text-[#9BB5DB]">
                  By {r.customerName} ({r.customerEmail}) ·{' '}
                  {new Date(r.createdAt).toLocaleDateString('en-IN')}
                  {r.moderationReason && (
                    <span className="text-rose-200 ml-2">· Reason: {r.moderationReason}</span>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {r.isHidden ? (
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void handleModerate(r, 'restore', 'Restored by administrator')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Restore Review</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => {
                      setHideTarget(r);
                      setHideReason('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Hide Review</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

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

      {hideTarget && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Hide Review</h3>
              <button
                type="button"
                onClick={() => setHideTarget(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#B9C9E5]">
              Hiding preserves the original guest text and rating in the database while removing it
              from public property displays and recalculating average rating.
            </p>
            <textarea
              rows={3}
              value={hideReason}
              onChange={(e) => setHideReason(e.target.value)}
              placeholder="Moderation reason (min 5 characters)..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHideTarget(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hideReason.trim().length < 5) {
                    onNotifyToast('Moderation reason must be at least 5 characters.');
                    return;
                  }
                  const target = hideTarget;
                  setHideTarget(null);
                  void handleModerate(target, 'hide', hideReason.trim());
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Hide Review
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
