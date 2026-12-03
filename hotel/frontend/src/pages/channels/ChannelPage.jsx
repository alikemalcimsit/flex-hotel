import { useState } from 'react';
import { Link, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Icon } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { syncSummary } from '../../lib/channelForm.js';
import { CHANNEL_STATUS_TONES, channelKeys, useChannel, useChannelLive, useChannelTime } from '../../lib/channelManager.js';
import { formatPercent } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const SUMMARY_ALERT_TONES = Object.freeze({ success: 'success', warning: 'warning', danger: 'danger', info: 'info', neutral: 'info' });

/**
 * Kanal kartı (modül 33): başlık, eylemler (senkrona al, durdur, şimdi eşitle,
 * sil), senkrona almayı engelleyen eksikler, senkron durumu ve sekmeler
 * (ayarlar, eşleştirme, stop-sale, senkron logu, kanal rezervasyonları).
 * Kanal bir kez yüklenir, sekmelere bağlam olarak verilir; canlı kanal tazeler.
 */
export function ChannelPage() {
  const t = useT();
  const { channelId } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useChannel(channelId);
  const formatDateTime = useChannelTime();
  useChannelLive();
  const [confirm, setConfirm] = useState(null);

  const action = useMutation({
    mutationFn: ({ kind, channel }) => {
      if (kind === 'delete') return apiPost(`/channel-manager/${channel.id}/delete`, { expectedUpdatedAt: channel.updatedAt });
      if (kind === 'sync') return apiPost(`/channel-manager/${channel.id}/sync`, {});
      return apiPost(`/channel-manager/${channel.id}/status`, { expectedUpdatedAt: channel.updatedAt, status: kind === 'pause' ? 'PAUSED' : 'ACTIVE' });
    },
    onSuccess: (result, { kind, channel }) => {
      setConfirm(null);
      queryClient.invalidateQueries({ queryKey: channelKeys.all });
      if (kind === 'delete') {
        toastSuccess(t('channels.page.deleted'));
        navigate('/kanallar');
        return;
      }
      if (kind === 'sync') {
        toastSuccess(channel.type === 'CHANNEX' ? t('channels.page.fullSyncRequested') : t('channels.page.calendarReading'));
        return;
      }
      toastSuccess(kind === 'pause' ? t('channels.page.paused') : channel.type === 'CHANNEX' ? t('channels.page.activatedChannex') : t('channels.page.activatedIcal'));
      queryClient.setQueryData(channelKeys.detail(result.id), result);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('channels.page.stale') : error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: channelKeys.all });
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('channels.page.loadFailed')} />
      </div>
    );
  }

  const channel = query.data;
  const canManage = can(PERMISSIONS.CHANNEL_MANAGER_MANAGE);
  const base = `/kanallar/${channel.id}`;
  const busy = action.isPending;
  const run = (kind) => action.mutate({ kind, channel });
  const summary = syncSummary(channel, formatDateTime);
  const { blockers, warnings } = channel.readiness;
  const attention = channel.bookingCounts.ATTENTION + channel.bookingCounts.REVIEW;

  const actions = canManage && (
    <div className="flex flex-wrap gap-2">
      {channel.status === 'ACTIVE' ? (
        <>
          <Button variant="outline" icon="refresh" onClick={() => run('sync')} disabled={busy}>
            {channel.type === 'CHANNEX' ? t('channels.page.fullSyncNow') : t('channels.page.readNow')}
          </Button>
          <Button variant="outline" icon="clock" onClick={() => setConfirm('pause')} disabled={busy}>
            {t('channels.page.pause')}
          </Button>
        </>
      ) : (
        <>
          <Button icon="send" onClick={() => run('activate')} disabled={busy || blockers.length > 0}>
            {channel.status === 'DRAFT' ? t('channels.page.activate') : t('channels.page.reactivate')}
          </Button>
          <Button variant="ghost" icon="trash" onClick={() => setConfirm('delete')} disabled={busy}>
            {t('channels.page.delete')}
          </Button>
        </>
      )}
    </div>
  );

  const subtitle =
    channel.type === 'CHANNEX'
      ? t('channels.page.subtitleChannex', {
          type: t('channels.type.CHANNEX'),
          environment: t(`channels.environment.${channel.environment}`),
          property: channel.externalName ?? channel.propertyId,
          markup: formatPercent(Number(channel.priceMarkupPercent)),
          days: channel.horizonDays,
        })
      : t('channels.page.subtitleIcal', { type: t('channels.type.ICAL'), provider: t(`channels.provider.${channel.provider}`), days: channel.horizonDays });

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader title={channel.name} description={subtitle} actions={actions} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={CHANNEL_STATUS_TONES[channel.status]}>{t(`channels.status.${channel.status}`)}</Badge>
        {channel.type === 'CHANNEX' && <Badge tone={channel.webhookConfigured ? 'success' : 'neutral'}>{channel.webhookConfigured ? t('channels.page.webhookOn') : t('channels.page.webhookOff')}</Badge>}
        {attention > 0 && (
          <Link to={`${base}/rezervasyonlar`}>
            <Badge tone={channel.bookingCounts.ATTENTION ? 'danger' : 'warning'}>{t('channels.page.attention', { count: attention })}</Badge>
          </Link>
        )}
      </div>
      <Alert tone={SUMMARY_ALERT_TONES[summary.tone]} title={t('channels.page.syncTitle')}>
        <span className="block">{summary.text}</span>
        {channel.status === 'ACTIVE' && (
          <span className="mt-1 block text-xs text-ink-muted">
            {channel.type === 'CHANNEX'
              ? t('channels.page.syncTimesChannex', {
                  full: formatDateTime(channel.sync.lastFullSyncAt),
                  delta: formatDateTime(channel.sync.lastDeltaAt),
                  bookings: formatDateTime(channel.sync.lastBookingPollAt),
                })
              : t('channels.page.syncTimesIcal', { time: formatDateTime(channel.sync.lastIcalImportAt) })}
          </span>
        )}
      </Alert>
      {blockers.length > 0 && channel.status !== 'ACTIVE' && (
        <Alert tone="warning" title={t('channels.page.blockersTitle')}>
          <ul className="list-disc pl-5">
            {blockers.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert tone="info" title={t('channels.page.warningsTitle')}>
          <ul className="list-disc pl-5">
            {warnings.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Alert>
      )}
      <TabNav
        label={t('channels.page.tabs')}
        tabs={[
          { to: base, label: t('channels.page.tabSettings'), icon: 'settings', end: true },
          { to: `${base}/eslestirme`, label: t('channels.page.tabMapping', { count: channel.rooms.length }), icon: 'link' },
          { to: `${base}/stop-sale`, label: t('channels.page.tabStopSale', { count: channel.stopSales.length }), icon: 'lock' },
          { to: `${base}/log`, label: t('channels.page.tabLog'), icon: 'server' },
          { to: `${base}/rezervasyonlar`, label: t('channels.page.tabBookings'), icon: 'inbox' },
        ]}
      />
      <Outlet context={{ channel }} />

      <ConfirmDialog
        open={confirm === 'pause'}
        title={t('channels.page.pauseTitle')}
        message={
          channel.type === 'CHANNEX'
            ? t('channels.page.pauseChannex')
            : t('channels.page.pauseIcal')
        }
        confirmLabel={t('channels.page.pause')}
        confirmIcon="clock"
        onConfirm={() => run('pause')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={t('channels.page.deleteTitle')}
        message={t('channels.page.deleteMessage')}
        confirmLabel={t('channels.page.delete')}
        confirmVariant="danger"
        confirmIcon="trash"
        onConfirm={() => run('delete')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/kanallar" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('channels.page.back')}
    </Link>
  );
}

/** Sekmelerin kanalı okuduğu kanca. */
export function useChannelOutlet() {
  return useOutletContext();
}
