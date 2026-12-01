import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, RefreshCw, Search, Send, UserCheck } from 'lucide-react';
import {
  fetchAdminSupportTicketDetail,
  fetchAdminSupportTickets,
  replyAdminSupportTicketApi,
  updateAdminSupportTicketApi,
} from '../../lib/adminApi';
import type {
  SupportTicketItem,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminSupportTabProps {
  onNotifyToast: (msg: string) => void;
}

export function AdminSupportTab({ onNotifyToast }: AdminSupportTabProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [page, setPage] = useState(1);

  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [selectedTicket, setSelectedTicket] = useState<SupportTicketItem | null>(null);
  const [messages, setMessages] = useState<SupportTicketMessageItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [sending, setSending] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminSupportTickets({ q: query, status, priority, page, limit: 20 });
      setTickets(res.items);
      setPagination(res.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load support tickets.');
    } finally {
      setLoading(false);
    }
  }, [query, status, priority, page, onNotifyToast]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const openTicket = async (ticketId: string) => {
    setDetailLoading(true);
    try {
      const detail = await fetchAdminSupportTicketDetail(ticketId);
      setSelectedTicket(detail.ticket);
      setMessages(detail.messages);
      setResolutionNotes(detail.ticket.resolutionNotes || '');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to open support ticket.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleUpdateTicket = async (updates: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    assignedToSelf?: boolean;
    resolutionNotes?: string;
  }) => {
    if (!selectedTicket) return;
    try {
      const updated = await updateAdminSupportTicketApi(selectedTicket.id, updates);
      setSelectedTicket(updated);
      onNotifyToast(`Ticket ${updated.ticketNumber} updated.`);
      await loadTickets();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update ticket.');
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setSending(true);
    try {
      const msg = await replyAdminSupportTicketApi(selectedTicket.id, replyText.trim());
      setMessages((prev) => [...prev, msg]);
      setReplyText('');
      onNotifyToast('Support reply sent and user notified.');
      await loadTickets();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSending(false);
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
              placeholder="Ticket #, subject, user..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-2 text-xs text-white"
            />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
          >
            <option value="all">All Status</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadTickets()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 self-start md:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh ({pagination.total})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Ticket List */}
        <div className="lg:col-span-5 space-y-2.5">
          {tickets.length === 0 ? (
            <div className="sf-glass rounded-3xl p-8 text-center space-y-2">
              <LifeBuoy className="h-8 w-8 text-cyan-300 mx-auto" />
              <div className="text-sm font-bold text-white">No support tickets found</div>
              <p className="text-xs text-[#9BB5DB]">
                Tickets created by customers or property owners appear here.
              </p>
            </div>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void openTicket(t.id)}
                className={`w-full text-left rounded-2xl p-4 border transition-colors ${
                  selectedTicket?.id === t.id
                    ? 'sf-glass-glow border-cyan-400/60'
                    : 'sf-glass border-white/15 hover:border-cyan-400/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold text-cyan-300">{t.ticketNumber}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="uppercase rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#D5E6FF]">
                      {t.priority}
                    </span>
                    <span className="uppercase rounded bg-cyan-500/15 border border-cyan-400/30 px-1.5 py-0.5 text-[10px] text-cyan-200">
                      {t.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
                <div className="mt-1 font-semibold text-sm text-white line-clamp-1">
                  {t.subject}
                </div>
                <div className="mt-1 text-[11px] text-[#9BB5DB]">
                  {t.userName} ({t.userRole}) · {t.messagesCount} replies
                </div>
              </button>
            ))
          )}
        </div>

        {/* Ticket Detail & Conversation */}
        <div className="lg:col-span-7">
          {detailLoading ? (
            <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
              Loading ticket conversation...
            </div>
          ) : !selectedTicket ? (
            <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
              Select a support ticket from the left inbox to inspect details and respond.
            </div>
          ) : (
            <div className="sf-glass rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <div className="font-mono text-xs font-bold text-cyan-300">
                    {selectedTicket.ticketNumber} · {selectedTicket.category}
                  </div>
                  <h3 className="font-display text-lg font-bold text-white">
                    {selectedTicket.subject}
                  </h3>
                  <div className="text-xs text-[#9BB5DB]">
                    From {selectedTicket.userName} ({selectedTicket.userEmail} ·{' '}
                    {selectedTicket.userRole})
                    {selectedTicket.bookingReference && (
                      <span className="text-cyan-200 ml-2">
                        · Booking {selectedTicket.bookingReference}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUpdateTicket({ assignedToSelf: true })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>
                    {selectedTicket.assignedAdminName
                      ? `Assigned: ${selectedTicket.assignedAdminName}`
                      : 'Assign to Me'}
                  </span>
                </button>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5 text-xs text-[#D5E6FF] leading-relaxed">
                {selectedTicket.description}
              </div>

              {/* Status & Priority Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={selectedTicket.status}
                  onChange={(e) =>
                    void handleUpdateTicket({ status: e.target.value as SupportTicketStatus })
                  }
                  className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
                >
                  <option value="open">Status: Open</option>
                  <option value="in_progress">Status: In Progress</option>
                  <option value="resolved">Status: Resolved</option>
                  <option value="closed">Status: Closed</option>
                </select>
                <select
                  value={selectedTicket.priority}
                  onChange={(e) =>
                    void handleUpdateTicket({ priority: e.target.value as SupportTicketPriority })
                  }
                  className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
                >
                  <option value="low">Priority: Low</option>
                  <option value="medium">Priority: Medium</option>
                  <option value="high">Priority: High</option>
                  <option value="urgent">Priority: Urgent</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleUpdateTicket({ resolutionNotes })}
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:border-cyan-400/50"
                >
                  Save Resolution Notes
                </button>
              </div>

              <input
                type="text"
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Internal or closing resolution summary..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />

              {/* Thread */}
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl p-3 text-xs border ${
                      m.senderRole === 'admin'
                        ? 'border-cyan-400/35 bg-cyan-500/10 ml-6'
                        : 'border-white/10 bg-[#03102B]/70 mr-6'
                    }`}
                  >
                    <div className="flex justify-between text-[11px] text-cyan-200 mb-1">
                      <span className="font-semibold">
                        {m.senderName} ({m.senderRole})
                      </span>
                      <span className="text-[#9BB5DB]">
                        {new Date(m.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="text-white leading-relaxed">{m.messageText}</div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleReply} className="flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write an official StayFinder support reply..."
                  className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="sf-cta-gradient inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sending ? 'Sending...' : 'Reply'}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
