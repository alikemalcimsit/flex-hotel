import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ROLE_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { chainKeys, switchHotel, withHotelRowIds } from '../../lib/chain.js';
import { formatMoney } from '../../lib/format.js';
import { formatPct } from '../../lib/reports.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Pano iki dakikada bir tazelenir (her otel kendi önbelleğiyle hesaplanır; sunucuya yük öngörülebilir). */
const DASHBOARD_REFRESH_MS = 120_000;

/**
 * Zincir panosu: bugünün durumu otel otel — bu geceki doluluk, gelecek / gidecek / konaklayan, bu gecenin net oda
 * geliri, ADR, RevPAR. Para birimine göre toplam. Bir otelin ayrıntısı için o otele geçilir.
 */
export function ChainDashboardTab() {
  const t = useT();
  const navigate = useNavigate();
  const currentHotelId = useAuthStore((state) => state.hotel?.id);
  const [switching, setSwitching] = useState(null);
  const dashboard = useQuery({ queryKey: chainKeys.dashboard(), queryFn: () => api('/chain/dashboard'), select: withHotelRowIds, refetchInterval: DASHBOARD_REFRESH_MS });

  async function openHotel(row) {
    setSwitching(row.hotelId);
    try {
      await switchHotel(row.hotelId);
      navigate('/');
      toastSuccess(t('chain.common.switched', { hotel: row.name }));
    } catch (error) {
      toastError(error.message);
    } finally {
      setSwitching(null);
    }
  }

  const columns = [
    {
      key: 'name',
      header: t('chain.common.hotel'),
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate font-semibold text-ink">{row.name}</span>
          <span className="block truncate text-xs text-ink-muted">{row.code} · {t(`layout.role.${row.role}`, ROLE_LABELS[row.role] ?? row.role)}</span>
        </div>
      ),
    },
    // Başlıklar kısa ("bu gece" sayfanın altında yazılı): sütunlar dizüstü ekranda da sığsın.
    {
      key: 'occupancy',
      header: t('chain.common.occupancy'),
      className: 'whitespace-nowrap text-right tabular-nums',
      render: (row) => (row.error ? '—' : (
        <span>
          <span className={occupancyTone(row)}>{formatPct(row.occupancyPct)}</span>
          <span className="block text-xs text-ink-muted">{t('chain.dashboard.rooms', { sold: row.sold, sellable: row.sellable })}</span>
        </span>
      )),
    },
    { key: 'arrivals', header: t('chain.common.arrivals'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : <>{row.arrivals}{row.arrivalsLate > 0 && <span className="block text-xs text-warning-ink">{t('chain.dashboard.late', { count: row.arrivalsLate })}</span>}</>) },
    { key: 'departures', header: t('chain.common.departures'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : <>{row.departures}{row.departuresOverdue > 0 && <span className="block text-xs text-warning-ink">{t('chain.dashboard.late', { count: row.departuresOverdue })}</span>}</>) },
    { key: 'inHouse', header: t('chain.common.inHouse'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : row.inHouse) },
    { key: 'revenue', header: t('chain.common.roomRevenue'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : formatMoney(row.revenue, row.currency)) },
    {
      key: 'adr',
      header: 'ADR · RevPAR',
      className: 'whitespace-nowrap text-right tabular-nums',
      render: (row) => (row.error ? '—' : (
        <span>
          {formatMoney(row.adr, row.currency)}
          <span className="block text-xs text-ink-muted">RevPAR {formatMoney(row.revpar, row.currency)}</span>
        </span>
      )),
    },
    {
      key: 'state',
      header: '',
      render: (row) =>
        row.error ? (
          <Badge tone="danger">{row.error}</Badge>
        ) : row.hotelId === currentHotelId ? (
          <Badge tone="info">{t('chain.dashboard.currentHotel')}</Badge>
        ) : (
          <Button size="sm" variant="outline" icon="arrowRight" onClick={() => openHotel(row)} disabled={Boolean(switching)}>
            {switching === row.hotelId ? t('chain.common.switching') : t('chain.common.switchTo')}
          </Button>
        ),
    },
  ];

  const data = dashboard.data;
  return (
    <div className="flex flex-col gap-4">
      {data && data.totals.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.totals.map((total) => (
            <Card key={total.currency}>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('chain.dashboard.totalHeading', { count: total.hotels, currency: total.currency })}</p>
              <p className="mt-2 text-3xl font-bold tabular-nums text-ink">{formatPct(total.occupancyPct)}</p>
              <p className="text-sm text-ink-soft">{t('chain.dashboard.tonight', { sold: total.sold, sellable: total.sellable })}</p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                <Figure label={t('chain.common.arrivals')} value={total.arrivals} />
                <Figure label={t('chain.common.departures')} value={total.departures} />
                <Figure label={t('chain.common.inHouse')} value={total.inHouse} />
                <Figure label={t('chain.common.roomRevenue')} value={formatMoney(total.revenue, total.currency)} />
                <Figure label="ADR" value={formatMoney(total.adr, total.currency)} />
                <Figure label="RevPAR" value={formatMoney(total.revpar, total.currency)} />
              </dl>
            </Card>
          ))}
        </div>
      )}
      {data?.hiddenHotels > 0 && (
        <Alert tone="info">{t('chain.dashboard.hidden', { count: data.hiddenHotels })}</Alert>
      )}
      {data?.failedHotels > 0 && (
        <Alert tone="warning" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => dashboard.refetch()}>{t('common.retry')}</Button>}>
          {t('chain.dashboard.failed', { count: data.failedHotels })}
        </Alert>
      )}
      <DataTable
        columns={columns}
        rows={data?.hotels}
        isLoading={dashboard.isPending}
        isFetching={dashboard.isFetching}
        error={dashboard.isError ? dashboard.error : null}
        onRetry={() => dashboard.refetch()}
        emptyTitle={t('chain.common.noHotelsTitle')}
        emptyHint={t('chain.common.noHotelsHint')}
      />
      {data && <p className="text-xs text-ink-muted">{t('chain.dashboard.footnote')}</p>}
    </div>
  );
}

/** Eşik dışı doluluk renklenir (otelin tahmin eşikleri, modül 25). */
function occupancyTone(row) {
  if (row.occupancyPct === null || !row.thresholds) return 'font-semibold text-ink';
  if (row.occupancyPct < row.thresholds.lowPct) return 'font-semibold text-danger-ink';
  if (row.occupancyPct > row.thresholds.highPct) return 'font-semibold text-success-ink';
  return 'font-semibold text-ink';
}

/** @param {{ label: string, value: React.ReactNode }} props */
function Figure({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}
