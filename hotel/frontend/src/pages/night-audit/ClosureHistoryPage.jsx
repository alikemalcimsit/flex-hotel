import { useState } from 'react';
import { Button } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime, formatMoney, formatPercent } from '../../lib/format.js';
import { openShiftReportPdf, useClosures } from '../../lib/nightAudit.js';

const PAGE_SIZE = 25;

/** Kapanış geçmişi (modül 18): kapanmış günler, doluluk, gelir, kasa farkı; devir raporu PDF. */
export function ClosureHistoryPage() {
  const t = useT();
  const [page, setPage] = useState(1);
  const query = useClosures({ page, pageSize: PAGE_SIZE });

  const columns = [
    { key: 'day', header: t('nightAudit.history.day'), render: (row) => <span className="font-semibold text-ink">{row.day}</span> },
    { key: 'closedAt', header: t('nightAudit.history.closedAt'), render: (row) => <span className="text-ink-muted">{row.closedAt ? formatDateTime(row.closedAt) : '—'}</span> },
    { key: 'closedBy', header: t('nightAudit.history.closedBy'), render: (row) => row.closedBy ?? '—' },
    { key: 'occupancy', header: t('nightAudit.occupancy'), className: 'text-right', render: (row) => (row.stats ? formatPercent(row.stats.occupancyPct) : '—') },
    { key: 'revenue', header: t('nightAudit.roomRevenue'), className: 'text-right', render: (row) => (row.stats ? formatMoney(row.stats.roomRevenue, row.stats.currency) : '—') },
    { key: 'collections', header: t('nightAudit.collections'), className: 'text-right', render: (row) => (row.stats ? formatMoney(row.stats.collections, row.stats.currency) : '—') },
    {
      key: 'variance',
      header: t('nightAudit.history.variance'),
      className: 'text-right',
      render: (row) => {
        const v = row.shift?.variance;
        if (v === undefined || v === null) return '—';
        const tone = Number(v) < 0 ? 'text-sec-strong' : Number(v) > 0 ? 'text-ink' : 'text-ink-muted';
        return <span className={`font-semibold tabular-nums ${tone}`}>{formatMoney(v, row.stats?.currency ?? '')}</span>;
      },
    },
    { key: 'noShows', header: t('nightAudit.noShows'), className: 'text-right', render: (row) => row.noShowCount },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('nightAudit.history.title')} description={t('nightAudit.history.description')} />

      <DataTable
        columns={columns}
        // Kapanışın kimliği gündür (otel başına günde bir kapanış); tablo satırı `id` ile anahtarlar.
        rows={(query.data?.items ?? []).map((row) => ({ ...row, id: row.day }))}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t('nightAudit.history.emptyTitle')}
        emptyHint={t('nightAudit.history.emptyHint')}
        rowActions={(row) => (
          <Button variant="outline" size="sm" icon="fileText" onClick={() => openShiftReportPdf(row.day)}>
            {t('nightAudit.history.shiftReport')}
          </Button>
        )}
      />
    </div>
  );
}
