import { useMutation } from '@tanstack/react-query';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';

/**
 * "Bağlantıyı dene" (modül 50, `payment_gateway.setup`): kayıtlı ayarla sağlayıcıya bağlanır, ödeme almaz; sonucu altta yazar.
 * @param {{ isDirty: boolean }} props `isDirty`: formda kaydedilmemiş değişiklik var (deneme kayıtlı ayarla yapılır)
 */
export function GatewayConnectionTest({ isDirty }) {
  const t = useT();
  const test = useMutation({ mutationFn: () => apiPost('/payment-gateway/settings/test', {}) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending}>
          {test.isPending ? t('paymentGateway.test.testing') : t('paymentGateway.test.button')}
        </Button>
        <p className="text-xs text-ink-muted">{isDirty ? t('paymentGateway.test.dirtyHint') : t('paymentGateway.test.hint')}</p>
      </div>
      {test.isSuccess && (
        <Alert tone={test.data.ok ? 'success' : 'danger'} title={test.data.ok ? t('paymentGateway.test.ok') : t('paymentGateway.test.notOk')}>
          {test.data.message}
        </Alert>
      )}
      {test.isError && (
        <Alert tone="danger" title={t('paymentGateway.test.failed')}>
          {test.error.message}
        </Alert>
      )}
    </div>
  );
}
