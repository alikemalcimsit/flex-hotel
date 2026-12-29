import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SessionList } from '../../components/SessionList.jsx';
import { SsoIdentityList } from '../../components/SsoIdentityList.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { countText, securityKeys } from '../../lib/security.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Yöneticinin bir kişinin güvenliğiyle ilgili yapabildikleri (modül 71): kilidi açma, telefonunu kaybedenin iki adımlı
 * girişini sıfırlama, şifre sıfırlama, Google / Microsoft eşleşmesini kaldırma, açık oturumları görme ve kapatma.
 *
 * @param {{
 *   user: { id: string, name: string, email: string, twoFactorEnabled: boolean, lockedUntil: string | null, ssoIdentities: Array<{ provider: 'GOOGLE' | 'MICROSOFT', email: string, lastLoginAt: string }> },
 *   isSelf: boolean,
 *   canManage: boolean,
 *   onResetPassword: () => void,
 *   onClose: () => void,
 * }} props
 */
export function UserSecurityModal({ user, isSelf, canManage, onResetPassword, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  /** Açık onay: `reset` (iki adımlı girişi sıfırla), `unlink` (eşleşmeyi kaldır), `closeAll` (oturumları kapat) ya da null. */
  const [confirming, setConfirming] = useState(null);
  const sessionsKey = securityKeys.userSessions(user.id);
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => api(`/users/${user.id}/sessions`) });

  /** Liste ve bu pencere aynı kaydı gösterir; ikisi birden tazelenir. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] });
  const action = (request, message) => ({
    mutationFn: request,
    onSuccess: (data) => {
      setConfirming(null);
      toastSuccess(message(data));
    },
    onError: (error) => toastError(error.message),
    onSettled: refresh,
  });

  const unlock = useMutation(action(() => apiPost(`/users/${user.id}/unlock`, {}), () => t('settings.userSecurity.unlocked')));
  const reset = useMutation(action(() => apiPost(`/users/${user.id}/reset-two-factor`, {}), () => t('settings.userSecurity.resetDone')));
  const unlink = useMutation(action(() => apiPost(`/users/${user.id}/unlink-sso`, {}), () => t('settings.userSecurity.unlinked')));
  const closeOne = useMutation(action((session) => apiDelete(`/users/${user.id}/sessions/${session.id}`), () => t('auth.sessions.closed')));
  const closeAll = useMutation(action(() => apiDelete(`/users/${user.id}/sessions`), ({ closed }) => countText(t, 'settings.userSecurity.allClosed', closed)));
  const busy = unlock.isPending || reset.isPending || unlink.isPending || closeOne.isPending || closeAll.isPending;
  const hasSessions = (sessions.data?.items.length ?? 0) > 0;

  return (
    <Modal
      open
      size="lg"
      title={t('settings.userSecurity.title', { name: user.name })}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {user.lockedUntil && (
          <Alert
            tone="warning"
            title={t('settings.userSecurity.lockedTitle')}
            action={
              canManage && (
                <Button variant="outline" size="sm" icon="key" disabled={busy} onClick={() => unlock.mutate()}>
                  {t('settings.userSecurity.unlock')}
                </Button>
              )
            }
          >
            {t('settings.userSecurity.lockedText', { until: formatDateTime(user.lockedUntil) })}
          </Alert>
        )}

        <section className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-64">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
              {t('auth.twoFactor.title')}
              {user.twoFactorEnabled ? <Badge tone="success">{t('auth.twoFactor.on')}</Badge> : <Badge tone="neutral">{t('auth.twoFactor.off')}</Badge>}
            </h3>
            <p className="mt-1 text-sm text-ink-muted">
              {t(isSelf ? 'settings.userSecurity.self' : user.twoFactorEnabled ? 'settings.userSecurity.resetHint' : 'settings.userSecurity.offHint')}
            </p>
          </div>
          {canManage && !isSelf && user.twoFactorEnabled && (
            <Button variant="dangerSoft" size="sm" icon="rotateCcw" disabled={busy} onClick={() => setConfirming('reset')}>
              {t('settings.userSecurity.reset')}
            </Button>
          )}
        </section>

        {canManage && !isSelf && (
          <section className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="text-sm font-bold text-ink">{t('settings.users.password')}</h3>
              <p className="mt-1 text-sm text-ink-muted">{t('settings.userSecurity.passwordHint')}</p>
            </div>
            <Button variant="outline" size="sm" icon="lock" disabled={busy} onClick={onResetPassword}>
              {t('settings.userSecurity.resetPassword')}
            </Button>
          </section>
        )}

        {user.ssoIdentities.length > 0 && (
          <section className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="text-sm font-bold text-ink">{t('auth.sso.title')}</h3>
              <p className="mb-3 mt-1 text-sm text-ink-muted">{t('settings.userSecurity.unlinkHint')}</p>
              <SsoIdentityList items={user.ssoIdentities} />
            </div>
            {canManage && (
              <Button variant="dangerSoft" size="sm" icon="close" disabled={busy} onClick={() => setConfirming('unlink')}>
                {t('settings.userSecurity.unlink')}
              </Button>
            )}
          </section>
        )}

        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-ink">{t('auth.sessions.title')}</h3>
            {canManage && !isSelf && hasSessions && (
              <Button variant="dangerSoft" size="sm" icon="logout" disabled={busy} onClick={() => setConfirming('closeAll')}>
                {t('settings.userSecurity.closeAll')}
              </Button>
            )}
          </div>
          {sessions.isPending ? (
            <Spinner className="py-6" />
          ) : sessions.isError ? (
            <Alert
              tone="danger"
              title={t('auth.sessions.loadFailed')}
              action={
                <Button variant="outline" size="sm" icon="refresh" onClick={() => sessions.refetch()}>
                  {t('common.retry')}
                </Button>
              }
            >
              {sessions.error.message}
            </Alert>
          ) : (
            <SessionList
              items={sessions.data.items}
              total={sessions.data.total}
              onClose={canManage ? (session) => closeOne.mutate(session) : undefined}
              closingId={closeOne.isPending ? closeOne.variables.id : null}
            />
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirming === 'reset'}
        title={t('settings.userSecurity.reset')}
        message={t('settings.userSecurity.resetConfirm', { name: user.name })}
        confirmLabel={t('settings.userSecurity.reset')}
        confirmIcon="rotateCcw"
        isPending={reset.isPending}
        onConfirm={() => reset.mutate()}
        onClose={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'unlink'}
        title={t('settings.userSecurity.unlink')}
        message={t('settings.userSecurity.unlinkConfirm', { email: user.email })}
        confirmLabel={t('settings.userSecurity.unlink')}
        confirmIcon="close"
        isPending={unlink.isPending}
        onConfirm={() => unlink.mutate()}
        onClose={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'closeAll'}
        title={t('settings.userSecurity.closeAll')}
        message={t('settings.userSecurity.closeAllConfirm', { name: user.name })}
        confirmLabel={t('settings.userSecurity.closeAll')}
        confirmIcon="logout"
        isPending={closeAll.isPending}
        onConfirm={() => closeAll.mutate()}
        onClose={() => setConfirming(null)}
      />
    </Modal>
  );
}
