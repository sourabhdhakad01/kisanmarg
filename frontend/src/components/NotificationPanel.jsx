import { Bell, CheckCheck } from 'lucide-react';
import { formatTimestamp } from '../utils/formatters';
import { useLanguage } from '../context/LanguageContext';

export default function NotificationPanel({
  notifications = [],
  unreadCount = 0,
  onMarkRead,
  onMarkAllRead,
}) {
  const { t } = useLanguage();
  const typeStyles = {
    DISRUPTION: 'border-l-4 border-l-rose-500 bg-rose-50/40',
    CENTRE_REOPENED: 'border-l-4 border-l-emerald-500 bg-emerald-50/40',
    ETA_CHANGE: 'border-l-4 border-l-amber-500 bg-amber-50/40',
    TOKEN_UPDATE: 'border-l-4 border-l-sky-500 bg-sky-50/40',
    STAGE_UPDATE: 'border-l-4 border-l-indigo-500 bg-indigo-50/40',
    BOOKING_CONFIRMED: 'border-l-4 border-l-emerald-500 bg-white',
    BOOKING_CANCELLED: 'border-l-4 border-l-slate-400 bg-white',
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-emerald-700 shrink-0" />
          <h3 className="font-semibold text-slate-900 text-sm">{t('notifications.title')}</h3>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-rose-600 text-white">
              {t('notifications.newCount', { count: unreadCount })}
            </span>
          )}
        </div>
        {unreadCount > 0 && onMarkAllRead && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 shrink-0"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            {t('notifications.markAllRead')}
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {t('notifications.empty')}
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => !n.isRead && onMarkRead?.(n.id)}
              className={`p-3.5 transition cursor-pointer ${
                typeStyles[n.type] || 'bg-white'
              } ${!n.isRead ? 'font-medium' : 'opacity-75'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {formatTimestamp(n.createdAt)}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
