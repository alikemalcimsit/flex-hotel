import { Link, Outlet } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { api, withQuery } from '../../lib/api.js';
import { dormKeys, useDormLive } from '../../lib/dormitory.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { childrenOf } from '../../layout/navigation.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Yurt ekranlarının ortak parçaları (modül 65).
 */

/**
 * Tesis yurt değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Yurtsa canlı tazelemeyi açar.
 * @param {{ children: React.ReactNode }} props
 */
export function DormGuard({ children }) {
  const t = useT();
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label={t('dormitory.guard.loading')} className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title={t('dormitory.guard.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>{t('common.retry')}</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'DORMITORY') {
    return (
      <Alert tone="info" title={t('dormitory.guard.notDormTitle')}>
        {t('dormitory.guard.notDormBody')}
      </Alert>
    );
  }
  return <DormLive>{children}</DormLive>;
}

/** @param {{ children: React.ReactNode }} props */
function DormLive({ children }) {
  useDormLive();
  return children;
}

/**
 * Sekmeli yurt bölümü (alt sayfalar menüden; izin olmayan sekme görünmez).
 * @param {{ to: string, title: string, description: string, actions?: React.ReactNode }} props
 */
export function DormSection({ to, title, description, actions }) {
  const t = useT();
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const nav = useNavText();
  const tabs = nav.tabs(to, childrenOf(to, role, permissions));
  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={description} actions={actions} />
        {tabs.length > 1 && <TabNav label={t('dormitory.section.tabs', { title })} tabs={tabs} />}
        <Outlet />
      </div>
    </DormGuard>
  );
}

/**
 * Öğrenci seçici (arama: ad, soyad, öğrenci no, okul, kart).
 * @param {{ label?: string, onPick: (student: any) => void, error?: string, filter?: string }} props
 */
export function StudentPicker({ label, onPick, error, filter = 'ALL' }) {
  const t = useT();
  return (
    <SearchPicker
      label={label ?? t('dormitory.picker.label')}
      placeholder={t('dormitory.picker.placeholder')}
      queryOf={(term) => ({
        queryKey: dormKeys.students({ search: term, filter, picker: true }),
        queryFn: () => api(withQuery('/dormitory/students', { search: term, filter, limit: 10 })),
      })}
      itemsOf={(data) => data?.items ?? []}
      renderItem={(student) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-ink">{student.name}</span>
          <span className="truncate text-xs text-ink-muted">
            {student.school}
            {student.studentNo ? ` · ${student.studentNo}` : ''}
            {student.current?.bed ? ` · ${student.current.bed}` : ''}
          </span>
        </span>
      )}
      onPick={onPick}
      emptyText={t('dormitory.picker.empty')}
      error={error}
    />
  );
}

/** Öğrenci adına bağlantı. @param {{ id: string, name: string }} props */
export function StudentLink({ id, name }) {
  return (
    <Link to={`/yurt/ogrenciler/${id}`} className="font-semibold text-ink hover:underline">
      {name}
    </Link>
  );
}

/** @param {{ tone: string, children: React.ReactNode }} props */
export function Tag({ tone, children }) {
  return <Badge tone={tone}>{children}</Badge>;
}
