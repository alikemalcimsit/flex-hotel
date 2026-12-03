import { Alert, Badge } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { gatewayMode } from '../../lib/paymentGateway.js';

/**
 * Sanal POS durum şeridi (modül 50): kapalı, test ortamı, iyzico sandbox uyarısı; canlıda yalnız rozet.
 * @param {{ settings: { isEnabled: boolean, provider: string, environment: string } }} props
 */
export function GatewayStatusStrip({ settings }) {
  const t = useT();
  const mode = gatewayMode(settings);
  if (mode.kind === 'live') {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-soft">
        <Badge tone="success">{t('paymentGateway.strip.on')}</Badge> {mode.title}
      </p>
    );
  }
  return (
    <Alert tone={mode.tone} title={mode.title}>
      {t(`paymentGateway.strip.${mode.kind}`)}
    </Alert>
  );
}
