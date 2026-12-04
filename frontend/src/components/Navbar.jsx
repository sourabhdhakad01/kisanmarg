import { Sprout, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import LanguageToggle from './LanguageToggle';

export default function Navbar({ onManualRefresh, lastSyncedAt, syncing }) {
  const { user, logout } = useAuth();
  const { t } = useLanguage();

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-900 flex items-center justify-center gap-2 text-center">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
        <span>
          <strong>{t('brand.mvpBannerLabel')}</strong> {t('brand.mvpBannerText')}
        </span>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Sprout className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-900 text-lg tracking-tight">{t('brand.name')}</span>
              {user && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {t(`roles.${user.role}`)}
                </span>
              )}
              {user?.isDemo && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                  {t('nav.demoAccount')}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 hidden sm:block">
              {t('brand.tagline')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageToggle />

          {user && (
            <>
              {onManualRefresh && (
                <button
                  type="button"
                  onClick={onManualRefresh}
                  disabled={syncing}
                  className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  title={t('nav.refreshTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-emerald-600' : ''}`} />
                  <span>{lastSyncedAt ? t('nav.liveSync', { time: lastSyncedAt }) : t('nav.refresh')}</span>
                </button>
              )}

              <div className="text-right hidden sm:block">
                <div className="text-sm font-semibold text-slate-800">{user.fullName}</div>
                <div className="text-xs text-slate-500">{user.phone}</div>
              </div>

              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">{t('nav.logout')}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
