import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import Footer from './Footer';

export default function ProtectedRoute({ allowedRoles, children }) {
  const { user, loading } = useAuth();
  const { t } = useLanguage();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-sm font-medium text-slate-600">{t('brand.loadingSession')}</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const home =
      user.role === 'ADMIN'
        ? '/admin'
        : user.role === 'OPERATOR'
        ? '/operator'
        : '/farmer';
    return <Navigate to={home} replace />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <div className="flex-1">{children}</div>
      <Footer />
    </div>
  );
}
