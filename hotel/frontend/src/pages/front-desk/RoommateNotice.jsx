import { Alert } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * Oda paylaşımı (paket C): girişte arkadaşı içeride mi bekleniyor mu, çıkışta odanın dolu kalacağı ve kartın geri alınacağı.
 * @param {{ roommates?: Array<{ id: string, name: string, inHouse: boolean }>, stage: 'CHECK_IN' | 'CHECK_OUT' }} props
 */
export function RoommateNotice({ roommates = [], stage }) {
  const t = useT();
  const inHouse = roommates.filter((row) => row.inHouse).map((row) => row.name);
  const expected = roommates.filter((row) => !row.inHouse).map((row) => row.name);
  if (stage === 'CHECK_OUT') {
    if (inHouse.length === 0) return null;
    return <Alert tone="info" title={t('stay.share.checkOutTitle', { names: inHouse.join(', ') })}>{t('stay.share.checkOutBody')}</Alert>;
  }
  if (roommates.length === 0) return null;
  return (
    <Alert tone="info" title={t('stay.share.checkInTitle')}>
      {[inHouse.length ? t('stay.share.checkInInHouse', { names: inHouse.join(', ') }) : null, expected.length ? t('stay.share.checkInExpected', { names: expected.join(', ') }) : null].filter(Boolean).join(' ')}
    </Alert>
  );
}
