import { Alert, Badge } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * KBS durum şeridi (modül 58): kapalıysa "girişler bildirilmiyor", test ortamındaysa açık uyarı (bildirimler dışarı gitmez),
 * yoksa etkin sağlayıcı.
 * @param {{ data: { settings: { isEnabled: boolean, provider: string } } }} props
 */
export function KbsStatusStrip({ data }) {
  const t = useT();
  const { isEnabled, provider } = data.settings;
  const isTest = provider === 'TEST';
  return (
    <div className="flex flex-col gap-2">
      {!isEnabled && (
        <Alert tone="warning" title={t('kbs.strip.offTitle')}>
          {t('kbs.strip.offBody')}
        </Alert>
      )}
      {isTest && (
        <Alert tone="danger" title={t('kbs.strip.testTitle')}>
          {t('kbs.strip.testBody')}
        </Alert>
      )}
      {isEnabled && !isTest && (
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <Badge tone="success">{t('kbs.strip.on')}</Badge> {t(`kbs.provider.${provider}`, provider)}
        </p>
      )}
    </div>
  );
}
