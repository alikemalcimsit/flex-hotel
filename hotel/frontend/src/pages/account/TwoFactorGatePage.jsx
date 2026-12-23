import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button } from '@hotelos/ui';
import { Logo } from '../../components/Logo.jsx';
import { useT } from '../../i18n/index.jsx';
import { REFRESH, refreshSession } from '../../lib/api.js';
import { useAuthStore } from '../../store/auth.js';
import { TwoFactorSetup } from './TwoFactorSetup.jsx';

/**
 * Kurulum süresi bitmiş kişinin ekranı (modül 71): panel yerine kurulum açılır, bitince panel kaldığı yerden devam eder.
 * Sunucu da bu sürede yalnız giriş ve hesap uçlarını açar.
 */
export function TwoFactorGatePage() {
  const t = useT();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [isFinishing, setIsFinishing] = useState(false);
  const [error, setError] = useState('');

  /** Yeni token sınırsızdır: oturum yenilenince `RequireAuth` paneli açar. */
  async function openPanel() {
    setIsFinishing(true);
    setError('');
    const result = await refreshSession();
    if (result === REFRESH.ENDED) logout({ expired: true });
    if (result === REFRESH.UNAVAILABLE) {
      setError(t('auth.gate.retry'));
      setIsFinishing(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-10 sm:px-8">
      <div className="w-full max-w-xl">
        <Logo className="mb-8 block text-[1.9rem]" />
        <div className="rounded-card bg-surface p-7 shadow-card sm:p-9">
          <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.gate.title')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t('auth.gate.text', { name: user?.name ?? '' })}</p>
          <div className="mt-7">
            {error && (
              <Alert tone="danger" className="mb-5">
                {error}
              </Alert>
            )}
            <TwoFactorSetup onDone={openPanel} isFinishing={isFinishing} />
          </div>
        </div>
        <Button
          variant="ghost"
          icon="logout"
          className="mt-4"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          {t('auth.logout')}
        </Button>
      </div>
    </main>
  );
}
