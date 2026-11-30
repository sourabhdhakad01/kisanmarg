import { Sprout, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Navbar({ onManualRefresh, lastSyncedAt, syncing }) {
  const { user, logout } = useAuth();

  const roleLabels = {
    FARMER: 'Farmer Portal',
    OPERATOR: 'Centre Operator Console',
    ADMIN: 'Administrator Portal',
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-900 flex items-center justify-center gap-2 text-center">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
        <span>
          <strong>Standalone Academic MVP:</strong> Uses local PostgreSQL & simulated events. Not connected to official government APIs or paid SMS/OTP services.
        </span>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Sprout className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 text-lg tracking-tight">KisanSathi</span>
              {user && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {roleLabels[user.role] || user.role}
                </span>
              )}
              {user?.isDemo && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                  DEMO ACCOUNT
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 hidden sm:block">
              Live Procurement Orchestration & Smart Queue System
            </p>
          </div>
        </div>

        {user && (
          <div className="flex items-center gap-3">
            {onManualRefresh && (
              <button
                type="button"
                onClick={onManualRefresh}
                disabled={syncing}
                className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                title="Auto-refreshes every 12 seconds when tab is active"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-emerald-600' : ''}`} />
                <span>{lastSyncedAt ? `Live (12s) • ${lastSyncedAt}` : 'Refresh'}</span>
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
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
