import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { displayPhone, NOTIFICATION_CHANNELS, NOTIFICATION_SOURCES, NOTIFICATION_STATUSES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Icon, Input, Select, Spinner } from '@hotelos/ui';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { notificationKeys } from '../../lib/notifications.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { NOTIFICATIONS_CHANNEL } from '../../lib/socket.js';
import { formatClock, formatListTime } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { useNow } from '../../lib/useNow.js';
import { NotificationDetailDialog } from './NotificationDetailDialog.jsx';
import { CHANNEL_ICONS, STATUS_TONES } from './notificationTheme.js';

/** Bir seferde yüklenen kayıt. */
const HISTORY_PAGE_SIZE = 30;

/** Socket kopukken ekranın kendini tazeleme sıklığı. */
const OFFLINE_REFRESH_MS = 60_000;

const SEARCH_DEBOUNCE_MS = 300;

const CLOCK_TICK_MS = 60_000;

const ALL = '';

/** Adres çubuğundaki filtreler (uyarı bağlantıları da bunları kullanır: `?durum=FAILED`). */
const FILTER_PARAMS = Object.freeze({ status: 'durum', channel: 'kanal', source: 'kaynak', search: 'q' });

/**
 * Süzgeç seçenekleri: "tümü" + sözleşmedeki kodlar (etkin dilde).
 * @param {(key: string) => string} t @param {string} allKey @param {string} prefix @param {readonly string[]} values
 */
const filterOptions = (t, allKey, prefix, values) => [
  { value: ALL, label: t(allKey) },
  ...values.map((value) => ({ value, label: t(`${prefix}${value}`) })),
];

/** @param {URLSearchParams} params */
function readFilters(params) {
  const pick = (name, allowed) => {
    const value = params.get(name) ?? ALL;
    return !allowed || allowed.includes(value) ? value : ALL;
  };
  return {
    status: pick(FILTER_PARAMS.status, NOTIFICATION_STATUSES),
    channel: pick(FILTER_PARAMS.channel, NOTIFICATION_CHANNELS),
    source: pick(FILTER_PARAMS.source, NOTIFICATION_SOURCES),
    search: pick(FILTER_PARAMS.search),
  };
}

/**
 * Gönderim geçmişi — "onay e-postası gitti mi?" sorusunun cevabı.
 *
 * - Üstteki kutular son 24 saatin özeti; "Gönderilemedi" ve "Sırada" aynı
 *   zamanda filtre.
 * - Liste en yeni önce, imleçle ("daha fazla") yüklenir: binlerce kayıtta
 *   sayfa numarası hesaplatılmaz.
 * - Satır detay penceresini açar (adreste: `?bildirim=`). Yetkisi olan
 *   buradan tekrar gönderir ya da sıradakini iptal eder.
 * - Başka süreçte gönderim sonucu değişince liste kendiliğinden tazelenir.
 */
export function HistoryTab() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.NOTIFICATIONS_MANAGE);
  const { timeZone } = useHotelToday();
  const now = useNow(CLOCK_TICK_MS);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readFilters(searchParams);
  const detailId = searchParams.get('bildirim');

  const updateParams = useCallback(
    (changes, { replace = false } = {}) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === ALL) next.delete(key);
            else next.set(key, String(value));
          }
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  const [searchText, setSearchText] = useState(filters.search);
  useEffect(() => setSearchText(filters.search), [filters.search]);
  useEffect(() => {
    if (searchText === filters.search) return undefined;
    const timer = setTimeout(
      () => updateParams({ [FILTER_PARAMS.search]: searchText.trim() }, { replace: true }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [searchText, filters.search, updateParams]);

  const { isLive } = useLiveChannel(NOTIFICATIONS_CHANNEL, {
    queryKeys: (payload) =>
      payload?.notificationId
        ? [notificationKeys.histories, notificationKeys.summary, notificationKeys.detail(payload.notificationId)]
        : [notificationKeys.all],
  });

  const summaryQuery = useQuery({
    queryKey: notificationKeys.summary,
    queryFn: () => api('/notifications/summary'),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });
  const summary = summaryQuery.data;

  const historyQuery = useInfiniteQuery({
    queryKey: notificationKeys.history(filters),
    queryFn: ({ pageParam }) =>
      api(
        withQuery('/notifications/history', {
          ...filters,
          limit: HISTORY_PAGE_SIZE,
          cursor: pageParam,
        }),
      ),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });

  const items = historyQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const filtersActive = Object.values(filters).some((value) => value !== ALL);
  const last24h = summary?.last24h ?? {};
  const sentCount = summary ? (last24h.SENT ?? 0) + (last24h.DELIVERED ?? 0) : undefined;

  const openDetail = (id) => updateParams({ bildirim: id });
  const closeDetail = () => updateParams({ bildirim: null });

  return (
    <div className="flex flex-col gap-5">
      {canManage && summary && !summary.secretKeyConfigured && (
        <Alert tone="danger" title={t('notifications.secretKey.title')}>
          {t('notifications.secretKey.historyBefore')}
          <code className="mx-1 rounded bg-black/[0.06] px-1">SETTINGS_SECRET_KEY</code>
          {t('notifications.secretKey.historyAfter')} <code className="rounded bg-black/[0.06] px-1">.env.example</code>).
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label={t('notifications.history.sent')} value={sentCount} hint={t('notifications.history.last24h')} icon="checkCircle" />
        <SummaryTile
          label={t('notifications.history.failed')}
          value={summary ? last24h.FAILED ?? 0 : undefined}
          hint={t('notifications.history.last24h')}
          icon="alertCircle"
          tone={last24h.FAILED > 0 ? 'danger' : 'neutral'}
          selected={filters.status === 'FAILED'}
          onClick={() => updateParams({ [FILTER_PARAMS.status]: filters.status === 'FAILED' ? null : 'FAILED' })}
        />
        <SummaryTile
          label={t('notifications.history.pending')}
          value={summary?.pending}
          hint={t('notifications.history.pendingHint')}
          icon="clock"
          tone={summary?.pending > 0 ? 'warning' : 'neutral'}
          selected={filters.status === 'PENDING'}
          onClick={() => updateParams({ [FILTER_PARAMS.status]: filters.status === 'PENDING' ? null : 'PENDING' })}
        />
        <SummaryTile
          label={t('notifications.history.cancelled')}
          value={summary ? last24h.CANCELLED ?? 0 : undefined}
          hint={t('notifications.history.last24h')}
          icon="bellOff"
        />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface p-5 shadow-card">
        <Input
          label={t('notifications.history.search')}
          name="q"
          type="search"
          placeholder={t('notifications.history.searchPlaceholder')}
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          className="w-full sm:w-72"
        />
        <Select
          label={t('notifications.history.status')}
          name="durum"
          value={filters.status}
          onChange={(event) => updateParams({ [FILTER_PARAMS.status]: event.target.value })}
          options={filterOptions(t, 'notifications.history.allStatuses', 'notifications.status.', NOTIFICATION_STATUSES)}
          className="w-full sm:w-44"
        />
        <Select
          label={t('notifications.history.channel')}
          name="kanal"
          value={filters.channel}
          onChange={(event) => updateParams({ [FILTER_PARAMS.channel]: event.target.value })}
          options={filterOptions(t, 'notifications.history.allChannels', 'notifications.channel.', NOTIFICATION_CHANNELS)}
          className="w-full sm:w-40"
        />
        <Select
          label={t('notifications.history.source')}
          name="kaynak"
          value={filters.source}
          onChange={(event) => updateParams({ [FILTER_PARAMS.source]: event.target.value })}
          options={filterOptions(t, 'notifications.history.allSources', 'notifications.source.', NOTIFICATION_SOURCES)}
          className="w-full sm:w-48"
        />
        {filtersActive && (
          <Button
            variant="ghost"
            icon="close"
            onClick={() => {
              setSearchText(ALL);
              updateParams(Object.fromEntries(Object.values(FILTER_PARAMS).map((key) => [key, null])));
            }}
          >
            {t('notifications.history.clearFilters')}
          </Button>
        )}
        <span className="ml-auto flex items-center gap-2 self-center" aria-live="polite">
          {historyQuery.isFetching && !historyQuery.isPending && <Spinner label={t('notifications.history.refreshing')} />}
          <Badge tone={isLive ? 'success' : 'warning'}>{isLive ? t('common.live') : t('common.notLive')}</Badge>
        </span>
      </div>

      {historyQuery.isPending && (
        <Card>
          <Spinner label={t('notifications.history.loading')} className="py-10" />
        </Card>
      )}

      {historyQuery.isError && (
        <Alert
          tone="danger"
          title={t('notifications.history.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => historyQuery.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {historyQuery.error.message}
        </Alert>
      )}

      {historyQuery.data && items.length === 0 && (
        <Card>
          <EmptyState
            icon="bell"
            title={filtersActive ? t('notifications.history.emptyFiltered') : t('notifications.history.emptyTitle')}
            description={
              filtersActive
                ? t('notifications.history.emptyFilteredHint')
                : t('notifications.history.emptyHint')
            }
          />
        </Card>
      )}

      {items.length > 0 && (
        <section aria-label={t('notifications.history.list')} aria-busy={historyQuery.isFetching} className="flex flex-col gap-2">
          {items.map((item) => (
            <HistoryRow key={item.id} item={item} now={now} timeZone={timeZone} onOpen={openDetail} />
          ))}
        </section>
      )}

      {historyQuery.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            icon="arrowDown"
            disabled={historyQuery.isFetchingNextPage}
            onClick={() => historyQuery.fetchNextPage()}
          >
            {historyQuery.isFetchingNextPage ? t('common.loading') : t('notifications.history.older')}
          </Button>
        </div>
      )}

      {detailId && (
        <NotificationDetailDialog
          key={detailId}
          notificationId={detailId}
          canManage={canManage}
          timeZone={timeZone}
          onOpen={openDetail}
          onClose={closeDetail}
        />
      )}
    </div>
  );
}

/**
 * @param {{ item: object, now: number, timeZone: string, onOpen: (id: string) => void }} props
 */
function HistoryRow({ item, now, timeZone, onOpen }) {
  const t = useT();
  const address = item.channel === 'EMAIL' ? item.recipient : displayPhone(item.recipient);
  const who = item.recipientName ? `${item.recipientName} · ${address}` : address;
  const shownAt = item.sentAt ?? item.failedAt ?? item.cancelledAt ?? item.createdAt;

  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className="flex w-full items-start gap-4 rounded-card border border-transparent bg-surface p-4 text-left shadow-soft transition-colors hover:border-line-strong sm:items-center"
    >
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-item bg-black/[0.04] text-ink-soft"
      >
        <Icon name={CHANNEL_ICONS[item.channel] ?? 'bell'} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-bold text-ink">{t(`notifications.source.${item.source}`)}</span>
          <span className="text-xs font-semibold text-ink-muted">{t(`notifications.channel.${item.channel}`)}</span>
          {item.confirmationCode && (
            <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[0.7rem] font-bold text-ink-soft">
              {item.confirmationCode}
            </span>
          )}
          {item.resendOfId && (
            <span className="text-[0.7rem] font-semibold text-ink-muted">{t('notifications.history.resendMark')}</span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-sm text-ink-soft">{who}</span>
        <span className="mt-0.5 block truncate text-xs text-ink-muted">{item.subject ?? item.preview}</span>
        {item.status === 'FAILED' && item.error && (
          <span className="mt-1 block text-xs font-semibold text-sec-strong">{item.error}</span>
        )}
        {item.status === 'CANCELLED' && item.cancelReason && (
          <span className="mt-1 block text-xs text-ink-muted">{item.cancelReason}</span>
        )}
        {item.status === 'PENDING' && item.attempts > 0 && item.nextAttemptAt && (
          <span className="mt-1 block text-xs font-semibold text-warning-ink">
            {t('notifications.history.retryPending', {
              attempts: item.attempts,
              error: item.error ?? t('notifications.history.temporaryError'),
              time: formatClock(item.nextAttemptAt, timeZone),
            })}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <Badge tone={STATUS_TONES[item.status]}>{t(`notifications.status.${item.status}`)}</Badge>
        <time dateTime={shownAt} className="text-xs font-semibold text-ink-muted tabular-nums">
          {formatListTime(shownAt, now, timeZone)}
        </time>
      </span>
    </button>
  );
}
