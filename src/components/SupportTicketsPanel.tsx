import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, RefreshCw, Send } from 'lucide-react';
import {
  createMySupportTicket,
  fetchMySupportTicketDetail,
  fetchMySupportTickets,
  fetchPublicPlatformConfig,
  replyMySupportTicket,
} from '../lib/adminApi';
import type {
  SupportTicketItem,
  SupportTicketMessageItem,
  SupportTicketPriority,
} from '../types/admin';
import type { BookingRecord } from '../types/stayfinder';

interface SupportTicketsPanelProps {
  bookings: BookingRecord[];
}

export function SupportTicketsPanel({ bookings }: SupportTicketsPanelProps) {
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [supportDeskInfo, setSupportDeskInfo] = useState({
    email: 'support@stayfinder.in',
    phone: '+91 891 270 4400',
    office: 'Sector 4, MVP Colony, Visakhapatnam 530017',
  });

  const [category, setCategory] = useState('booking_help');
  const [priority, setPriority] = useState<SupportTicketPriority>('medium');
  const [bookingId, setBookingId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTicket, setActiveTicket] = useState<SupportTicketItem | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportTicketMessageItem[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const [items, cfg] = await Promise.all([
        fetchMySupportTickets(),
        fetchPublicPlatformConfig().catch(() => null),
      ]);
      setTickets(items);
      if (cfg?.supportContact) {
        setSupportDeskInfo(cfg.supportContact);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const handleOpenThread = async (ticketId: string) => {
    try {
      const detail = await fetchMySupportTicketDetail(ticketId);
      setActiveTicket(detail.ticket);
      setThreadMessages(detail.messages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load support thread.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const created = await createMySupportTicket({
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
        bookingId: bookingId || undefined,
      });
      setFeedback(`Ticket ${created.ticketNumber} submitted to StayFinder Support.`);
      setSubject('');
      setDescription('');
      setBookingId('');
      await loadTickets();
      await handleOpenThread(created.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const msg = await replyMySupportTicket(activeTicket.id, replyText.trim());
      setThreadMessages((prev) => [...prev, msg]);
      setReplyText('');
      await loadTickets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            Visakhapatnam Dedicated Support
          </h2>
          <p className="text-xs text-[#B9C9E5] mt-0.5">
            Need help with check-in, refundable deposits, or verification? Raise a tracked support
            ticket with our local desk.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTickets()}
          className="rounded-xl border border-white/15 bg-white/5 p-2 text-cyan-200"
          title="Refresh tickets"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="rounded-2xl border border-cyan-400/25 bg-[#03102B]/75 p-4 text-xs text-[#D5E3FA] space-y-1">
        <div>Desk: {supportDeskInfo.office}</div>
        <div>
          Support Email: {supportDeskInfo.email} · Phone: {supportDeskInfo.phone}
        </div>
      </div>

      {/* Create Ticket Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-4 space-y-3"
      >
        <div className="text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
          <LifeBuoy className="h-4 w-4" />
          <span>Create New Support Ticket</span>
        </div>

        {feedback && (
          <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-2.5 text-xs text-emerald-200">
            {feedback}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white"
          >
            <option value="booking_help">Booking Help</option>
            <option value="payment_refund">Payment &amp; Refund</option>
            <option value="property_issue">Property / Verification</option>
            <option value="account_access">Account &amp; Safety</option>
            <option value="other">General Inquiry</option>
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as SupportTicketPriority)}
            className="rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white"
          >
            <option value="low">Priority: Low</option>
            <option value="medium">Priority: Medium</option>
            <option value="high">Priority: High</option>
            <option value="urgent">Priority: Urgent</option>
          </select>

          <select
            value={bookingId}
            onChange={(e) => setBookingId(e.target.value)}
            className="rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white"
          >
            <option value="">No specific booking</option>
            {bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.referenceCode} · {b.propertyName}
              </option>
            ))}
          </select>
        </div>

        <input
          type="text"
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Brief subject (at least 4 characters)..."
          className="w-full rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white"
        />

        <textarea
          required
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe your issue or request clearly (at least 10 characters)..."
          className="w-full rounded-xl border border-white/15 bg-[#04132F] p-3 text-xs text-white"
        />

        <button
          type="submit"
          disabled={submitting}
          className="sf-cta-gradient rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          {submitting ? 'Submitting...' : 'Submit Support Ticket'}
        </button>
      </form>

      {/* Existing Tickets & Thread */}
      <div className="space-y-3">
        <div className="text-xs font-semibold text-white">
          Your Support Tickets ({tickets.length})
        </div>
        {tickets.length === 0 ? (
          <p className="text-xs text-[#9BB5DB]">No support tickets submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void handleOpenThread(t.id)}
                className={`w-full text-left rounded-2xl border p-3.5 transition-colors ${
                  activeTicket?.id === t.id
                    ? 'border-cyan-400/55 bg-cyan-500/10'
                    : 'border-white/10 bg-[#03102B]/70 hover:border-cyan-400/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold text-cyan-300">{t.ticketNumber}</span>
                  <span className="uppercase rounded bg-white/10 px-2 py-0.5 text-[10px] text-[#D5E6FF]">
                    {t.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white mt-1">{t.subject}</div>
                <div className="text-[11px] text-[#9BB5DB] mt-0.5">
                  {t.messagesCount} messages · Updated{' '}
                  {new Date(t.updatedAt).toLocaleDateString('en-IN')}
                </div>
              </button>
            ))}
          </div>
        )}

        {activeTicket && (
          <div className="rounded-2xl border border-cyan-400/35 bg-[#03102B]/85 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div>
                <div className="font-mono text-xs font-bold text-cyan-300">
                  {activeTicket.ticketNumber} · {activeTicket.status.replace(/_/g, ' ')}
                </div>
                <div className="text-sm font-bold text-white">{activeTicket.subject}</div>
              </div>
            </div>
            <div className="text-xs text-[#D5E6FF]">{activeTicket.description}</div>
            {activeTicket.resolutionNotes && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                Resolution: {activeTicket.resolutionNotes}
              </div>
            )}

            <div className="space-y-2 max-h-52 overflow-y-auto">
              {threadMessages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-2.5 text-xs border ${
                    m.senderRole === 'admin'
                      ? 'border-cyan-400/35 bg-cyan-500/10'
                      : 'border-white/10 bg-white/5'
                  }`}
                >
                  <div className="flex justify-between text-[10px] text-cyan-200 mb-0.5">
                    <span>
                      {m.senderName} ({m.senderRole})
                    </span>
                    <span className="text-[#9BB5DB]">
                      {new Date(m.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="text-white">{m.messageText}</div>
                </div>
              ))}
            </div>

            {activeTicket.status !== 'closed' && (
              <form onSubmit={handleReply} className="flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Add a follow-up message..."
                  className="flex-1 rounded-xl border border-white/15 bg-[#04132F] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  className="sf-cta-gradient inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
