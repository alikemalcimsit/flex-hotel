import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { useT } from '../i18n/index.jsx';
import { formatDateTime } from '../lib/format.js';
import { ProviderLogo } from './ProviderLogo.jsx';

/**
 * Kişinin eşleşmiş Google / Microsoft hesapları; Hesabım ve yöneticinin Güvenlik penceresi aynı listeyi gösterir.
 * @param {{ items: Array<{ provider: 'GOOGLE' | 'MICROSOFT', email: string, lastLoginAt: string }> }} props
 */
export function SsoIdentityList({ items }) {
  const t = useT();
  return (
    <ul className="flex flex-col gap-3">
      {items.map((identity) => (
        <li key={identity.provider} className="flex items-center gap-3 text-sm">
          <ProviderLogo provider={identity.provider} />
          <span className="min-w-0">
            <span className="block truncate font-bold text-ink">
              {SSO_PROVIDER_LABELS[identity.provider]} · {identity.email}
            </span>
            <span className="block text-xs text-ink-muted">{t('auth.sso.lastLogin', { date: formatDateTime(identity.lastLoginAt) })}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
