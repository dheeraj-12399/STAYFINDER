import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Send, User } from 'lucide-react';
import { formatShortDate } from '../../lib/api';
import type {
  BookingRecord,
  MessageItem,
  OwnerConversationSummary,
} from '../../types/stayfinder';

interface OwnerMessagesPanelProps {
  ownerId: string;
  conversations: OwnerConversationSummary[];
  messages: MessageItem[];
  selectedThreadId: string | null;
  draftBooking?: BookingRecord | null;
  loading: boolean;
  onSelectThread: (threadId: string) => void;
  onSendMessage: (payload: {
    propertyId: string;
    bookingId?: string;
    threadId?: string;
    customerId?: string;
    text: string;
  }) => Promise<void>;
}

export function OwnerMessagesPanel({
  ownerId,
  conversations,
  messages,
  selectedThreadId,
  draftBooking = null,
  loading,
  onSelectThread,
  onSendMessage,
}: OwnerMessagesPanelProps) {
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const effectiveConversations = useMemo(() => {
    if (!draftBooking) return conversations;
    const exists = conversations.some(
      (c) =>
        c.bookingId === draftBooking.id ||
        (c.propertyId === draftBooking.propertyId && c.customerId === draftBooking.customerId)
    );
    if (exists) return conversations;
    const synthetic: OwnerConversationSummary = {
      threadId: draftBooking.id,
      propertyId: draftBooking.propertyId,
      propertyName: draftBooking.propertyName,
      bookingId: draftBooking.id,
      bookingReference: draftBooking.referenceCode,
      customerId: draftBooking.customerId,
      customerName: draftBooking.customerName,
      customerEmail: draftBooking.customerEmail,
      lastMessageText: 'Start a conversation with this guest...',
      lastMessageAt: draftBooking.updatedAt,
      lastSenderId: ownerId,
      unreadCount: 0,
      messageCount: 0,
    };
    return [synthetic, ...conversations];
  }, [conversations, draftBooking, ownerId]);

  useEffect(() => {
    if (!selectedThreadId && effectiveConversations.length > 0) {
      onSelectThread(effectiveConversations[0].threadId);
    }
  }, [effectiveConversations, selectedThreadId, onSelectThread]);

  const activeConversation = useMemo(
    () =>
      effectiveConversations.find((c) => c.threadId === selectedThreadId) ||
      effectiveConversations[0] ||
      null,
    [effectiveConversations, selectedThreadId]
  );

  const threadMessages = useMemo(() => {
    if (!activeConversation) return [];
    return messages.filter((m) => m.threadId === activeConversation.threadId);
  }, [messages, activeConversation]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversation || !replyText.trim() || sending) return;
    setSending(true);
    try {
      await onSendMessage({
        propertyId: activeConversation.propertyId,
        bookingId: activeConversation.bookingId || undefined,
        threadId: activeConversation.messageCount > 0 ? activeConversation.threadId : undefined,
        customerId: activeConversation.customerId,
        text: replyText.trim(),
      });
      setReplyText('');
    } finally {
      setSending(false);
    }
  };

  if (loading && effectiveConversations.length === 0) {
    return (
      <div className="sf-glass rounded-3xl p-6 h-80 animate-pulse bg-white/5" />
    );
  }

  if (effectiveConversations.length === 0) {
    return (
      <div className="sf-glass rounded-3xl p-10 text-center space-y-2">
        <MessageSquare className="h-8 w-8 text-cyan-300 mx-auto" />
        <div className="text-sm font-semibold text-white">No guest conversations yet</div>
        <p className="text-xs text-[#9BB5DB]">
          Guest booking messages and property inquiries will appear in this inbox.
        </p>
      </div>
    );
  }

  return (
    <div className="sf-glass rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-3 min-h-[480px]">
      {/* Conversation Sidebar */}
      <div className="border-b lg:border-b-0 lg:border-r border-white/10 bg-[#03102B]/70 p-3 space-y-2 max-h-[320px] lg:max-h-[580px] overflow-y-auto">
        <div className="px-2 py-1 text-xs font-bold text-[#D5E6FF]">
          Conversations ({effectiveConversations.length})
        </div>
        {effectiveConversations.map((conv) => {
          const isActive = activeConversation?.threadId === conv.threadId;
          return (
            <button
              key={conv.threadId}
              type="button"
              onClick={() => onSelectThread(conv.threadId)}
              className={`w-full text-left rounded-2xl border p-3 transition-colors space-y-1 ${
                isActive
                  ? 'border-cyan-400/60 bg-cyan-500/15'
                  : 'border-white/10 bg-white/5 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-white truncate flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                  {conv.customerName}
                </span>
                {conv.unreadCount > 0 && (
                  <span className="rounded bg-cyan-500/30 border border-cyan-400/50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                    {conv.unreadCount}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-cyan-300 truncate">
                {conv.propertyName}
                {conv.bookingReference ? ` · ${conv.bookingReference}` : ' · Inquiry'}
              </div>
              <div className="text-[11px] text-[#9BB5DB] truncate">{conv.lastMessageText}</div>
            </button>
          );
        })}
      </div>

      {/* Active Chat Thread */}
      <div className="lg:col-span-2 flex flex-col justify-between bg-[#04132F]/60">
        {activeConversation ? (
          <>
            <div className="border-b border-white/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-display text-sm font-bold text-white">
                  {activeConversation.customerName}
                </div>
                <div className="text-[11px] text-[#9BB5DB]">
                  {activeConversation.propertyName}
                  {activeConversation.bookingReference
                    ? ` · Ref ${activeConversation.bookingReference}`
                    : ' · Property Inquiry'}
                  {activeConversation.customerEmail ? ` · ${activeConversation.customerEmail}` : ''}
                </div>
              </div>
              <span className="text-[11px] text-cyan-300">
                {activeConversation.messageCount} message
                {activeConversation.messageCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex-1 p-5 space-y-3 max-h-[380px] overflow-y-auto">
              {threadMessages.map((msg) => {
                const isOwn = msg.senderId === ownerId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isOwn
                          ? 'bg-cyan-500/20 border border-cyan-400/40 text-white'
                          : 'bg-white/10 border border-white/10 text-slate-100'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <div className="mt-1 text-[10px] text-[#9BB5DB] px-1">
                      {isOwn ? 'You (Host)' : msg.senderName} ·{' '}
                      {formatShortDate(msg.createdAt)}
                    </div>
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleSubmit}
              className="border-t border-white/10 p-3.5 flex items-center gap-2 bg-[#03102B]/70"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`Reply to ${activeConversation.customerName}...`}
                className="flex-1 rounded-xl border border-cyan-400/30 bg-[#04132F] px-3.5 py-2.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={sending || !replyText.trim()}
                className="sf-cta-gradient inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sending ? 'Sending...' : 'Send'}</span>
              </button>
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}
