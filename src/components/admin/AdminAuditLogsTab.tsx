import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, ScrollText, Search } from 'lucide-react';
import { fetchAdminAuditLogs } from '../../lib/adminApi';
import type { AdminAuditLogItem } from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminAuditLogsTabProps {
  onNotifyToast: (msg: string) => void;
}

export function AdminAuditLogsTab({ onNotifyToast }: AdminAuditLogsTabProps) {
  const [query, setQuery] = useState('');
  const [entityType, setEntityType] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [logs, setLogs] = useState<AdminAuditLogItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminAuditLogs({
        q: query,
        entityType,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 25,
      });
      setLogs(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [query, entityType, dateFrom, dateTo, page, onNotifyToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="sf-glass rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search action, entity ID, reason, admin..."
            className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white"
          />
        </div>

        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
        >
          <option value="all">All Entity Types</option>
          <option value="property">Property</option>
          <option value="user">User</option>
          <option value="booking">Booking</option>
          <option value="payment">Payment</option>
          <option value="review">Review</option>
          <option value="support_ticket">Support Ticket</option>
          <option value="platform_setting">Platform Settings</option>
          <option value="category">Category</option>
          <option value="neighborhood">Neighborhood</option>
          <option value="notification">Broadcast Notification</option>
          <option value="admin_user">Admin Access</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
        />

        <div className="flex gap-2">
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="rounded-xl border border-white/15 bg-white/5 px-2.5 text-cyan-200"
            title="Refresh logs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="sf-glass rounded-3xl p-4 space-y-2">
        <div className="flex items-center justify-between text-xs text-[#9BB5DB] pb-2 border-b border-white/10">
          <span className="inline-flex items-center gap-1.5 text-cyan-200 font-semibold">
            <ScrollText className="h-3.5 w-3.5" />
            Immutable Append-Only Administrative Audit Trail
          </span>
          <span>{pagination.total} entries</span>
        </div>

        {logs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9BB5DB]">
            {loading ? 'Loading audit trail...' : 'No audit log entries match your filter.'}
          </div>
        ) : (
          logs.map((entry) => {
            const expanded = expandedId === entry.id;
            return (
              <div
                key={entry.id}
                className="rounded-2xl border border-white/10 bg-[#03102B]/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-white/5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {expanded ? (
                      <ChevronDown className="h-4 w-4 text-cyan-300 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#9BB5DB] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-cyan-300">{entry.action}</span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#D5E6FF]">
                          {entry.entityType}
                        </span>
                        {entry.entityId && (
                          <span className="font-mono text-[10px] text-[#9BB5DB]">
                            {entry.entityId}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#B9C9E5] mt-0.5 truncate">
                        Actor: {entry.adminEmail || entry.adminName || 'System'}
                        {entry.reason ? ` · Reason: ${entry.reason}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[#9BB5DB] shrink-0">
                    {new Date(entry.createdAt).toLocaleString('en-IN')}
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-white/10 p-4 space-y-3 bg-[#020D24]/80 text-[11px]">
                    <div className="flex flex-wrap gap-4 text-[#9BB5DB]">
                      <span>Correlation ID: {entry.correlationId || '—'}</span>
                      <span>IP Address: {entry.ipAddress || '—'}</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <div className="text-rose-200 font-semibold mb-1">Previous State</div>
                        <pre className="rounded-xl border border-white/10 bg-black/40 p-2.5 overflow-x-auto text-[10px] text-[#C7D7F2] font-mono">
                          {JSON.stringify(entry.previousState ?? {}, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <div className="text-emerald-200 font-semibold mb-1">New State</div>
                        <pre className="rounded-xl border border-white/10 bg-black/40 p-2.5 overflow-x-auto text-[10px] text-[#C7D7F2] font-mono">
                          {JSON.stringify(entry.newState ?? {}, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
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
    </div>
  );
}
