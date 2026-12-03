import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { useApartmentLive } from '../../lib/apartment.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { tNow } from '../../i18n/translate.js';

/**
 * Apart / rezidans ekranlarının ortak parçaları (modül 64).
 */

/**
 * Tesis apart değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Apartsa canlı tazelemeyi açar.
 * @param {{ children: React.ReactNode }} props
 */
export function ApartmentGuard({ children }) {
  const t = useT();
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label={t('apartment.shared.hotelLoading')} className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title={t('apartment.shared.hotelLoadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>{t('common.retry')}</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'APARTMENT') {
    return (
      <Alert tone="info" title={t('apartment.shared.notApartmentTitle')}>
        {t('apartment.shared.notApartmentBody')}
      </Alert>
    );
  }
  return <ApartmentLive>{children}</ApartmentLive>;
}

/** @param {{ children: React.ReactNode }} props */
function ApartmentLive({ children }) {
  useApartmentLive();
  return children;
}

/** Kira sözleşmesine bağlantı. @param {{ id: string, children: React.ReactNode }} props */
export function LeaseLink({ id, children }) {
  return (
    <Link to={`/apart/sozlesmeler/${id}`} className="font-semibold text-ink hover:underline">
      {children}
    </Link>
  );
}

/** @param {{ tone: string, children: React.ReactNode }} props */
export function Tag({ tone, children }) {
  return <Badge tone={tone}>{children}</Badge>;
}

/** Bir sorgunun yükleniyor / hata hâli; ikisi de değilse null. @param {{ query: any, label: string, errorTitle: string }} props */
export function QueryState({ query, label, errorTitle }) {
  if (query.isPending) return <Spinner label={label} className="py-12" />;
  if (query.isError) {
    return (
      <Alert tone="danger" title={errorTitle} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{tNow('common.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  return null;
}
