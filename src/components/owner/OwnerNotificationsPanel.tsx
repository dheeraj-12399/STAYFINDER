import { Bell, Check, CheckCheck } from 'lucide-react';
import { formatShortDate } from '../../lib/api';
import type { AppNotification } from '../../types/stayfinder';

interface OwnerNotificationsPanelProps {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  onMarkSingleRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
}

export function OwnerNotificationsPanel({
  notifications,
  unreadCount,
  loading,
  onMarkSingleRead,
  onMarkAllRead,
}: OwnerNotificationsPanelProps) {
  if (loading && notifications.length === 0) {
    return (
      <div className="sf-glass rounded-3xl p-6 space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-16 rounded-2xl bg-white/5 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="sf-glass rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#00D9FF]" />
            <span>Owner Alerts &amp; Activity ({notifications.length})</span>
          </h2>
          <p className="text-xs text-[#9BB5DB]">
            Booking requests, guest payments, cancellations, and platform notices.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void onMarkAllRead()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Mark All Read ({unreadCount})</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#03102B]/65 p-10 text-center text-xs text-[#9BB5DB]">
          No notifications yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.read
                  ? 'border-white/10 bg-[#03102B]/65 text-[#B9C9E5]'
                  : 'border-cyan-400/45 bg-cyan-500/10 text-white'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] uppercase tracking-wider text-cyan-200">
                    {n.type}
                  </span>
                  <span className="text-[11px] text-[#9BB5DB]">
                    {formatShortDate(n.createdAt)}
                  </span>
                </div>
                <div className="font-semibold text-sm">{n.title}</div>
                <p className="text-xs opacity-90">{n.body}</p>
              </div>

              {!n.read && (
                <button
                  type="button"
                  onClick={() => void onMarkSingleRead(n.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 shrink-0 self-start sm:self-auto"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Mark Read</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
