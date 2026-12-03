import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { kbsKeys, kbsStateTone } from '../../lib/kbs.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** @param {(key: string, fallbackOrVars?: any, vars?: any) => string} t */
const buildColumns = (t) => [
  { key: 'room', header: t('kbs.list.room'), className: 'whitespace-nowrap tabular-nums font-semibold', render: (row) => row.roomNumber ?? '—' },
  {
    key: 'guest',
    header: t('kbs.list.guest'),
    render: (row) => (
      <Link to={`/misafirler/${row.guestId}`} className="font-semibold text-ink hover:underline">
        {row.guestName}
      </Link>
    ),
  },
  {
    key: 'reservation',
    header: t('kbs.list.reservation'),
    className: 'whitespace-nowrap',
    render: (row) => (
      <span className="block">
        <Link to={`/rezervasyonlar/${row.reservationId}`} className="font-mono text-xs font-semibold text-ink hover:underline">
          {row.confirmationCode}
        </Link>
        {row.checkedInAt && <span className="block text-xs text-ink-muted">{t('kbs.recon.checkIn', { time: formatDateTime(row.checkedInAt) })}</span>}
      </span>
    ),
  },
  {
    key: 'state',
    header: t('kbs.list.state'),
    render: (row) => (row.state ? <Badge tone={kbsStateTone(row.state)}>{t(`kbs.state.${row.state}`, row.state)}</Badge> : <Badge tone="neutral">{t('kbs.recon.noNotification')}</Badge>),
  },
  { key: 'reason', header: t('kbs.recon.reason'), className: 'max-w-sm text-xs text-ink-soft', render: (row) => row.reason },
];

/**
 * KBS mutabakatı (modül 58): içerideki kişi sayısı ↔ girişi bildirilmiş (ya da elle bildirilmiş) olan; eksiklerin listesi
 * (oda, misafir, rezervasyon, durum, neden) ve bildirime git.
 */
export function ReconciliationPage() {
  const t = useT();
  const query = useQuery({ queryKey: kbsKeys.summary, queryFn: () => api('/kbs/summary') });
  const can = useCan();
  const canSend = can(PERMISSIONS.KBS_SEND);
  const queryClient = useQueryClient();
  // Bildirimi hiç açılmamış kişi (aktör kapalıydı, KBS konaklama ortasında açıldı): konaklamanın eksik girişlerini sıraya alır.
  const enqueue = useMutation({
    mutationFn: (reservationId) => apiPost(`/kbs/reservations/${reservationId}/enqueue`, {}),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: kbsKeys.all });
      toastSuccess(result.created ? t('kbs.recon.enqueued') : result.message || t('kbs.recon.nothingToOpen'));
    },
    onError: (error) => toastError(error.message),
  });
  const inHouse = query.data?.inHouse;
  const missingCount = inHouse ? inHouse.persons - inHouse.reported : undefined;
  // Tablo satırı anahtarı: bir kişi bir konaklamada bir kez görünür.
  const rows = inHouse?.missing.map((row) => ({ ...row, id: `${row.reservationId}:${row.guestId}` }));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('kbs.recon.inHouse')} value={inHouse?.persons} hint={inHouse?.withoutDocument ? t('kbs.recon.inHouseHintChildren', { count: inHouse.withoutDocument }) : t('kbs.recon.inHouseHint')} icon="users" />
        <SummaryTile label={t('kbs.recon.reported')} value={inHouse?.reported} hint={t('kbs.recon.reportedHint')} icon="checkCircle" />
        <SummaryTile label={t('kbs.recon.missing')} value={missingCount} hint={t('kbs.recon.missingHint')} icon="alertTriangle" tone={missingCount ? 'warning' : 'neutral'} />
      </div>
      <DataTable
        columns={buildColumns(t)}
        rows={rows}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.isError ? query.error : null}
        onRetry={() => query.refetch()}
        emptyTitle={t('kbs.recon.emptyTitle')}
        emptyHint={t('kbs.recon.emptyHint')}
        rowActions={(row) =>
          row.notificationId ? (
            <Link to={`/kbs/bildirimler/${row.notificationId}`} className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-black/[0.04] hover:text-ink">
              {t('kbs.recon.goToNotification')}
            </Link>
          ) : canSend && query.data?.isEnabled ? (
            <Button type="button" variant="outline" icon="send" onClick={() => enqueue.mutate(row.reservationId)} disabled={enqueue.isPending}>
              {t('kbs.recon.openNotification')}
            </Button>
          ) : null
        }
      />
    </div>
  );
}
