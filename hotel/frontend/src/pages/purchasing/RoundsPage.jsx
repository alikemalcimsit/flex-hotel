import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PURCHASE_ROUND_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { dayText } from '../../lib/banquet.js';
import { formatDate } from '../../lib/format.js';
import { purchasingKeys } from '../../lib/kitchen.js';
import { useDebounced } from '../../lib/pos.js';
import { ROUND_STATUS_TONES } from '../../lib/purchasingFormat.js';

const PAGE_SIZE = 25;

/**
 * Teklif turları (modül 45): numara, ihtiyaç, malzeme / teklif sayısı, siparişe dönen satır, durum.
 * Arama: tur numarası ya da malzeme adı. Tur "Açık satırlar"dan açılır.
 */
export function RoundsPage() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('kitchen.common.any') }, ...PURCHASE_ROUND_STATUSES.map((value) => ({ value, label: t(`purchasing.roundStatus.${value}`) }))];
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, status]);
  const filters = { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: purchasingKeys.rounds(filters), queryFn: () => api(withQuery('/purchasing/rounds', filters)), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'number',
      header: t('purchasing.rounds.colRound'),
      render: (row) => (
        <Link to={`/satin-alma/teklif-turlari/${row.id}`} className="block hover:underline">
          <span className="block font-mono font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">{row.createdBy}</span>
        </Link>
      ),
    },
    { key: 'neededBy', header: t('purchasing.openLines.earliest'), render: (row) => dayText(row.neededBy) },
    { key: 'lines', header: t('kitchen.stockItems.colItem'), className: 'text-right tabular-nums', render: (row) => row.lines },
    { key: 'quotes', header: t('purchasing.rounds.colQuotes'), className: 'text-right tabular-nums', render: (row) => row.quotes },
    {
      key: 'progress',
      header: t('purchasing.rounds.colOrdered'),
      render: (row) => (
        <span className="tabular-nums">
          {row.orderedLines} / {row.lines}
          {row.releasedLines > 0 && <span className="text-xs text-ink-muted"> · {t('purchasing.rounds.released', { count: row.releasedLines })}</span>}
        </span>
      ),
    },
    { key: 'created', header: t('purchasing.common.created'), render: (row) => formatDate(row.createdAt) },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={ROUND_STATUS_TONES[row.status]}>{t(`purchasing.roundStatus.${row.status}`)}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Input label={t('kitchen.common.search')} name="round-search" placeholder={t('purchasing.rounds.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Select label={t('kitchen.common.status')} name="round-status" options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-48" />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || status ? t('purchasing.rounds.emptyFiltered') : t('purchasing.rounds.empty')}
        emptyHint={search || status ? undefined : t('purchasing.rounds.emptyHint')}
      />
    </div>
  );
}
