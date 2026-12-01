import { useCallback, useEffect, useState } from 'react';
import { CreditCard, RefreshCw, Search, X } from 'lucide-react';
import { formatINR } from '../../lib/api';
import { fetchAdminPayments, updateAdminPaymentRefundApi } from '../../lib/adminApi';
import type { AdminPaymentItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';
import { isStepUpError } from './AdminMfaGateModal';

interface AdminPaymentsTabProps {
  onNotifyToast: (msg: string) => void;
  onRequestStepUp?: (retryAction: () => Promise<void>) => void;
}

export function AdminPaymentsTab({ onNotifyToast, onRequestStepUp }: AdminPaymentsTabProps) {
  const [query, setQuery] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [refundStatus, setRefundStatus] = useState('all');
  const [page, setPage] = useState(1);

  const [payments, setPayments] = useState<AdminPaymentItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [refundModal, setRefundModal] = useState<AdminPaymentItem | null>(null);
  const [nextRefundStatus, setNextRefundStatus] = useState<
    'requested' | 'approved' | 'refunded' | 'partially_refunded' | 'rejected'
  >('refunded');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminPayments({
        q: query,
        paymentStatus,
        refundStatus,
        page,
        limit: 20,
      });
      setPayments(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load payments.');
    } finally {
      setLoading(false);
    }
  }, [query, paymentStatus, refundStatus, page, onNotifyToast]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const handleOpenRefundModal = (p: AdminPaymentItem) => {
    setRefundModal(p);
    setNextRefundStatus('refunded');
    setRefundAmount(String(p.refundAmount > 0 ? p.refundAmount : p.amount));
    setRefundNotes(p.refundNotes || '');
  };

  const executeRefund = async (
    targetPayment: AdminPaymentItem,
    statusValue: 'requested' | 'approved' | 'refunded' | 'partially_refunded' | 'rejected',
    amountValue: number | undefined,
    notesValue: string
  ) => {
    setSaving(true);
    try {
      await updateAdminPaymentRefundApi(targetPayment.id, {
        refundStatus: statusValue,
        refundAmount: amountValue,
        notes: notesValue,
      });
      onNotifyToast(`Refund tracking updated for ${targetPayment.bookingReference}.`);
      setRefundModal(null);
      await loadPayments();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeRefund(targetPayment, statusValue, amountValue, notesValue));
        return;
      }
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update refund tracking.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModal) return;
    const trimmedNotes = refundNotes.trim();
    if (trimmedNotes.length < 5) {
      onNotifyToast('Please enter refund justification notes (min 5 characters).');
      return;
    }
    const parsedAmount = refundAmount.trim() ? Number(refundAmount) : undefined;
    await executeRefund(refundModal, nextRefundStatus, parsedAmount, trimmedNotes);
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
              placeholder="Transaction ref, booking ref, guest..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Payment Status</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="refunded">Refunded</option>
            <option value="failed">Failed</option>
          </select>
          <select
            value={refundStatus}
            onChange={(e) => {
              setRefundStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Refund Status</option>
            <option value="none">No Refund</option>
            <option value="requested">Requested</option>
            <option value="approved">Approved</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially Refunded</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => void loadPayments()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 self-start md:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh ({pagination.total})</span>
        </button>
      </div>

      <div className="sf-glass rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Transaction &amp; Booking</th>
                <th className="px-4 py-3">Guest</th>
                <th className="px-4 py-3">Paid Amount</th>
                <th className="px-4 py-3">Refund Tracking</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[#9BB5DB]">
                    {loading ? 'Loading payments...' : 'No payment records found.'}
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-white/5">
                    <td className="px-4 py-3">
                      <div className="font-mono text-[11px] font-semibold text-cyan-300">
                        {p.transactionReference || p.id.slice(0, 8)}
                      </div>
                      <div className="text-white font-semibold">
                        {p.propertyName} ({p.bookingReference})
                      </div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {p.paymentMethod || 'UPI'} · {p.paymentProvider || 'StayFinder'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-white">{p.customerName}</div>
                      <div className="text-[11px] text-[#9BB5DB]">{p.customerEmail}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="font-bold text-emerald-300">{formatINR(p.amount)}</div>
                      <div className="text-[11px] text-[#9BB5DB] capitalize">{p.paymentStatus}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-[#D5E6FF] capitalize">
                        {p.refundStatus.replace(/_/g, ' ')}
                      </div>
                      {p.refundAmount > 0 && (
                        <div className="text-[11px] text-amber-200 mt-0.5 tabular-nums">
                          Refund: {formatINR(p.refundAmount)}
                        </div>
                      )}
                      {p.refundNotes && (
                        <div className="text-[10px] text-[#9BB5DB] max-w-xs truncate">
                          {p.refundNotes}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleOpenRefundModal(p)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        <span>Update Refund</span>
                      </button>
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

      {refundModal && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRefund}
            className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                Refund Tracking · {refundModal.bookingReference}
              </h3>
              <button
                type="button"
                onClick={() => setRefundModal(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="text-xs text-[#B9C9E5]">
              Paid total: <strong className="text-white">{formatINR(refundModal.amount)}</strong> by{' '}
              {refundModal.customerName}
            </div>
            <div>
              <label className="block text-xs text-[#D5E6FF] mb-1">Refund Status</label>
              <select
                value={nextRefundStatus}
                onChange={(e) =>
                  setNextRefundStatus(
                    e.target.value as
                      | 'requested'
                      | 'approved'
                      | 'refunded'
                      | 'partially_refunded'
                      | 'rejected'
                  )
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              >
                <option value="requested">Requested</option>
                <option value="approved">Approved</option>
                <option value="refunded">Refunded (Full)</option>
                <option value="partially_refunded">Partially Refunded</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#D5E6FF] mb-1">Refund Amount (INR)</label>
              <input
                type="number"
                min={0}
                max={refundModal.amount}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#D5E6FF] mb-1">Audit Notes *</label>
              <textarea
                required
                rows={3}
                value={refundNotes}
                onChange={(e) => setRefundNotes(e.target.value)}
                placeholder="Reason, settlement ref, or refund notes..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundModal(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white"
              >
                {saving ? 'Saving...' : 'Save Refund Update'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
