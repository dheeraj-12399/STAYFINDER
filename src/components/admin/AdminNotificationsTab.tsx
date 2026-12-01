import { useState } from 'react';
import { Megaphone, Send } from 'lucide-react';
import { sendAdminBroadcastApi } from '../../lib/adminApi';

interface AdminNotificationsTabProps {
  neighborhoods: string[];
  onNotifyToast: (msg: string) => void;
}

export function AdminNotificationsTab({
  neighborhoods,
  onNotifyToast,
}: AdminNotificationsTabProps) {
  const [audience, setAudience] = useState<'all' | 'customers' | 'owners' | 'neighborhood' | 'user'>('all');
  const [targetValue, setTargetValue] = useState('');
  const [type, setType] = useState<'support' | 'booking' | 'owner' | 'payment' | 'security'>('support');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setLastResult(null);
    try {
      const res = await sendAdminBroadcastApi({
        audience,
        targetValue:
          audience === 'neighborhood' || audience === 'user' ? targetValue.trim() : undefined,
        type,
        title: title.trim(),
        message: message.trim(),
      });
      setLastResult(res.message);
      onNotifyToast(res.message);
      setTitle('');
      setMessage('');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to send notification.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <div className="sf-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-300">
            <Megaphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Platform Notifications &amp; Announcements
            </h2>
            <p className="text-xs text-[#9BB5DB]">
              Deliver targeted notifications directly into users&apos; real-time StayFinder
              notification center.
            </p>
          </div>
        </div>

        {lastResult && (
          <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-3 text-xs text-emerald-200">
            {lastResult}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Target Audience
              </label>
              <select
                value={audience}
                onChange={(e) => {
                  const val = e.target.value as
                    | 'all'
                    | 'customers'
                    | 'owners'
                    | 'neighborhood'
                    | 'user';
                  setAudience(val);
                  if (val === 'neighborhood' && neighborhoods.length > 0) {
                    setTargetValue(neighborhoods[0]);
                  } else {
                    setTargetValue('');
                  }
                }}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              >
                <option value="all">All Active Users</option>
                <option value="customers">All Customers</option>
                <option value="owners">All Property Owners</option>
                <option value="neighborhood">Owners in Visakhapatnam Neighborhood</option>
                <option value="user">Specific User (Email or ID)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Notification Category
              </label>
              <select
                value={type}
                onChange={(e) =>
                  setType(
                    e.target.value as 'support' | 'booking' | 'owner' | 'payment' | 'security'
                  )
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              >
                <option value="support">Platform / Support Announcement</option>
                <option value="owner">Owner Advisory</option>
                <option value="booking">Booking Update</option>
                <option value="payment">Payment / Billing</option>
                <option value="security">Security Notice</option>
              </select>
            </div>
          </div>

          {audience === 'neighborhood' && (
            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Visakhapatnam Neighborhood
              </label>
              <select
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              >
                {neighborhoods.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          )}

          {audience === 'user' && (
            <div>
              <label className="block text-xs font-medium text-[#D5E6FF] mb-1">
                Recipient Email or User UUID *
              </label>
              <input
                type="text"
                required
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="user@example.com or UUID"
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#D5E6FF] mb-1">Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Monsoon Check-In Advisory for Rushikonda Stays"
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#D5E6FF] mb-1">Message *</label>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Clear, concise announcement message..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="sf-cta-gradient inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sending ? 'Dispatching...' : 'Send Notification'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
