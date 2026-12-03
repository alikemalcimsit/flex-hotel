import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CHANNEL_SYNC_KINDS, CHANNEL_SYNC_STATUSES, channelLogQuerySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select, Spinner } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { tNow } from '../../i18n/translate.js';
import { api, withQuery } from '../../lib/api.js';
import { SYNC_STATUS_TONES, channelKeys, useChannelTime } from '../../lib/channelManager.js';
import { formatDate } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { useChannelOutlet } from './ChannelPage.jsx';

const PAGE_SIZE = 30;

/** @param {number} ms */
const durationText = (ms) =>
  ms < 1000
    ? tNow('channels.log.ms', { value: ms })
    : tNow('channels.log.seconds', { value: (ms / 1000).toLocaleString(getIntlLocale(), { maximumFractionDigits: 1 }) });

/**
 * Senkron logu (modül 33): kanala ne gönderildi / kanaldan ne alındı, sonuç,
 * süre ve hata; satıra basınca ayrıntı (gönderilen aralıklar, kanalın
 * reddettiği satırlar, Channex görev kimlikleri). 90 gün saklanır.
 */
export function ChannelLogTab() {
  const t = useT();
  const kindOptions = [{ value: '', label: t('channels.log.allKinds') }, ...CHANNEL_SYNC_KINDS.map((value) => ({ value, label: t(`channels.syncKind.${value}`) }))];
  const statusOptions = [{ value: '', label: t('channels.log.allStatuses') }, ...CHANNEL_SYNC_STATUSES.map((value) => ({ value, label: t(`channels.syncStatus.${value}`) }))];
  const { channel } = useChannelOutlet();
  const formatDateTime = useChannelTime();
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);

  const periodCheck = validateWith(channelLogQuerySchema, { from: period.from || undefined, to: period.to || undefined });
  const periodError = periodCheck.ok ? null : periodCheck.errors.to ?? periodCheck.errors.from;
  const filters = { kind, status, from: period.from, to: period.to, page };
  const list = useQuery({
    queryKey: channelKeys.logs(channel.id, filters),
    queryFn: () =>
      api(withQuery(`/channel-manager/${channel.id}/logs`, { kind: kind || undefined, status: status || undefined, from: period.from || undefined, to: period.to || undefined, page, pageSize: PAGE_SIZE })),
    enabled: !periodError,
    placeholderData: keepPreviousData,
  });

  const columns = [
    { key: 'createdAt', header: t('channels.log.colTime'), className: 'whitespace-nowrap text-xs', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'kind',
      header: t('channels.log.colKind'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block font-semibold text-ink">{t(`channels.syncKind.${row.kind}`)}</span>
          <span className="block text-ink-muted">{t(`channels.syncTrigger.${row.trigger}`)}</span>
        </span>
      ),
    },
    {
      key: 'summary',
      header: t('channels.log.colSummary'),
      render: (row) => (
        <button type="button" onClick={() => setOpenId(row.id)} className="block text-left text-sm text-ink hover:underline">
          {row.summary}
          {row.windowFrom && <span className="block text-xs text-ink-muted">{formatDate(row.windowFrom)} – {formatDate(row.windowTo)}</span>}
        </button>
      ),
    },
    { key: 'duration', header: t('channels.log.colDuration'), className: 'whitespace-nowrap text-right text-xs tabular-nums text-ink-muted', render: (row) => durationText(row.durationMs) },
    { key: 'status', header: t('channels.log.colStatus'), render: (row) => <Badge tone={SYNC_STATUS_TONES[row.status]}>{t(`channels.syncStatus.${row.status}`)}</Badge> },
  ];

  const filtered = Boolean(kind || status || period.from || period.to);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2 sm:grid-cols-[14rem_12rem_10rem_10rem]">
        <Select label={t('channels.log.kind')} name="log-kind" value={kind} onChange={(event) => { setKind(event.target.value); setPage(1); }} options={kindOptions} />
        <Select label={t('channels.log.status')} name="log-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} options={statusOptions} />
        <Input label={t('channels.log.from')} name="log-from" type="date" value={period.from} onChange={(event) => { setPeriod((current) => ({ ...current, from: event.target.value })); setPage(1); }} />
        <Input label={t('channels.log.to')} name="log-to" type="date" value={period.to} onChange={(event) => { setPeriod((current) => ({ ...current, to: event.target.value })); setPage(1); }} error={periodError ?? undefined} />
      </div>
      <DataTable
        columns={columns}
        rows={periodError ? [] : list.data?.items}
        meta={periodError ? undefined : list.data?.meta}
        isLoading={!periodError && list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filtered ? t('channels.log.emptyFiltered') : t('channels.log.empty')}
        emptyHint={filtered ? undefined : channel.status === 'ACTIVE' ? t('channels.log.emptyActive') : t('channels.log.emptyInactive')}
      />
      {openId && <LogDetailDialog channelId={channel.id} logId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/**
 * Log ayrıntısı: gönderilen aralıklardan örnek, kanalın uyarıları, hata,
 * rezervasyon sayıları ve takvim sonuçları.
 * @param {{ channelId: string, logId: string, onClose: () => void }} props
 */
function LogDetailDialog({ channelId, logId, onClose }) {
  const t = useT();
  const formatDateTime = useChannelTime();
  const query = useQuery({ queryKey: channelKeys.log(channelId, logId), queryFn: () => api(`/channel-manager/${channelId}/logs/${logId}`) });
  const log = query.data;
  const details = log?.details ?? {};
  // Channex uyarıları nesne (reddedilen satır), takvim uyarıları metin.
  const warnings = Array.isArray(details.warnings) ? details.warnings : [];
  const channelWarnings = warnings.filter((item) => typeof item !== 'string');
  const textWarnings = warnings.filter((item) => typeof item === 'string');
  return (
    <Modal open title={t('channels.log.detailTitle')} onClose={onClose} size="lg" footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      {query.isPending && <Spinner className="py-6" />}
      {query.isError && <Alert tone="danger" title={t('channels.log.loadFailed')}>{query.error.message}</Alert>}
      {log && (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={SYNC_STATUS_TONES[log.status]}>{t(`channels.syncStatus.${log.status}`)}</Badge>
            <span className="font-semibold text-ink">{t(`channels.syncKind.${log.kind}`)}</span>
            <span className="text-ink-muted">{formatDateTime(log.createdAt)} · {t(`channels.syncTrigger.${log.trigger}`)} · {durationText(log.durationMs)}</span>
          </div>
          <p className="text-ink">{log.summary}</p>
          {details.reason && <p className="text-xs text-ink-muted">{t('channels.log.reason', { reason: details.reason })}</p>}
          {log.error && <Alert tone="danger" title={t('channels.log.error')}>{log.error}{details.error?.retryInSeconds ? t('channels.log.retried', { seconds: details.error.retryInSeconds }) : ''}</Alert>}
          {details.availability?.length > 0 && (
            <DetailTable
              title={t('channels.log.availability')}
              rows={details.availability}
              describe={(row) => t('channels.log.availabilityRow', { roomType: row.roomType, external: row.external, days: row.days, ranges: row.ranges })}
              sample={(item) => t('channels.log.availabilitySample', { from: formatDate(item.from), to: formatDate(item.to), count: item.availability })}
            />
          )}
          {details.restrictions?.length > 0 && (
            <DetailTable
              title={t('channels.log.restrictions')}
              rows={details.restrictions}
              describe={(row) =>
                t('channels.log.restrictionRow', { roomType: row.roomType, board: t(`reservations.board.${row.boardType}`, row.boardType), external: row.external, days: row.days })
              }
              sample={(item) => `${t('channels.log.restrictionSample', { from: formatDate(item.from), to: formatDate(item.to), rate: item.rate })}${item.stopSell ? t('channels.log.stopSell') : ''}`}
            />
          )}
          {channelWarnings.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="text-xs font-bold uppercase tracking-wide text-warning-ink">{t('channels.log.rejected')}</h3>
              <pre className="max-h-48 overflow-auto rounded-item bg-surface-muted p-2 text-xs">{JSON.stringify(channelWarnings, null, 2)}</pre>
            </section>
          )}
          {details.counts && (
            <p className="text-xs text-ink-soft">
              {t('channels.log.counts', { new: details.counts.NEW, modified: details.counts.MODIFIED, cancelled: details.counts.CANCELLED })}
              {details.duplicates ? t('channels.log.duplicates', { count: details.duplicates }) : ''}
            </p>
          )}
          {details.invalid?.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="text-xs font-bold uppercase tracking-wide text-danger-ink">{t('channels.log.invalid')}</h3>
              <ul className="list-disc pl-5 text-xs">
                {details.invalid.map((item, index) => (
                  <li key={index}>{[item.otaCode, item.bookingId].filter(Boolean).join(' · ') || t('channels.log.noId')}: {item.error}</li>
                ))}
              </ul>
            </section>
          )}
          {details.calendars?.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs">
              {details.calendars.map((row) => (
                <li key={row.roomType}>
                  <span className="font-semibold text-ink">{row.roomType}:</span> {t('channels.log.calendarRow', { new: row.new, modified: row.modified, cancelled: row.cancelled, closed: row.closed })}
                  {row.invalid ? t('channels.log.calendarInvalid', { count: row.invalid }) : ''}
                  {row.error && <span className="block text-danger-ink">{row.error}</span>}
                </li>
              ))}
            </ul>
          )}
          {textWarnings.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-warning-ink">
              {textWarnings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {log.externalIds.length > 0 && <p className="break-all text-xs text-ink-muted">{t('channels.log.externalIds', { ids: log.externalIds.join(', ') })}</p>}
        </div>
      )}
    </Modal>
  );
}

/**
 * @param {{ title: string, rows: any[], describe: (row: any) => string, sample: (item: any) => string }} props
 */
function DetailTable({ title, rows, describe, sample }) {
  const t = useT();
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">{title}</h3>
      <ul className="flex flex-col gap-2">
        {rows.map((row, index) => (
          <li key={index} className="rounded-item border border-line p-2">
            <span className="block text-xs font-semibold text-ink">{describe(row)}</span>
            <span className="block text-xs text-ink-soft">
              {row.sample.map(sample).join(' · ')}
              {row.ranges > row.sample.length ? t('channels.log.moreRanges', { count: row.ranges - row.sample.length }) : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
