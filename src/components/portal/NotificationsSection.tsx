import { useState } from 'react';
import { Check } from 'lucide-react';
import { SafeImage } from '@/src/components/ui/SafeImage';
import type { NotificationRecord } from '@/shared/types/api';

interface NotificationsSectionProps {
  notifications: NotificationRecord[];
  onMarkRead: (id: string) => Promise<void>;
}

const PORTAL_LANTERN_ILLUSTRATION = '/src/assets/images/portal_concierge_lantern_1798671855559.jpg';

export function NotificationsSection({ notifications, onMarkRead }: NotificationsSectionProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = notifications.filter((n) => filter === 'all' || !n.read);
  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await onMarkRead(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Account Updates</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Notifications
          </h1>
          <p className="mt-2 text-sm text-ink-muted tabular-nums">
            {unreadCount} unread {unreadCount === 1 ? 'update' : 'updates'} for your account.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-cream-warm rounded-lg border border-line self-start sm:self-auto">
          {(['all', 'unread'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer transition-colors ${
                filter === item ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 flex flex-col sm:flex-row items-center gap-8">
          <div className="w-32 h-32 rounded-2xl overflow-hidden bg-cream shrink-0 border border-line/70">
            <SafeImage
              src={PORTAL_LANTERN_ILLUSTRATION}
              alt="Subtle 3D illustration of a pierced brass courtyard lantern"
              fallbackTitle="Notifications"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-center sm:text-left">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              All quiet for now
            </h2>
            <p className="mt-2 text-sm text-ink-muted max-w-[46ch]">
              Trip updates, booking review changes, security notices, and support replies
              will appear here when sent by the platform.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-cream-light border border-line divide-y divide-line overflow-hidden">
          {visible.map((note) => (
            <div
              key={note.id}
              className={`p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                note.read ? 'bg-cream-light' : 'bg-cream-warm/60'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="text-xs text-ink-muted capitalize tabular-nums">
                  <span className={note.read ? 'text-ink-muted' : 'font-semibold text-terracotta'}>
                    {note.read ? 'Read' : 'Unread'}
                  </span>
                  {' · '}
                  {note.category}
                  {note.createdAt ? ` · ${note.createdAt.slice(0, 10)}` : ''}
                </div>
                <h2 className="font-medium text-base text-ink">{note.title}</h2>
                <p className="text-sm text-ink-muted leading-relaxed">{note.body}</p>
              </div>
              {!note.read && (
                <button
                  type="button"
                  disabled={busyId === note.id}
                  onClick={() => void handleMarkRead(note.id)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-line bg-cream text-xs font-medium text-ink hover:bg-cream-warm shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
