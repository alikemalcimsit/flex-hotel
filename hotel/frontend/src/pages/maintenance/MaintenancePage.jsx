import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MAINTENANCE_CATEGORIES, MAINTENANCE_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Button, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { categoryLabel, placeText, priorityLabel, statusLabel, statusTone, ticketPath, useTickets } from '../../lib/maintenance.js';

const PAGE_SIZE = 25;
const viewOptions = (t) => [
  { value: 'OPEN', label: t('maintenance.list.viewOpen') },
  { value: 'ALL', label: t('maintenance.list.viewAll') },
];
const categoryFilter = (t) => [{ value: '', label: t('maintenance.list.allCategories') }, ...MAINTENANCE_CATEGORIES.map((v) => ({ value: v, label: categoryLabel(v) }))];
const statusFilter = (t) => [{ value: '', label: t('maintenance.list.allStatuses') }, ...MAINTENANCE_STATUSES.map((v) => ({ value: v, label: statusLabel(v) }))];

/**
 * Arıza listesi (modül 20): açık / tüm biletler, durum ve kategori süzgeci.
 * Bilet açmak `maintenance.operate` ile.
 */
export function MaintenancePage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const [view, setView] = useState('OPEN');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const query = useTickets({ view, status: status || undefined, category: category || undefined, page, pageSize: PAGE_SIZE });

  const columns = [
    { key: 'place', header: t('maintenance.col.place'), className: 'font-semibold', render: (row) => placeText(row) },
    { key: 'title', header: t('maintenance.col.title'), render: (row) => <span className="text-ink">{row.title}</span> },
    { key: 'category', header: t('maintenance.col.category'), render: (row) => categoryLabel(row.category) },
    { key: 'priority', header: t('maintenance.col.priority'), render: (row) => priorityLabel(row.priority) },
    { key: 'status', header: t('maintenance.col.status'), render: (row) => <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge> },
    { key: 'createdAt', header: t('maintenance.col.createdAt'), className: 'text-right', render: (row) => <span className="text-ink-muted">{formatDateTime(row.createdAt)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('maintenance.list.title')}
        description={t('maintenance.list.description')}
        actions={can(PERMISSIONS.MAINTENANCE_OPERATE) && <Button icon="plus" onClick={() => navigate('/teknik-servis/yeni')}>{t('maintenance.list.newTicket')}</Button>}
      />

      <div className="flex flex-wrap items-end gap-3">
        <ChoiceChips label={t('maintenance.list.view')} options={viewOptions(t)} value={view} onChange={(v) => { setView(v); setPage(1); }} />
        <Select label={t('maintenance.col.status')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={statusFilter(t)} />
        <Select label={t('maintenance.col.category')} value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} options={categoryFilter(t)} />
      </div>

      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t('maintenance.list.emptyTitle')}
        emptyHint={t('maintenance.list.emptyHint')}
        rowActions={(row) => (
          <Button variant="outline" size="sm" icon="arrowRight" onClick={() => navigate(ticketPath(row.id))}>
            {t('maintenance.open')}
          </Button>
        )}
      />
    </div>
  );
}
