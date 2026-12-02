import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { useApartmentLive } from '../../lib/apartment.js';
import { useHotelContext } from '../../lib/useHotel.js';

/**
 * Apart / rezidans ekranlarının ortak parçaları (modül 64).
 */

/**
 * Tesis apart değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Apartsa canlı tazelemeyi açar.
 * @param {{ children: React.ReactNode }} props
 */
export function ApartmentGuard({ children }) {
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label="Tesis bilgisi yükleniyor…" className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title="Tesis bilgisi alınamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>Tekrar dene</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'APARTMENT') {
    return (
      <Alert tone="info" title="Bu tesis apart / rezidans değil">
        Apart ekranları yalnız türü "Apart / rezidans" olan tesiste açılır. Tür, Ayarlar → Otel bilgileri → Tesis türü alanından değiştirilir.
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
      <Alert tone="danger" title={errorTitle} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>Tekrar dene</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  return null;
}
