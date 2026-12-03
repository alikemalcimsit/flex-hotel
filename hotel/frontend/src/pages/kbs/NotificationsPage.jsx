import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { KBS_KINDS, KBS_STATES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { KBS_PAGE_SIZE, kbsKeys, kbsRoomText, kbsStateTone } from '../../lib/kbs.js';
import { useDebounced } from '../../lib/pos.js';

const detailPath = (row) => `/kbs/bildirimler/${row.id}`;

/** @param {(key: string, fallbackOrVars?: any, vars?: any) => string} t */
const buildColumns = (t) => [
  {
    key: 'createdAt',
    header: t('kbs.list.time'),
    className: 'whitespace-nowrap text-xs',
    render: (row) => (
      <Link to={detailPath(row)} className="font-semibold text-ink hover:underline">
        {formatDateTime(row.createdAt)}
      </Link>
    ),
  },
  { key: 'kind', header: t('kbs.list.kind'), className: 'whitespace-nowrap', render: (row) => t(`kbs.kind.${row.kind}`, row.kind) },
  {
    key: 'guest',
    header: t('kbs.list.guest'),
    render: (row) => (
      <span className="block">
        <span className="block font-semibold text-ink">{row.guestName}</span>
        <span className="block text-xs text-ink-muted">{[row.documentMasked, row.nationality].filter(Boolean).join(' · ') || t('kbs.list.noDocument')}</span>
      </span>
    ),
  },
  { key: 'room', header: t('kbs.list.room'), className: 'whitespace-nowrap tabular-nums', render: kbsRoomText },
  {
    key: 'reservation',
    header: t('kbs.list.reservation'),
    className: 'whitespace-nowrap',
    render: (row) =>
      row.confirmationCode ? (
        <Link to={`/rezervasyonlar/${row.reservationId}`} className="font-mono text-xs font-semibold text-ink hover:underline">
          {row.confirmationCode}
        </Link>
      ) : (
        '—'
      ),
  },
  { key: 'state', header: t('kbs.list.state'), render: (row) => <Badge tone={kbsStateTone(row.state)}>{t(`kbs.state.${row.state}`, row.state)}</Badge> },
  { key: 'attempts', header: t('kbs.list.attempts'), className: 'text-right tabular-nums', render: (row) => row.attempts },
  { key: 'lastMessage', header: t('kbs.list.lastMessage'), className: 'max-w-xs text-xs text-ink-soft', render: (row) => row.lastMessage ?? '—' },
];

/**
 * KBS bildirimleri (modül 58): özet (sırada, gönderilemedi, bugün bildirilen), açık olanlar / durum / tür / tarih / arama
 * süzgeçli liste. Satır ayrıntıya, rezervasyon kodu rezervasyona gider.
 */
export function NotificationsPage() {
  const t = useT();
  const viewOptions = [
    { value: 'open', label: t('kbs.list.viewOpen') },
    { value: 'all', label: t('kbs.list.all') },
  ];
  const stateOptions = [{ value: '', label: t('kbs.list.all') }, ...KBS_STATES.map((value) => ({ value, label: t(`kbs.state.${value}`) }))];
  const kindOptions = [{ value: '', label: t('kbs.list.all') }, ...KBS_KINDS.map((value) => ({ value, label: t(`kbs.kind.${value}`) }))];
  const [view, setView] = useState('open');
  const [state, setState] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [view, state, kind, from, to, search]);

  const filters = {
    open: view === 'open' && !state ? 'true' : undefined,
    state: state || undefined,
    kind: kind || undefined,
    from: from || undefined,
    to: to || undefined,
    search: search || undefined,
    page,
    pageSize: KBS_PAGE_SIZE,
  };
  const list = useQuery({ queryKey: kbsKeys.notifications(filters), queryFn: () => api(withQuery('/kbs/notifications', filters)), placeholderData: keepPreviousData });
  const summary = useQuery({ queryKey: kbsKeys.summary, queryFn: () => api('/kbs/summary') });
  const counts = summary.data;
  /** Özet kutusu süzgeç düğmesi: aynısına yeniden basınca kaldırır. @param {string} next */
  const pickState = (next) => setState((current) => (current === next ? '' : next));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('kbs.list.pending')} value={counts?.pending} hint={t('kbs.list.pendingHint')} icon="clock" selected={state === 'PENDING'} onClick={() => pickState('PENDING')} />
        <SummaryTile label={t('kbs.list.failed')} value={counts?.failed} hint={t('kbs.list.failedHint')} icon="alertTriangle" tone={counts?.failed ? 'danger' : 'neutral'} selected={state === 'FAILED'} onClick={() => pickState('FAILED')} />
        <SummaryTile label={t('kbs.list.sentToday')} value={counts?.sentToday} hint={t('kbs.list.sentTodayHint')} icon="checkCircle" />
      </div>
      <Toolbar>
        <Select label={t('kbs.list.view')} name="kbs-view" options={viewOptions} value={view} onChange={(event) => setView(event.target.value)} disabled={Boolean(state)} className="w-full sm:w-40" />
        <Select label={t('kbs.list.state')} name="kbs-state" options={stateOptions} value={state} onChange={(event) => setState(event.target.value)} className="w-full sm:w-44" />
        <Select label={t('kbs.list.kind')} name="kbs-kind" options={kindOptions} value={kind} onChange={(event) => setKind(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('kbs.list.from')} name="kbs-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('kbs.list.to')} name="kbs-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('kbs.list.search')} name="kbs-search" placeholder={t('kbs.list.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
      </Toolbar>
      <DataTable
        columns={buildColumns(t)}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={view === 'open' && !state ? t('kbs.list.emptyOpenTitle') : t('kbs.list.emptyTitle')}
        emptyHint={view === 'open' && !state ? t('kbs.list.emptyOpenHint') : t('kbs.list.emptyHint')}
        rowActions={(row) => (
          <Link to={detailPath(row)} className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-black/[0.04] hover:text-ink">
            {t('kbs.list.detail')}
          </Link>
        )}
      />
    </div>
  );
}
