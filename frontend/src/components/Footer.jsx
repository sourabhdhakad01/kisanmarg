import { Link } from 'react-router-dom';
import {
  Sprout,
  MapPin,
  Building2,
  CalendarCheck,
  Ticket,
  ListOrdered,
  Clock,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

export default function Footer() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const quickLinks = [{ to: '/', label: t('footer.linkHome') }];
  if (user?.role === 'FARMER') {
    quickLinks.push(
      { to: '/farmer', label: t('footer.linkFarmerDashboard') },
      { to: '/farmer#slot-booking', label: t('footer.linkBookSlot') }
    );
  } else if (user?.role === 'OPERATOR') {
    quickLinks.push({ to: '/operator', label: t('footer.linkOperatorConsole') });
  } else if (user?.role === 'ADMIN') {
    quickLinks.push(
      { to: '/admin', label: t('footer.linkAdminDashboard') },
      { to: '/operator', label: t('footer.linkOperatorConsole') }
    );
  }

  const features = [
    { icon: Building2, label: t('footer.featCentreSelection') },
    { icon: CalendarCheck, label: t('footer.featSlotBooking') },
    { icon: Ticket, label: t('footer.featTokenGen') },
    { icon: ListOrdered, label: t('footer.featLiveQueue') },
    { icon: Clock, label: t('footer.featEta') },
    { icon: CheckCircle2, label: t('footer.featStageTracking') },
  ];

  const handleLinkClick = (to) => {
    if (to.includes('#slot-booking')) {
      const el = document.getElementById('slot-booking');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-white border-t border-slate-200 mt-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Section 1: Brand Information */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <Sprout className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-base leading-tight">
                  {t('brand.name')}
                </div>
                <div className="text-[11px] text-emerald-700 font-medium leading-tight">
                  {t('brand.tagline')}
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('footer.description')}
            </p>
          </div>

          {/* Section 2: Quick Links */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              {t('footer.quickLinksTitle')}
            </h3>
            <ul className="space-y-2 text-xs">
              {quickLinks.map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    onClick={() => handleLinkClick(link.to)}
                    className="text-slate-600 hover:text-emerald-700 hover:underline transition inline-block py-0.5"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Section 3: Platform Features */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              {t('footer.featuresTitle')}
            </h3>
            <ul className="space-y-2 text-xs text-slate-600">
              {features.map((feat) => {
                const Icon = feat.icon;
                return (
                  <li key={feat.label} className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{feat.label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Section 4: Contact & Information */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              {t('footer.contactTitle')}
            </h3>
            <div className="space-y-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">{t('brand.name')}</div>
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{t('footer.locationContext')}</span>
              </div>
              <div className="text-slate-500">{t('footer.demoCentresContext')}</div>
              <div className="inline-block px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-800">
                {t('footer.academicNote')}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Footer Bar */}
        <div className="mt-8 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500">
          <div className="font-medium text-slate-600">{t('footer.copyright')}</div>
          <div className="flex items-start sm:items-center gap-1.5 text-[11px] text-slate-500 max-w-2xl">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>{t('footer.disclaimer')}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
