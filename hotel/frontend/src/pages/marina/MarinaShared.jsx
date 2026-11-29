import { Link, Outlet } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { api, withQuery } from '../../lib/api.js';
import { formatMeters, marinaKeys, useMarinaLive } from '../../lib/marina.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { childrenOf } from '../../layout/navigation.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Marina ekranlarının ortak parçaları (modül 67).
 */

/**
 * Tesis marina değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Marinaysa canlı tazelemeyi
 * açar.
 * @param {{ children: React.ReactNode }} props
 */
export function MarinaGuard({ children }) {
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label="Tesis bilgisi yükleniyor…" className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title="Tesis bilgisi alınamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>Tekrar dene</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'MARINA') {
    return (
      <Alert tone="info" title="Bu tesis marina değil">
        Marina ekranları yalnız türü "Marina" olan tesiste açılır. Tür, Ayarlar → Otel bilgileri → Tesis türü alanından değiştirilir.
      </Alert>
    );
  }
  return <MarinaLive>{children}</MarinaLive>;
}

/** @param {{ children: React.ReactNode }} props */
function MarinaLive({ children }) {
  useMarinaLive();
  return children;
}

/**
 * Sekmeli marina bölümü (alt sayfalar menüden; izin olmayan sekme görünmez).
 * @param {{ to: string, title: string, description: string, actions?: React.ReactNode }} props
 */
export function MarinaSection({ to, title, description, actions }) {
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const nav = useNavText();
  const tabs = nav.tabs(to, childrenOf(to, role, permissions));
  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={description} actions={actions} />
        {tabs.length > 1 && <TabNav label={`${title} sayfaları`} tabs={tabs} />}
        <Outlet />
      </div>
    </MarinaGuard>
  );
}

/**
 * Tekne seçici (arama: tekne adı, ruhsat no, sahibin adı).
 * @param {{ label?: string, onPick: (boat: any) => void, error?: string, filter?: string }} props
 */
export function BoatPicker({ label = 'Tekne', onPick, error, filter = 'ALL' }) {
  return (
    <SearchPicker
      label={label}
      placeholder="Tekne adı, ruhsat no ya da sahibi"
      queryOf={(term) => ({
        queryKey: marinaKeys.boats({ search: term, filter, picker: true }),
        queryFn: () => api(withQuery('/marina/boats', { search: term, filter, limit: 10 })),
      })}
      itemsOf={(data) => data?.items ?? []}
      renderItem={(boat) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-ink">{boat.name}</span>
          <span className="truncate text-xs text-ink-muted">
            {formatMeters(boat.length)} · {boat.ownerName}
            {boat.current?.berth ? ` · ${boat.current.berth}` : ''}
          </span>
        </span>
      )}
      onPick={onPick}
      emptyText="Bu aramaya uyan tekne yok"
      error={error}
    />
  );
}

/** Tekne adına bağlantı. @param {{ id: string, name: string }} props */
export function BoatLink({ id, name }) {
  return (
    <Link to={`/marina/tekneler/${id}`} className="font-semibold text-ink hover:underline">
      {name}
    </Link>
  );
}

/** Sözleşmeye bağlantı. @param {{ id: string, children: React.ReactNode }} props */
export function ContractLink({ id, children }) {
  return (
    <Link to={`/marina/sozlesmeler/${id}`} className="font-semibold text-ink hover:underline">
      {children}
    </Link>
  );
}

/** @param {{ tone: string, children: React.ReactNode }} props */
export function Tag({ tone, children }) {
  return <Badge tone={tone}>{children}</Badge>;
}

/** Sayfalı listenin "daha fazla" düğmesi. @param {{ query: any }} props */
export function MoreButton({ query }) {
  if (!query.hasNextPage) return null;
  return (
    <div className="flex justify-center">
      <Button variant="outline" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
        {query.isFetchingNextPage ? 'Yükleniyor…' : 'Daha fazla göster'}
      </Button>
    </div>
  );
}
