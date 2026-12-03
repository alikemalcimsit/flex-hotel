import { Link, Outlet } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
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
  const t = useT();
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label={t('marina.guard.loading')} className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title={t('marina.guard.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>{t('common.retry')}</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'MARINA') {
    return (
      <Alert tone="info" title={t('marina.guard.notMarinaTitle')}>
        {t('marina.guard.notMarinaBody')}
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
  const t = useT();
  const tabs = nav.tabs(to, childrenOf(to, role, permissions));
  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={description} actions={actions} />
        {tabs.length > 1 && <TabNav label={t('marina.section.tabs', { title })} tabs={tabs} />}
        <Outlet />
      </div>
    </MarinaGuard>
  );
}

/**
 * Tekne seçici (arama: tekne adı, ruhsat no, sahibin adı).
 * @param {{ label?: string, onPick: (boat: any) => void, error?: string, filter?: string }} props
 */
export function BoatPicker({ label, onPick, error, filter = 'ALL' }) {
  const t = useT();
  return (
    <SearchPicker
      label={label ?? t('marina.boatPicker.label')}
      placeholder={t('marina.boatPicker.placeholder')}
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
      emptyText={t('marina.boatPicker.empty')}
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
  const t = useT();
  if (!query.hasNextPage) return null;
  return (
    <div className="flex justify-center">
      <Button variant="outline" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
        {query.isFetchingNextPage ? t('common.loading') : t('marina.more.showMore')}
      </Button>
    </div>
  );
}
