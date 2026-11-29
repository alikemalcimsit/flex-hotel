import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { DORM_STUDENT_FILTERS, DORM_STUDENT_FILTER_LABELS } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, withQuery } from '../../lib/api.js';
import { ENROLLMENT_STATE_TONES, PRESENCE_TONES, dormKeys, enrollmentStateLabel, formatDay, presenceLabel } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { DormGuard, StudentLink, Tag } from './DormShared.jsx';
import { StudentFormDialog } from './StudentFormDialog.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;
const FILTER_OPTIONS = DORM_STUDENT_FILTERS.map((value) => ({ value, label: DORM_STUDENT_FILTER_LABELS[value] }));

/**
 * Öğrenciler (modül 65): kaydı süren / yurtta / kaydı olmayan süzgeci, arama (ad, öğrenci no, okul, kart), şu anki
 * yatağı ve kapıdaki son durumu. Yeni öğrenci kartı ön büro açar.
 */
export function StudentsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ACTIVE');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useInfiniteQuery({
    queryKey: dormKeys.students({ search, filter }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/students', { search: search || undefined, filter, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  const columns = [
    {
      key: 'name',
      header: 'Öğrenci',
      render: (row) => (
        <div className="min-w-0">
          <StudentLink id={row.id} name={row.name} />
          <span className="block truncate text-xs text-ink-muted">{row.phone ?? 'Telefon yok'}</span>
        </div>
      ),
    },
    {
      key: 'school',
      header: 'Okul',
      render: (row) => (
        <div className="min-w-0 max-w-[18rem]">
          <span className="block truncate">{row.school}</span>
          <span className="block truncate text-xs text-ink-muted">{[row.department, row.studentNo].filter(Boolean).join(' · ') || '—'}</span>
        </div>
      ),
    },
    {
      key: 'current',
      header: 'Kayıt',
      render: (row) =>
        row.current ? (
          <div>
            <span className="font-semibold">{row.current.bed ?? 'Yatak yok'}</span>
            <span className="block text-xs text-ink-muted">{row.current.termName} · ayrılış {formatDay(row.current.checkOut)}</span>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">Aktif kaydı yok</span>
        ),
    },
    {
      key: 'state',
      header: 'Durum',
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {row.current && <Tag tone={ENROLLMENT_STATE_TONES[row.current.state]}>{enrollmentStateLabel(row.current.state)}</Tag>}
          {row.current?.state === 'IN_HOUSE' && <Tag tone={PRESENCE_TONES[row.presence]}>{presenceLabel(row.presence)}</Tag>}
          {!row.hasCard && <Tag tone="neutral">Kart yok</Tag>}
        </div>
      ),
    },
  ];

  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Öğrenciler"
          description="Öğrenci kartı: misafir kartı (ad, iletişim, kimlik) + okul, giriş kartı ve veliler. Dönemlik kaydı ve taksitleri öğrencinin sayfasından."
          actions={can(PERMISSIONS.DORM_ENROLL) ? <Button icon="plus" onClick={() => setCreating(true)}>Yeni öğrenci</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label="Göster" options={FILTER_OPTIONS} value={filter} onChange={setFilter} />
          <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Ad, öğrenci no, okul ya da kart" className="lg:w-80" />
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? 'Aramaya uyan öğrenci yok' : 'Bu süzgeçte öğrenci yok'}
          emptyHint={can(PERMISSIONS.DORM_ENROLL) ? 'Yeni öğrenci kartı açıp dönemlik kayıt yapabilirsiniz.' : undefined}
        />
        {list.hasNextPage && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
              {list.isFetchingNextPage ? 'Yükleniyor…' : 'Daha fazla göster'}
            </Button>
          </div>
        )}
      </div>
      {creating && <StudentFormDialog open onClose={() => setCreating(false)} onCreated={(student) => navigate(`/yurt/ogrenciler/${student.id}`)} />}
    </DormGuard>
  );
}
