import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { Badge, Button, Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { formatDateTime } from '../lib/format.js';

/** Telefon ve tabletlerin cihaz adı (sunucunun `device-label.js` tablosu). */
const HANDHELD = /iPhone|iPad|Android/;

/**
 * Açık oturumlar: cihaz, adres, son görülme. Kişinin kendi listesi (Hesabım) ve yöneticinin gördüğü liste aynı.
 *
 * @param {{
 *   items: Array<{ id: string, device: string | null, ip: string | null, hotelName: string, ssoProvider: 'GOOGLE' | 'MICROSOFT' | null, createdAt: string, lastSeenAt: string, isCurrent: boolean, hasPush: boolean, hasPasskey: boolean }>,
 *   total: number,
 *   onClose?: (session: { id: string }) => void,
 *   closingId?: string | null,
 * }} props `onClose` verilmezse salt okunur; bu cihazın satırında kapatma yok (çıkış yapılır)
 */
export function SessionList({ items, total, onClose, closingId = null }) {
  const t = useT();
  if (items.length === 0) return <p className="text-sm text-ink-muted">{t('auth.sessions.empty')}</p>;
  return (
    <>
      <ul className="divide-y divide-line">
        {items.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0">
            <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface-muted text-ink-soft">
              <Icon name={HANDHELD.test(session.device ?? '') ? 'phone' : 'globe'} className="size-5" />
            </span>
            <div className="min-w-0 flex-1 basis-52">
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                {session.device ?? t('auth.sessions.unknownDevice')}
                {session.isCurrent && <Badge tone="success">{t('auth.sessions.current')}</Badge>}
                {session.hasPush && <Badge tone="info">{t('auth.sessions.hasPush')}</Badge>}
                {session.hasPasskey && <Badge tone="info">{t('auth.sessions.hasPasskey')}</Badge>}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {[session.hotelName, session.ip, session.ssoProvider && t('auth.sso.sessionVia', { provider: SSO_PROVIDER_LABELS[session.ssoProvider] })].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {t(session.isCurrent ? 'auth.sessions.timesCurrent' : 'auth.sessions.times', {
                  seen: formatDateTime(session.lastSeenAt),
                  opened: formatDateTime(session.createdAt),
                })}
              </p>
            </div>
            {onClose && !session.isCurrent && (
              <Button variant="dangerSoft" size="sm" icon="logout" disabled={closingId !== null} onClick={() => onClose(session)}>
                {closingId === session.id ? t('auth.sessions.closing') : t('auth.sessions.close')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {total > items.length && <p className="mt-4 text-xs text-ink-muted">{t('auth.sessions.more', { shown: items.length, total })}</p>}
    </>
  );
}
