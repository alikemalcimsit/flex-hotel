import { useMutation } from '@tanstack/react-query';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';

/**
 * "Bağlantıyı dene" (modül 58, `kbs.manage`): kayıtlı ayarla sağlayıcıya bağlanır, bildirim göndermez; sonucu altta yazar.
 * @param {{ isDirty: boolean }} props `isDirty`: formda kaydedilmemiş değişiklik var (deneme kayıtlı ayarla yapılır)
 */
export function KbsConnectionTest({ isDirty }) {
  const t = useT();
  const test = useMutation({ mutationFn: () => apiPost('/kbs/settings/test', {}) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending}>
          {test.isPending ? t('kbs.test.testing') : t('kbs.test.run')}
        </Button>
        <p className="text-xs text-ink-muted">{isDirty ? t('kbs.test.dirtyHint') : t('kbs.test.hint')}</p>
      </div>
      {test.isSuccess && (
        <Alert tone={test.data.ok ? 'success' : 'danger'} title={test.data.ok ? t('kbs.test.ok') : t('kbs.test.fail')}>
          {test.data.message}
        </Alert>
      )}
      {test.isError && (
        <Alert tone="danger" title={t('kbs.test.error')}>
          {test.error.message}
        </Alert>
      )}
    </div>
  );
}
