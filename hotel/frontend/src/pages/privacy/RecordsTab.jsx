import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '../../components/DataTable.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { PRIVACY_PATH, REQUEST_PARAM, dataGroup, privacyKeys } from '../../lib/privacy.js';

/** KVKK › Silme tutanakları: neyin, ne zaman, neden silindiği. Yönetmelik gereği en az 3 yıl durur, buradan silinmez. */
export function RecordsTab() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...privacyKeys.records, page],
    queryFn: () => api(withQuery('/privacy/records', { page })),
    placeholderData: keepPreviousData,
  });

  const columns = [
    { key: 'at', header: t('privacy.records.col.at'), render: (row) => <span className="whitespace-nowrap">{formatDateTime(row.performedAt)}</span> },
    { key: 'what', header: t('privacy.records.col.what'), render: (row) => <span className="font-semibold">{row.trigger === 'REQUEST' ? t('privacy.records.guestCategory') : dataGroup(locale, row.category).title}</span> },
    { key: 'count', header: t('privacy.records.col.count'), className: 'text-right tabular-nums', render: (row) => row.records },
    {
      key: 'why',
      header: t('privacy.records.col.why'),
      render: (row) =>
        row.trigger === 'SCHEDULE' ? (
          t('privacy.records.scheduled', { date: formatDate(row.cutoff) })
        ) : row.request ? (
          <button type="button" className="font-semibold text-ink underline underline-offset-4" onClick={() => navigate(`${PRIVACY_PATH}?${REQUEST_PARAM}=${row.request.id}`)}>
            {t('privacy.records.request', { reference: row.request.reference })}
          </button>
        ) : (
          t('privacy.records.requestGone')
        ),
    },
    { key: 'by', header: t('privacy.records.col.by'), render: (row) => <span className="break-all">{row.trigger === 'SCHEDULE' ? t('privacy.records.system') : row.performedBy}</span> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-ink-muted">{t('privacy.records.description')}</p>
      <DataTable
        columns={columns}
        rows={query.data?.items}
        meta={query.data?.pagination}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.data ? null : query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t('privacy.records.empty')}
        emptyHint={t('privacy.records.emptyHint')}
      />
    </div>
  );
}
