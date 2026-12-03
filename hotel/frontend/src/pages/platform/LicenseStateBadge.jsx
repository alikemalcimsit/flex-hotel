import { Badge } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { licenseStateView } from '../../lib/licenseView.js';

/** Hesaplanan lisans durumu rozeti (platform listesi ve otel ayrıntısı). */
export function LicenseStateBadge({ license }) {
  const t = useT();
  const view = licenseStateView(license);
  return <Badge tone={view.tone}>{t(view.key)}</Badge>;
}
