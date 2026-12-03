import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { addDaysIso } from '../../lib/reservations.js';
import { promotionKeys, usePromotionLive } from '../../lib/promotions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { Figure, ReportPeriod, periodIssue } from './ReportPeriod.jsx';

const PAGE_SIZE = 20;
/** Varsayılan dönem: son 30 gün. */
const DEFAULT_DAYS = 30;

/**
 * Promosyon kullanım raporu (modül 31): dönemde (satış ya da giriş gününe
 * göre) promosyon başına geçerli rezervasyon, iptal / gelmedi, gece, liste
 * tutarı, verilen indirim, net tutar ve kullanılan kupon; en çok indirim
 * verenden. Dönemin toplamı üstte.
 */
export function PromotionReportTab() {
  const t = useT();
  const { today } = useHotelToday();
  const [period, setPeriod] = useState(() => ({ from: addDaysIso(today, -(DEFAULT_DAYS - 1)), to: today, basis: 'BOOKED' }));
  const [page, setPage] = useState(1);
  usePromotionLive({ withUsage: true });

  const valid = !periodIssue(period);
  const report = useQuery({
    queryKey: promotionKeys.report({ ...period, page }),
    queryFn: () => api(withQuery('/promotions/report', { ...period, page, pageSize: PAGE_SIZE })),
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const data = report.data;
  const money = (value) => formatMoney(value, data?.currency ?? '');

  const columns = [
    {
      key: 'promotion',
      header: t('promotions.report.colPromotion'),
      render: (row) =>
        row.promotion ? (
          <Link to={`/promosyonlar/${row.promotion.id}/kullanim`} className="block min-w-0">
            <span className="block truncate font-semibold text-ink hover:underline">{row.promotion.name}</span>
            <span className="block text-xs text-ink-muted">
              {row.promotion.label} · {row.promotion.requiresCoupon ? t('promotions.report.byCoupon') : t('promotions.report.auto')}
            </span>
          </Link>
        ) : (
          <span className="text-ink-muted">{t('promotions.report.deleted')}</span>
        ),
    },
    { key: 'reservations', header: t('promotions.report.colReservations'), className: 'text-right tabular-nums', render: (row) => row.reservations },
    { key: 'cancelled', header: t('promotions.report.colCancelled'), className: 'text-right tabular-nums text-ink-muted', render: (row) => row.cancelled },
    { key: 'nights', header: t('promotions.report.colNights'), className: 'text-right tabular-nums', render: (row) => row.nights },
    { key: 'listTotal', header: t('promotions.report.colListTotal'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => money(row.listTotal) },
    { key: 'discountTotal', header: t('promotions.report.colDiscount'), className: 'whitespace-nowrap text-right tabular-nums font-semibold text-success-ink', render: (row) => `−${money(row.discountTotal)}` },
    { key: 'netTotal', header: t('promotions.report.colNet'), className: 'whitespace-nowrap text-right tabular-nums font-semibold', render: (row) => money(row.netTotal) },
    { key: 'coupons', header: t('promotions.report.colCoupons'), className: 'text-right tabular-nums', render: (row) => (row.promotion?.requiresCoupon ? row.coupons : '—') },
  ];

  return (
    <div className="flex flex-col gap-5">
      <ReportPeriod
        idPrefix="promotion-report"
        period={period}
        onChange={(next) => {
          setPeriod(next);
          setPage(1);
        }}
      />
      {valid && report.isPending && <Spinner className="py-6" />}
      {report.isError && (
        <Alert tone="danger" title={t('promotions.report.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => report.refetch()}>{t('common.retry')}</Button>}>
          {report.error.message}
        </Alert>
      )}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Figure label={t('promotions.report.reservations')} value={String(data.totals.reservations)} hint={t('promotions.report.nightsCancelled', { nights: data.totals.nights, cancelled: data.totals.cancelled })} />
          <Figure label={t('promotions.report.listTotal')} value={money(data.totals.listTotal)} />
          <Figure
            label={t('promotions.report.discountGiven')}
            value={`−${money(data.totals.discountTotal)}`}
            hint={Number(data.totals.listTotal) > 0 ? t('promotions.report.discountShare', { pct: formatPercent(((Number(data.totals.discountTotal) / Number(data.totals.listTotal)) * 100).toFixed(1)) }) : undefined}
          />
          <Figure label={t('promotions.report.netTotal')} value={money(data.totals.netTotal)} hint={data.totals.coupons ? t('promotions.report.couponsUsed', { count: data.totals.coupons }) : undefined} />
        </div>
      )}
      {data && report.isFetching && <Badge tone="neutral" className="w-fit">{t('promotions.report.updating')}</Badge>}
      <DataTable
        columns={columns}
        rows={valid ? data?.items : []}
        meta={valid ? data?.meta : undefined}
        isLoading={valid && report.isPending}
        isFetching={report.isFetching}
        error={report.isError ? report.error : null}
        onRetry={() => report.refetch()}
        onPageChange={setPage}
        emptyTitle={t('promotions.report.empty')}
        emptyHint={t('promotions.report.emptyHint')}
      />
    </div>
  );
}
