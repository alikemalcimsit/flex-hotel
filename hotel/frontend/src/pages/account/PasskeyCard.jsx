import { useState } from 'react';
import { APP_LOCK_MINUTES, DEFAULT_APP_LOCK_MINUTES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PASSKEY_ICON, PasskeyIcon } from '../../components/PasskeyIcon.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime } from '../../lib/format.js';
import { passkeyErrorText, usePasskeySupport } from '../../lib/passkeys.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useEnrolPasskey, usePasskeys, useRemovePasskey, useSetAppLock } from './usePasskeys.js';

const LOCK_OFF = 'OFF';

/**
 * Bu cihazı ekleme düğmesi: telefonun penceresi, gerekirse "Devam et" ve hatası.
 * @param {{ lockMinutes: number | null }} props `lockMinutes`: kurulunca başlayacak uygulama kilidi
 */
export function EnrolPasskey({ lockMinutes }) {
  const t = useT();
  const enrol = useEnrolPasskey();
  return (
    <div className="flex flex-col gap-3">
      {enrol.needsTap && <Alert tone="info">{t('auth.passkey.needsTap')}</Alert>}
      {enrol.error && enrol.error.code !== 'REAUTH_CANCELLED' && <Alert tone="warning">{passkeyErrorText(t, enrol.error)}</Alert>}
      <Button
        icon={PASSKEY_ICON}
        className="min-h-12 w-full sm:w-auto sm:self-start"
        disabled={enrol.isPending}
        onClick={() => enrol.mutate(lockMinutes)}
      >
        {t(enrol.isPending ? 'auth.passkey.adding' : enrol.needsTap ? 'auth.passkey.continue' : 'auth.passkey.add')}
      </Button>
      <p className="text-xs leading-relaxed text-ink-muted">{t('auth.passkey.ownDevice')}</p>
    </div>
  );
}

/**
 * Yüz / parmak iziyle giriş (modül 73): bu cihazı ekleme, uygulama kilidi, ekli cihazlar. Hesabım sayfasında ve telefon
 * uygulamasının ayarlarında.
 * @param {{ withLock: boolean }} props `withLock`: telefon uygulaması; kilit süresi orada seçilir
 */
export function PasskeyCard({ withLock }) {
  const t = useT();
  const query = usePasskeys();
  const isSupported = usePasskeySupport();
  const setLock = useSetAppLock();
  const remove = useRemovePasskey();
  const [removing, setRemoving] = useState(/** @type {{ id: string, device: string | null, isCurrent: boolean } | null} */ (null));

  // Sunucuda kurulu değilse kart hiç görünmez.
  if (query.data?.isAvailable === false) return null;
  const { items = [], lockMinutes = null } = query.data ?? {};
  const isOn = items.some((item) => item.isCurrent);

  return (
    <Card title={t('auth.passkey.title')} description={t('auth.passkey.description')}>
      {query.data ? (
        <div className="flex flex-col gap-5">
          {!isOn && isSupported && <EnrolPasskey lockMinutes={withLock ? DEFAULT_APP_LOCK_MINUTES : null} />}
          {!isOn && isSupported === false && <p className="text-sm leading-relaxed text-ink-soft">{t('auth.passkey.unsupported')}</p>}
          {isOn && (withLock || lockMinutes !== null) && (
            <div>
              <p className="mb-2 text-sm font-semibold text-ink">{t('auth.passkey.lockTitle')}</p>
              <ChoiceChips
                required
                label={t('auth.passkey.lockTitle')}
                className="[&>button]:min-h-10 [&>button]:px-4 [&>button]:text-sm"
                options={[...APP_LOCK_MINUTES.map((minutes) => ({ value: String(minutes), label: t(`auth.passkey.lock.${minutes}`) })), { value: LOCK_OFF, label: t('auth.passkey.lock.off') }]}
                value={lockMinutes === null ? LOCK_OFF : String(lockMinutes)}
                onChange={(value) => {
                  if (!setLock.isPending) setLock.mutate(value === LOCK_OFF ? null : Number(value), { onError: (error) => error.code !== 'REAUTH_CANCELLED' && toastError(passkeyErrorText(t, error)) });
                }}
              />
              <p className="mt-2 text-xs leading-relaxed text-ink-muted">{t(lockMinutes === null ? 'auth.passkey.lockOffHint' : 'auth.passkey.lockHint')}</p>
            </div>
          )}
          {items.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 last:pb-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface-muted text-ink-soft">
                    <PasskeyIcon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                      {item.device ?? t('auth.sessions.unknownDevice')}
                      {item.isCurrent && <Badge tone="success">{t('auth.sessions.current')}</Badge>}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">{t('auth.passkey.times', { used: formatDateTime(item.lastUsedAt), added: formatDateTime(item.createdAt) })}</p>
                  </div>
                  <Button variant="dangerSoft" size="sm" icon="trash" onClick={() => setRemoving(item)}>
                    {t('auth.passkey.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : query.isError ? (
        <Alert
          tone="danger"
          title={t('auth.passkey.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted">{t(query.fetchStatus === 'paused' ? 'components.fallback.offlineTitle' : 'common.loading')}</p>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('auth.passkey.removeTitle')}
        message={t(removing?.isCurrent ? 'auth.passkey.removeCurrent' : 'auth.passkey.removeOther', { device: removing?.device ?? t('auth.sessions.unknownDevice') })}
        confirmLabel={t('auth.passkey.remove')}
        confirmIcon="trash"
        isPending={remove.isPending}
        error={remove.error?.code === 'REAUTH_CANCELLED' ? null : remove.error}
        onConfirm={() =>
          remove.mutate(removing, {
            onSuccess: () => {
              setRemoving(null);
              toastSuccess(t('auth.passkey.removed'));
            },
          })
        }
        onClose={() => {
          setRemoving(null);
          remove.reset();
        }}
      />
    </Card>
  );
}
