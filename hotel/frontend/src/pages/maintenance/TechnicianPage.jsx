import { useNavigate } from 'react-router-dom';
import { Badge, Button } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime } from '../../lib/format.js';
import { toastSuccess } from '../../store/toast.js';
import { categoryLabel, placeText, priorityLabel, statusLabel, statusTone, ticketPath, useTickets } from '../../lib/maintenance.js';
import { RowActions } from './RowActions.jsx';

const PAGE_SIZE = 50;

/** Teknisyen görünümü (modül 20): bana atanan açık biletler, hızlı başla / bitti. */
export function TechnicianPage() {
  const t = useT();
  const navigate = useNavigate();
  const query = useTickets({ view: 'MINE', page: 1, pageSize: PAGE_SIZE });

  const columns = [
    { key: 'place', header: t('maintenance.col.place'), className: 'font-semibold', render: (row) => placeText(row) },
    { key: 'title', header: t('maintenance.col.title'), render: (row) => row.title },
    { key: 'category', header: t('maintenance.col.category'), render: (row) => categoryLabel(row.category) },
    { key: 'priority', header: t('maintenance.col.priority'), render: (row) => priorityLabel(row.priority) },
    { key: 'status', header: t('maintenance.col.status'), render: (row) => <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge> },
    { key: 'createdAt', header: t('maintenance.col.createdAt'), className: 'text-right', render: (row) => <span className="text-ink-muted">{formatDateTime(row.createdAt)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('maintenance.mine.title')} description={t('maintenance.mine.description')} />
      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        emptyTitle={t('maintenance.mine.emptyTitle')}
        emptyHint={t('maintenance.mine.emptyHint')}
        rowActions={(row) => (
          <div className="flex gap-2">
            <RowActions ticket={row} onDone={() => toastSuccess(t('maintenance.mine.updated'))} />
            <Button variant="ghost" size="sm" icon="arrowRight" onClick={() => navigate(ticketPath(row.id))}>{t('maintenance.open')}</Button>
          </div>
        )}
      />
    </div>
  );
}
