import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Sprout, LogIn, UserCheck, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import LanguageToggle from '../../components/LanguageToggle';

const DEMO_ACCOUNTS = [
  {
    labelKey: 'auth.demoFarmerLabel',
    phone: '9800000001',
    password: 'Farmer@123',
    hintKey: 'auth.demoFarmerHint',
  },
  {
    labelKey: 'auth.demoOperatorLabel',
    phone: '9000000002',
    password: 'Operator@123',
    hintKey: 'auth.demoOperatorHint',
  },
  {
    labelKey: 'auth.demoAdminLabel',
    phone: '9000000001',
    password: 'Admin@123',
    hintKey: 'auth.demoAdminHint',
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const redirectByRole = (role) => {
    if (role === 'ADMIN') navigate('/admin');
    else if (role === 'OPERATOR') navigate('/operator');
    else navigate('/farmer');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await login(phone.trim(), password);
      redirectByRole(data.user.role);
    } catch (err) {
      setError(err.response?.data?.message || t('auth.loginError'));
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (acc) => {
    setPhone(acc.phone);
    setPassword(acc.password);
    setError('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-slate-50 to-amber-50 flex flex-col justify-center py-10 px-4">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="flex justify-end">
          <LanguageToggle />
        </div>

        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-md">
            <Sprout className="w-8 h-8" />
          </div>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">{t('brand.name')}</h1>
          <p className="text-sm text-slate-600 mt-1">
            {t('brand.tagline')}
          </p>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <strong>{t('auth.academicNoticeTitle')}</strong> {t('auth.academicNoticeBody')}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <h2 className="text-lg font-semibold text-slate-900">{t('auth.signInTitle')}</h2>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t('auth.phoneLabel')}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t('auth.phonePlaceholder')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t('auth.passwordLabel')}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              {submitting ? t('auth.signingIn') : t('auth.signInBtn')}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-600">
            {t('auth.newFarmer')}{' '}
            <Link to="/register" className="text-emerald-700 font-semibold hover:underline">
              {t('auth.registerLink')}
            </Link>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span>{t('auth.demoQuickFill')}</span>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.phone}
                type="button"
                onClick={() => fillDemo(acc)}
                className="text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800">{t(acc.labelKey)}</div>
                  <div className="text-[11px] text-slate-500">
                    {t('auth.phoneShort')} <code>{acc.phone}</code> • {t('auth.passShort')} <code>{acc.password}</code>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-emerald-700 text-right">{t(acc.hintKey)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
