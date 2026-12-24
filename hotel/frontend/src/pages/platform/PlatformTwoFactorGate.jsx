import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { platformPost } from '../../lib/platformApi.js';
import { usePlatformAuthStore } from '../../store/platformAuth.js';
import { TwoFactorSetup } from '../account/TwoFactorSetup.jsx';
import { PlatformLanguageSwitch } from './PlatformLayout.jsx';

/**
 * Platform hesabında iki adımlı giriş süre tanımadan zorunludur (modül 71): kurmayan kişi yalnız bu ekranı görür.
 *
 * Kurulum bitince sunucu yeni token verir ve eskisi düşer. Yeni oturum yedek kodlar saklanana kadar bekletilir: hemen yazılsaydı
 * ekran kapanır, kodlar hiç görülmezdi.
 */
export function PlatformTwoFactorGate() {
  const t = useT();
  const queryClient = useQueryClient();
  const user = usePlatformAuthStore((state) => state.user);
  const nextSession = useRef(null);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-10 sm:px-8">
      <div className="w-full max-w-xl">
        <div className="mb-4 flex justify-end">
          <PlatformLanguageSwitch />
        </div>
        <div className="rounded-card bg-surface p-7 shadow-card sm:p-9">
          <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('platform.gate.title')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t('platform.gate.text', { name: user?.name || user?.email || '' })}</p>
          <div className="mt-7">
            <TwoFactorSetup
              startSetup={() => platformPost('/platform/account/two-factor/setup', {})}
              confirmSetup={async (code) => {
                const result = await platformPost('/platform/account/two-factor/confirm', { code });
                nextSession.current = result.session;
                return result;
              }}
              onDone={() => {
                queryClient.clear();
                usePlatformAuthStore.getState().setSession(nextSession.current);
              }}
            />
          </div>
        </div>
        <Button variant="ghost" icon="logout" className="mt-4" onClick={() => usePlatformAuthStore.getState().logout()}>
          {t('platform.signOut')}
        </Button>
      </div>
    </main>
  );
}
