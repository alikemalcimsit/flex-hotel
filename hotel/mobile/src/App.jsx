import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LockGate, UnlockedOnly } from '@panel/components/LockGate.jsx';
import { ReauthHost } from '@panel/components/ReauthHost.jsx';
import { ToastHost } from '@panel/components/ToastHost.jsx';
import { TwoFactorGatePage } from '@panel/pages/account/TwoFactorGatePage.jsx';
import { ForgotPasswordPage } from '@panel/pages/auth/ForgotPasswordPage.jsx';
import { LoginPage } from '@panel/pages/LoginPage.jsx';
import { useAuthStore } from '@panel/store/auth.js';
import { PageSpinner } from './components/PageSpinner.jsx';
import { Shell } from './components/Shell.jsx';
import { AlertOpenPage } from './pages/AlertOpenPage.jsx';
import { AlertsPage } from './pages/AlertsPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { MenuPage } from './pages/MenuPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { TasksPage } from './pages/TasksPage.jsx';

const BASE = '/mobil';

/** Panelin sayfası: ayrı paket olduğu için sayfa baştan açılır. @param {{ to: string }} props */
function ToPanel({ to }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <PageSpinner />;
}

/** Giriş yoksa giriş ekranı, iki adımlı girişin kurulum süresi bittiyse kurulum (panelle aynı kural). */
function RequireAuth({ children }) {
  const user = useAuthStore((s) => s.user);
  const setupRequired = useAuthStore((s) => s.security?.twoFactor?.setupRequired === true);
  const isSupport = useAuthStore((s) => s.support !== null);
  const signedOutByUser = useAuthStore((s) => s.signedOutByUser);
  const location = useLocation();
  // FlexAI ekibinin destek oturumu yalnız panelde çalışır: uyarı ve bildirim kişiye özeldir.
  if (isSupport) return <ToPanel to="/" />;
  if (user) return <LockGate>{setupRequired ? <TwoFactorGatePage /> : children}</LockGate>;
  return <Navigate to="/login" replace state={signedOutByUser ? null : { from: `${location.pathname}${location.search}` }} />;
}

export function App() {
  const navigate = useNavigate();

  // Uygulama açıkken bildirime dokunuldu: arka plan betiği hangi sayfanın açılacağını söyler.
  useEffect(() => {
    const worker = navigator.serviceWorker;
    const onMessage = ({ data }) => {
      if (data?.type === 'OPEN' && typeof data.url === 'string' && data.url.startsWith(`${BASE}/`)) navigate(data.url.slice(BASE.length));
    };
    worker?.addEventListener('message', onMessage);
    return () => worker?.removeEventListener('message', onMessage);
  }, [navigate]);

  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/sifremi-unuttum" element={<ForgotPasswordPage />} />
        <Route path="/hesabim" element={<ToPanel to="/hesabim" />} />
        <Route
          element={
            <RequireAuth>
              <Shell />
            </RequireAuth>
          }
        >
          <Route index element={<HomePage />} />
          <Route path="/uyarilar" element={<AlertsPage />} />
          <Route path="/uyari/:alertId" element={<AlertOpenPage />} />
          <Route path="/gorevlerim" element={<TasksPage />} />
          <Route path="/menu" element={<MenuPage />} />
          <Route path="/ayarlar" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <UnlockedOnly>
        <ReauthHost />
        <ToastHost className="bottom-[calc(5.25rem+env(safe-area-inset-bottom))]" />
      </UnlockedOnly>
    </>
  );
}
