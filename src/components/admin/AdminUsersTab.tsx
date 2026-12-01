import { useCallback, useEffect, useState } from 'react';
import { Ban, Eye, RefreshCw, RotateCcw, Search, Shield, UserX, X } from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  fetchAdminUserDetail,
  fetchAdminUsers,
  revokeAdminUserSessionsApi,
  updateAdminUserStatusApi,
} from '../../lib/adminApi';
import { isStepUpError } from './AdminMfaGateModal';
import type { AdminUserDetail, AdminUserListItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminUsersTabProps {
  currentAdminUserId: string;
  onNotifyToast: (msg: string) => void;
  onRequestStepUp?: (retryAction: () => Promise<void>) => void;
}

export function AdminUsersTab({
  currentAdminUserId,
  onNotifyToast,
  onRequestStepUp,
}: AdminUsersTabProps) {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);

  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<AdminUserListItem | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<AdminUserListItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminUsers({ q: query, role, status, page, limit: 20 });
      setUsers(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, [query, role, status, page, onNotifyToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleOpenDetail = async (userId: string) => {
    try {
      const data = await fetchAdminUserDetail(userId);
      setDetail(data);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load user profile.');
    }
  };

  const executeSuspend = async (reasonText: string) => {
    if (!suspendTarget) return;
    setBusyId(suspendTarget.id);
    try {
      const updated = await updateAdminUserStatusApi(
        suspendTarget.id,
        'suspend',
        reasonText
      );
      onNotifyToast(`Suspended account ${suspendTarget.email}.`);
      if (detail?.user.id === suspendTarget.id) setDetail(updated);
      setSuspendTarget(null);
      setSuspendReason('');
      await loadUsers();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeSuspend(reasonText));
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to suspend user.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSuspendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendTarget) return;
    if (suspendReason.trim().length < 5) {
      onNotifyToast('Please provide a suspension reason (min 5 characters).');
      return;
    }
    await executeSuspend(suspendReason.trim());
  };

  const handleRestore = async (u: AdminUserListItem) => {
    setBusyId(u.id);
    try {
      const updated = await updateAdminUserStatusApi(
        u.id,
        'restore',
        'Restored by platform administrator'
      );
      onNotifyToast(`Restored account ${u.email}.`);
      if (detail?.user.id === u.id) setDetail(updated);
      await loadUsers();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => handleRestore(u));
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to restore user.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const executeRevokeSessions = async (target: AdminUserListItem, reasonText: string) => {
    setBusyId(target.id);
    try {
      const res = await revokeAdminUserSessionsApi(target.id, reasonText);
      onNotifyToast(
        `Revoked active sessions for ${target.email} (${res.firebaseRevoked ? 'Firebase + DB' : 'DB cutoff'}).`
      );
      setRevokeTarget(null);
      setRevokeReason('');
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeRevokeSessions(target, reasonText));
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to revoke active sessions.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    if (revokeReason.trim().length < 4) {
      onNotifyToast('Provide a session revocation reason (min 4 characters).');
      return;
    }
    await executeRevokeSessions(revokeTarget, revokeReason.trim());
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
              placeholder="Search name, email, phone..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Roles</option>
            <option value="customer">Customer</option>
            <option value="owner">Property Owner</option>
            <option value="admin">Administrators</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadUsers()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 hover:border-cyan-400/50 self-start md:self-auto"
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
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Account Status</th>
                <th className="px-4 py-3">Activity</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[#9BB5DB]">
                    {loading ? 'Loading users...' : 'No user accounts match this filter.'}
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentAdminUserId;
                  return (
                    <tr key={u.id} className="hover:bg-white/5">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white flex items-center gap-1.5">
                          <span>{u.fullName}</span>
                          {u.isAdmin && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                              <Shield className="h-2.5 w-2.5" />
                              {u.isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#9BB5DB]">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 capitalize text-[#D5E6FF]">{u.role}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                            u.accountStatus === 'suspended'
                              ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                              : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                          }`}
                        >
                          {u.accountStatus}
                        </span>
                        {u.suspendedReason && (
                          <div className="text-[10px] text-rose-200/90 mt-1 max-w-xs truncate">
                            {u.suspendedReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-[#B9C9E5] tabular-nums">
                        {u.propertiesCount} stays · {u.bookingsCount} bookings · {u.reviewsCount} reviews
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleOpenDetail(u.id)}
                            className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:border-cyan-400/50 inline-flex items-center gap-1"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Inspect</span>
                          </button>
                          {u.accountStatus === 'suspended' ? (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => void handleRestore(u)}
                              className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === u.id || isSelf}
                              onClick={() => {
                                setSuspendTarget(u);
                                setSuspendReason('');
                              }}
                              title={isSelf ? 'Cannot suspend your own admin account' : 'Suspend user'}
                              className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 inline-flex items-center gap-1 disabled:opacity-35"
                            >
                              <Ban className="h-3 w-3" />
                              <span>Suspend</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === u.id || isSelf}
                            onClick={() => {
                              setRevokeTarget(u);
                              setRevokeReason('');
                            }}
                            title={isSelf ? 'Use Sign Out to end your own session' : 'Force logout all active sessions'}
                            className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-1.5 text-[11px] font-semibold text-amber-200 inline-flex items-center gap-1 disabled:opacity-35"
                          >
                            <UserX className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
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

      {suspendTarget && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSuspendSubmit}
            className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Suspend User Account</h3>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#B9C9E5]">
              Suspending <strong className="text-white">{suspendTarget.fullName}</strong> (
              {suspendTarget.email}) blocks API access and hides their access until restored.
            </p>
            <textarea
              required
              rows={3}
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Required suspension reason..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyId)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Confirm Suspend
              </button>
            </div>
          </form>
        </div>
      )}

      {revokeTarget && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRevokeSubmit}
            className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                Revoke Active User Sessions
              </h3>
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#B9C9E5]">
              Forces immediate token rejection for <strong className="text-white">{revokeTarget.email}</strong> across
              Firebase &amp; StayFinder without suspending the account.
            </p>
            <textarea
              required
              rows={2}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Required audit reason (min 4 characters)..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyId)}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Revoke Sessions
              </button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-white">{detail.user.fullName}</h3>
                <p className="text-xs text-[#9BB5DB]">
                  {detail.user.email} · {detail.user.role} · Status: {detail.user.accountStatus}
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 space-y-2">
                <div className="text-xs font-semibold text-cyan-200">
                  Properties ({detail.properties.length})
                </div>
                {detail.properties.length === 0 ? (
                  <p className="text-xs text-[#9BB5DB]">No properties owned.</p>
                ) : (
                  detail.properties.map((p) => (
                    <div key={p.id} className="text-xs border-b border-white/10 pb-1.5">
                      <div className="text-white font-semibold">{p.name}</div>
                      <div className="text-[11px] text-[#9BB5DB]">
                        {p.neighborhood} · {p.listingStatus} / {p.verificationStatus}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 space-y-2">
                <div className="text-xs font-semibold text-cyan-200">
                  Recent Bookings ({detail.bookings.length})
                </div>
                {detail.bookings.length === 0 ? (
                  <p className="text-xs text-[#9BB5DB]">No bookings yet.</p>
                ) : (
                  detail.bookings.slice(0, 6).map((b) => (
                    <div key={b.id} className="text-xs border-b border-white/10 pb-1.5 flex justify-between">
                      <div>
                        <div className="text-white font-semibold">{b.propertyName}</div>
                        <div className="text-[11px] text-[#9BB5DB]">
                          {b.referenceCode} · {b.bookingStatus}
                        </div>
                      </div>
                      <div className="font-semibold text-cyan-200">{formatINR(b.totalAmount)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
