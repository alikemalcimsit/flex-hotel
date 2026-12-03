import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RESERVATION_STATUS_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select, Spinner } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { agencyKeys, useAgencySummary } from '../../lib/agencies.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { RESERVATION_STATUS_TONES } from '../../lib/reservations.js';
import { useAgencyContext } from './AgencyPage.jsx';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

/** @param {{ label: string, value: string, hint?: string, strong?: boolean }} props */
function Figure({ label, value, hint, strong = false }) {
  return (
    <div className="rounded-card bg-surface p-4 shadow-soft sm:p-5">
      <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</p>
      <p className={`mt-1 break-words font-bold tabular-nums ${strong ? 'text-2xl text-ink' : 'text-xl text-ink'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/**
 * Acente rezervasyonları ve cari özeti (modül 29).
 *
 * Dönem: girişi bu aralıkta olan rezervasyonlar (varsayılan bu yıl). Satış ve
 * komisyon rezervasyon açılışındaki oranla hesaplanır; iptal ve gelmeyenler
 * satışa girmez, ücretleri ayrı görünür. "Cariye aktarılan", folyoda "Acente /
 * cari" yöntemiyle kapatılan tutardır; acentenin yaptığı ödemelerin düşümü ön
 * muhasebe ile gelecek. Görmek `agencies.view` ister (rezervasyon listesi izni
 * gerekmez); rezervasyon bağlantısı yalnızca o izni olana verilir.
 */
export function AgencyAccountTab() {
  const t = useT();
  const statusOptions = [
    { value: '', label: t('agencies.account.allStatuses') },
    ...Object.keys(RESERVATION_STATUS_LABELS)
      .filter((value) => value !== 'WAITLISTED')
      .map((value) => ({ value, label: t(`reservations.status.${value}`) })),
  ];
  const { agency } = useAgencyContext();
  const can = useCan();
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [status, setStatus] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const periodValid = !period.from || !period.to || period.to >= period.from;
  const effective = periodValid ? period : { from: '', to: '' };
  const summary = useAgencySummary(agency.id, effective);
  const filters = { ...effective, status, search, page };
  const list = useQuery({
    queryKey: agencyKeys.reservations(agency.id, filters),
    queryFn: () =>
      api(
        withQuery(`/agencies/${agency.id}/reservations`, {
          from: effective.from || undefined,
          to: effective.to || undefined,
          status: status || undefined,
          search: search || undefined,
          page,
          pageSize: PAGE_SIZE,
        }),
      ),
    placeholderData: keepPreviousData,
  });

  const data = summary.data;
  const currency = data?.currency ?? '';
  const money = (value) => formatMoney(value, currency);
  const canOpenReservation = can(PERMISSIONS.RESERVATIONS_VIEW);

  const columns = [
    {
      key: 'code',
      header: t('agencies.account.colReservation'),
      render: (row) =>
        canOpenReservation ? (
          <Link to={`/rezervasyonlar/${row.id}`} className="font-mono text-xs font-bold text-ink hover:underline">{row.confirmationCode}</Link>
        ) : (
          <span className="font-mono text-xs font-bold">{row.confirmationCode}</span>
        ),
    },
    { key: 'guestName', header: t('agencies.account.colGuest'), render: (row) => <span className="font-semibold">{row.guestName}</span> },
    {
      key: 'stay',
      header: t('agencies.account.colStay'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block font-semibold text-ink">{formatDate(row.checkIn)} – {formatDate(row.checkOut)}</span>
          <span className="block text-ink-muted">{t('agencies.account.stayLine', { nights: row.nights, roomType: row.roomType.name, board: t(`reservations.board.${row.boardType}`, row.boardType).split(' — ')[0] })}</span>
        </span>
      ),
    },
    { key: 'totalPrice', header: t('agencies.account.colTotal'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => money(row.totalPrice) },
    { key: 'commission', header: t('agencies.account.colCommission'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => money(row.commission) },
    { key: 'dueDate', header: t('agencies.account.colDue'), className: 'whitespace-nowrap', render: (row) => formatDate(row.dueDate) },
    { key: 'status', header: t('agencies.account.colStatus'), render: (row) => <Badge tone={RESERVATION_STATUS_TONES[row.status]}>{t(`reservations.status.${row.status}`)}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <Input label={t('agencies.account.firstArrival')} name="cari-from" type="date" value={period.from} max={period.to || undefined} onChange={(event) => { setPeriod((current) => ({ ...current, from: event.target.value })); setPage(1); }} className="w-full sm:w-44" />
        <Input label={t('agencies.account.lastArrival')} name="cari-to" type="date" value={period.to} min={period.from || undefined} onChange={(event) => { setPeriod((current) => ({ ...current, to: event.target.value })); setPage(1); }} className="w-full sm:w-44" />
        {(period.from || period.to) && <Button variant="outline" icon="rotateCcw" onClick={() => { setPeriod({ from: '', to: '' }); setPage(1); }}>{t('agencies.account.thisYear')}</Button>}
        {data && <p className="text-xs text-ink-muted sm:ml-auto">{t('agencies.account.period', { from: formatDate(data.period.from), to: formatDate(data.period.to) })}</p>}
      </div>
      {!periodValid && <Alert tone="warning" title={t('agencies.account.invalidTitle')}>{t('agencies.account.invalidBody')}</Alert>}

      {summary.isPending && <Spinner className="py-6" />}
      {summary.isError && (
        <Alert tone="danger" title={t('agencies.account.summaryFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => summary.refetch()}>{t('common.retry')}</Button>}>
          {summary.error.message}
        </Alert>
      )}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label={t('agencies.account.sales')} value={money(data.sold.total)} hint={t('agencies.account.salesHint', { reservations: data.sold.reservations, nights: data.sold.nights })} strong />
            <Figure label={t('agencies.account.commission')} value={money(data.sold.commission)} hint={t('agencies.account.commissionHint')} />
            <Figure label={t('agencies.account.net')} value={money(data.sold.net)} />
            <Figure
              label={t('agencies.account.transferred')}
              value={money(data.account.transferred)}
              hint={t('agencies.account.transferredHint', { due: money(data.account.dueNow), notDue: money(data.account.notDue) })}
            />
          </div>
          <p className="text-xs text-ink-muted">
            {t('agencies.account.footnote', { days: data.agency.paymentTermDays })}
          </p>
          {(Number(data.fees.cancellation) > 0 || Number(data.fees.noShow) > 0) && (
            <p className="text-xs text-ink-soft">
              {t('agencies.account.fees', { cancellation: money(data.fees.cancellation), noShow: money(data.fees.noShow) })}
            </p>
          )}
          {data.byStatus.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {data.byStatus.map((row) => (
                <Badge key={row.status} tone={RESERVATION_STATUS_TONES[row.status]}>
                  {t(`reservations.status.${row.status}`)}: {row.reservations}
                </Badge>
              ))}
            </div>
          )}
        </>
      )}

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <Input label={t('agencies.account.search')} name="cari-search" placeholder={t('agencies.account.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} />
        <Select label={t('agencies.account.status')} name="cari-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} options={statusOptions} />
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || status ? t('agencies.account.emptyFiltered') : t('agencies.account.empty')}
        emptyHint={search || status ? undefined : t('agencies.account.emptyHint')}
      />
    </div>
  );
}
