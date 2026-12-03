import { Button, Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { formatDateTime } from '../lib/format.js';

/**
 * Ayar formlarının kaydet şeridi: kaydet düğmesi ve kaydın son güncellenme
 * zamanı. Zaman, iki kişinin aynı ayarı düzenlediği durumda (STALE_WRITE)
 * kullanıcının neyin üstüne yazdığını görebilmesi için gösteriliyor.
 *
 * @param {{ isPending: boolean, updatedAt?: string }} props
 */
export function FormActions({ isPending, updatedAt }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-surface px-6 py-4 shadow-card">
      {updatedAt ? (
        <p className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
          <Icon name="refresh" className="size-3.5" />
          {t('components.formActions.lastUpdated', { date: formatDateTime(updatedAt) })}
        </p>
      ) : (
        <span />
      )}
      <Button type="submit" icon="check" disabled={isPending}>
        {isPending ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}
