import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { apiPost } from '../lib/api.js';
import { formatTime } from '../lib/format.js';
import { platformPost } from '../lib/platformApi.js';
import { countText } from '../lib/security.js';
import { supportKeys, useIsSupportSession, useOpenSupportAccess } from '../lib/supportAccess.js';
import { supportRemainingMs } from '../lib/supportSession.js';
import { useAuthStore } from '../store/auth.js';
import { toastError, toastSuccess } from '../store/toast.js';

const MINUTE_MS = 60_000;
const TICK_MS = 5_000;
const LINK = 'underline underline-offset-2 disabled:opacity-60';

/**
 * Destek oturumunun kendi şeridi: hangi otelde olduğu, kaç dakikası kaldığı, bitirme düğmesi. Süre dolunca platform sayfasına
 * dönülür; bir sonraki isteğin reddi beklenmez.
 */
export function SupportViewerBanner() {
  const t = useT();
  const support = useAuthStore((s) => s.support);
  const hotelName = useAuthStore((s) => s.hotel?.name);
  const logout = useAuthStore((s) => s.logout);
  const [now, setNow] = useState(() => Date.now());
  const remaining = support ? supportRemainingMs({ support }, now) : 0;

  useEffect(() => {
    if (!support) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [support]);
  useEffect(() => {
    if (support && remaining === 0) logout({ expired: true });
  }, [support, remaining, logout]);

  const finish = useMutation({
    mutationFn: () => platformPost(`/platform/support-access/${support.accessId}/close`, {}),
    onSuccess: () => logout(),
    onError: (error) => toastError(error.message),
  });

  if (!support) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 bg-ink px-5 py-2.5 text-sm font-semibold text-white sm:px-8 xl:px-10 print:hidden">
      <span className="inline-flex items-center gap-2">
        <Icon name="eye" className="size-4 shrink-0" />
        {t('layout.support.viewing', { hotel: hotelName ?? '' })}
      </span>
      <span className="tabular-nums text-white/75">{countText(t, 'layout.support.minutesLeft', Math.ceil(remaining / MINUTE_MS))}</span>
      <span className="flex flex-wrap gap-x-5 gap-y-1 sm:ml-auto">
        <button type="button" className={LINK} onClick={() => logout()}>
          {t('layout.support.backToPlatform')}
        </button>
        <button type="button" className={LINK} disabled={finish.isPending} onClick={() => finish.mutate()}>
          {t('layout.support.finish')}
        </button>
      </span>
    </div>
  );
}

/** Otel yöneticisinin şeridi: destek isteği bekliyor ya da destek şu an panelde. İçerideyken gizlenemez. */
export function SupportAccessBanner() {
  const t = useT();
  const queryClient = useQueryClient();
  const isSupport = useIsSupportSession();
  const query = useOpenSupportAccess();
  const end = useMutation({
    mutationFn: (accessId) => apiPost(`/security/support-access/${accessId}/end`, {}),
    onSuccess: () => toastSuccess(t('settings.support.ended')),
    onError: (error) => toastError(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: supportKeys.all }),
  });

  const items = isSupport ? [] : (query.data?.items ?? []);
  return items.map((access) => {
    const isActive = access.state === 'ACTIVE';
    return (
      <div
        key={access.id}
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-5 py-2.5 text-sm font-semibold sm:px-8 xl:px-10 print:hidden ${
          isActive ? 'border-sec/30 bg-danger-soft text-sec-strong' : 'border-warning-line bg-warning-soft text-warning-ink'
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <Icon name={isActive ? 'eye' : 'key'} className="size-4 shrink-0" />
          {isActive ? t('layout.support.active', { name: access.supportName, time: formatTime(access.expiresAt) }) : t('layout.support.pending', { name: access.supportName })}
        </span>
        <Link to="/ayarlar/guvenlik" className={LINK}>
          {t(isActive ? 'layout.support.see' : 'layout.support.review')}
        </Link>
        {isActive && (
          <button type="button" className={LINK} disabled={end.isPending} onClick={() => end.mutate(access.id)}>
            {t('layout.support.end')}
          </button>
        )}
      </div>
    );
  });
}
