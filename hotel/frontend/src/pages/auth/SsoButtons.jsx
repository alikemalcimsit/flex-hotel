import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useHref, useLocation } from 'react-router-dom';
import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { Alert } from '@hotelos/ui';
import { ProviderLogo } from '../../components/ProviderLogo.jsx';
import { useT } from '../../i18n/index.jsx';
import { localePick } from '../../layout/AuthLayout.jsx';
import { api, apiPost } from '../../lib/api.js';
import { saveSsoFlow, ssoErrorText } from '../../lib/ssoFlow.js';

/** Sunucu yeniden başlarken açılan sayfada düğmeler eksik kalmasın. */
const LIST_RETRIES = 2;

/**
 * Giriş ekranındaki "Google ile gir" / "Microsoft ile gir" (modül 71). Sunucuda kurulu yöntem yoksa hiçbir şey görünmez; liste
 * okunamazsa da şifreyle giriş aksamaz.
 */
export function SsoButtons() {
  const t = useT();
  const { state } = useLocation();
  // Dönüş panelin sayfasına gelir: telefon uygulamasındaki yol ("/uyarilar") tam adresiyle ("/mobil/uyarilar") saklanır.
  const from = useHref(state?.from ?? '/');
  const [storageError, setStorageError] = useState(false);
  const { data } = useQuery({ queryKey: ['auth', 'sso', 'providers'], queryFn: () => api('/auth/sso/providers'), staleTime: Infinity, retry: LIST_RETRIES });
  const providers = data?.providers ?? [];

  const start = useMutation({
    mutationFn: (provider) => apiPost('/auth/sso/start', { provider }),
    onSuccess: ({ url, state: flowState, flowToken }) => {
      const isSaved = saveSsoFlow({ state: flowState, flowToken, from, isLocalePicked: localePick.isPicked });
      setStorageError(!isSaved);
      if (isSaved) window.location.assign(url);
    },
  });

  // Sağlayıcının sayfasından tarayıcının geri tuşuyla dönülünce sayfa bıraktığı gibi gelir: düğmeler yeniden açılır.
  const { reset } = start;
  useEffect(() => {
    const onShow = (event) => event.persisted && reset();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [reset]);

  if (providers.length === 0) return null;
  // Başarıdan sonra da kapalı: tarayıcı öteki sayfaya gidiyor.
  const isLeaving = start.isPending || (start.isSuccess && !storageError);
  const error = storageError ? t('auth.sso.error.storage') : start.isError ? ssoErrorText(t, start.error, SSO_PROVIDER_LABELS) : '';

  return (
    <div className="mt-7">
      <p className="flex items-center gap-3 text-xs font-semibold text-ink-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t('auth.sso.or')}</p>
      <div className="mt-5 flex flex-col gap-3">
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            disabled={isLeaving}
            onClick={() => start.mutate(provider)}
            className="flex min-h-11 w-full items-center justify-center gap-3 rounded-control border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink transition-colors duration-150 hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ProviderLogo provider={provider} />
            {isLeaving && start.variables === provider ? t('auth.sso.leaving', { provider: SSO_PROVIDER_LABELS[provider] }) : t('auth.sso.with', { provider: SSO_PROVIDER_LABELS[provider] })}
          </button>
        ))}
      </div>
      {error && (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      )}
    </div>
  );
}
