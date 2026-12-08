import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Button, Card } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { useLicense } from '../../lib/useModule.js';

/** Kurulum sonrası liste: modül anahtarı (yoksa her zaman), bağlantı, sözlük anahtarı. */
const CHECKLIST = Object.freeze([
  { id: 'prices', to: '/ayarlar/oda-tipleri' },
  { id: 'users', to: '/ayarlar/kullanicilar' },
  { id: 'kbs', module: 'kbs', to: '/kbs' },
  { id: 'invoicing', module: 'invoicing', to: '/faturalar' },
  { id: 'payment', module: 'payment-gateway', to: '/sanal-pos' },
  { id: 'channels', module: 'channel-manager', to: '/kanallar' },
  { id: 'devices', module: 'devices', to: '/donanim' },
]);

/**
 * Kurulum sonucu: özet, (varsa) ilk giriş bilgileri — yalnız burada görünür — ve "sıradaki adımlar" listesi.
 *
 * @param {{ result: { rooms: number, roomTypes: number, seasons: number, modules: string[], credentials?: { name: string, email: string, role: string, password: string }[] }, onNavigate: (to: string) => void }} props
 */
export function SetupDone({ result, onNavigate }) {
  const t = useT();
  const { modules: licensed } = useLicense();
  const [copied, setCopied] = useState(false);
  const credentials = result.credentials ?? [];
  const open = (item) => !item.module || result.modules.includes(item.module) || (Array.isArray(licensed) && licensed.includes(item.module));

  async function copyAll() {
    const lines = credentials.map((credential) => `${credential.name}\t${credential.email}\t${credential.password}`).join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card title={t('setup.done.title')}>
        <p className="mb-4 text-sm text-ink-soft">{t(result.rooms === 0 ? 'setup.done.bodyNoRooms' : 'setup.done.body', { rooms: result.rooms, roomTypes: result.roomTypes, seasons: result.seasons })}</p>
        <div className="flex gap-3">
          <Button onClick={() => onNavigate('/')}>{t('setup.done.goHome')}</Button>
          <Button variant="outline" onClick={() => onNavigate('/odalar')}>{t('setup.done.goRooms')}</Button>
        </div>
      </Card>

      {credentials.length > 0 && (
        <Card title={t('setup.done.credentialsTitle')}>
          <Alert tone="warning">{t('setup.done.credentialsWarning')}</Alert>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs text-ink-muted">
                  <th className="py-1 pr-4">{t('setup.done.colName')}</th>
                  <th className="py-1 pr-4">{t('setup.done.colEmail')}</th>
                  <th className="py-1 pr-4">{t('setup.done.colRole')}</th>
                  <th className="py-1">{t('setup.done.colPassword')}</th>
                </tr>
              </thead>
              <tbody>
                {credentials.map((credential) => (
                  <tr key={credential.email} className="border-t border-black/10">
                    <td className="py-2 pr-4">{credential.name}</td>
                    <td className="py-2 pr-4">{credential.email}</td>
                    <td className="py-2 pr-4">{t(`layout.role.${credential.role}`, ROLE_LABELS[credential.role] ?? credential.role)}</td>
                    <td className="py-2 font-mono">{credential.password}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Button variant="outline" size="sm" onClick={copyAll}>{copied ? t('setup.done.copied') : t('setup.done.copy')}</Button>
          </div>
        </Card>
      )}

      <Card title={t('setup.done.checklistTitle')}>
        <ul className="flex flex-col gap-2 text-sm">
          {CHECKLIST.filter(open).map((item) => (
            <li key={item.id}>
              <Link to={item.to} className="font-semibold text-ink underline">{t(`setup.done.check.${item.id}`)}</Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
