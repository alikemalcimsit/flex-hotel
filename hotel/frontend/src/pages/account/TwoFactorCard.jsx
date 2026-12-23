import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RECOVERY_CODE_LOW, graceDaysLeft } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost, refreshSession } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { countText, securityKeys } from '../../lib/security.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { RecoveryCodes } from './RecoveryCodes.jsx';
import { TwoFactorSetup } from './TwoFactorSetup.jsx';

/**
 * İki adımlı girişin durumu ve işlemleri: aç, telefon değiştir, yedek kod yenile, kapat (rolü için zorunlu değilse).
 *
 * @param {{ twoFactor: { enabled: boolean, required: boolean, graceUntil: string | null, enabledAt: string | null, recoveryCodesLeft: number } }} props
 */
export function TwoFactorCard({ twoFactor }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [isSettingUp, setIsSettingUp] = useState(false);
  /** Açık onay: `codes` (yedek kod yenile), `disable` (kapat) ya da null. */
  const [confirming, setConfirming] = useState(null);
  const { enabled, required, graceUntil, enabledAt, recoveryCodesLeft } = twoFactor;

  /** Üst banttaki "kurun" uyarısı oturumdaki durumdan gelir; değişince oturum da yenilenir. */
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: securityKeys.own });
    refreshSession();
  };

  const regenerate = useMutation({
    mutationFn: () => apiPost('/auth/two-factor/recovery-codes', {}),
    onSuccess: () => {
      setConfirming(null);
      queryClient.invalidateQueries({ queryKey: securityKeys.own });
    },
    onError: (error) => toastError(error.message),
  });
  const disable = useMutation({
    mutationFn: () => apiPost('/auth/two-factor/disable', {}),
    onSuccess: () => {
      setConfirming(null);
      toastSuccess(t('auth.twoFactor.disabled'));
      refresh();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Card
      title={t('auth.twoFactor.title')}
      description={t('auth.twoFactor.description')}
      actions={enabled ? <Badge tone="success">{t('auth.twoFactor.on')}</Badge> : <Badge tone={required ? 'warning' : 'neutral'}>{t('auth.twoFactor.off')}</Badge>}
    >
      {isSettingUp ? (
        <TwoFactorSetup
          onCancel={() => setIsSettingUp(false)}
          onDone={() => {
            setIsSettingUp(false);
            toastSuccess(t('auth.twoFactor.enabled'));
            refresh();
          }}
        />
      ) : enabled ? (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-ink-soft">{countText(t, 'auth.twoFactor.since', recoveryCodesLeft, { date: formatDate(enabledAt) })}</p>
          {recoveryCodesLeft < RECOVERY_CODE_LOW && <Alert tone="warning">{countText(t, 'auth.twoFactor.codesLow', recoveryCodesLeft)}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" size="sm" icon="phone" onClick={() => setIsSettingUp(true)}>
              {t('auth.twoFactor.replace')}
            </Button>
            <Button variant="outline" size="sm" icon="refresh" onClick={() => setConfirming('codes')}>
              {t('auth.twoFactor.newCodes')}
            </Button>
            {!required && (
              <Button variant="dangerSoft" size="sm" onClick={() => setConfirming('disable')}>
                {t('auth.twoFactor.disable')}
              </Button>
            )}
          </div>
          {required && <p className="text-xs text-ink-muted">{t('auth.twoFactor.requiredNote')}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {required && graceUntil && (
            <Alert tone="warning" title={countText(t, 'auth.twoFactor.mustSetUp', graceDaysLeft(graceUntil))}>
              {t('auth.twoFactor.mustSetUpText', { date: formatDate(graceUntil) })}
            </Alert>
          )}
          <Button icon="lock" className="self-start" onClick={() => setIsSettingUp(true)}>
            {t('auth.twoFactor.enable')}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirming === 'codes'}
        title={t('auth.twoFactor.newCodes')}
        message={t('auth.twoFactor.newCodesConfirm')}
        confirmLabel={t('auth.twoFactor.newCodesSubmit')}
        confirmVariant="primary"
        confirmIcon="refresh"
        isPending={regenerate.isPending}
        onConfirm={() => regenerate.mutate()}
        onClose={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'disable'}
        title={t('auth.twoFactor.disable')}
        message={t('auth.twoFactor.disableConfirm')}
        confirmLabel={t('auth.twoFactor.disable')}
        confirmIcon="lock"
        isPending={disable.isPending}
        onConfirm={() => disable.mutate()}
        onClose={() => setConfirming(null)}
      />
      {/* Kapatma düğmesi ve Esc bilerek etkisiz: kodlar bir daha gösterilmez, kişi "kaydettim" deyip bitirir. */}
      {regenerate.data && (
        <Modal open title={t('auth.recovery.newTitle')} onClose={() => toastError(t('auth.recovery.confirmFirst'))}>
          <RecoveryCodes codes={regenerate.data.recoveryCodes} onDone={() => regenerate.reset()} />
        </Modal>
      )}
    </Card>
  );
}
