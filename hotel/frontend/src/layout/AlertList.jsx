import { Alert, Button, Icon, Spinner } from '@hotelos/ui';
import { QueryFallback } from '../components/QueryFallback.jsx';
import { useT } from '../i18n/index.jsx';
import { formatElapsed } from '../lib/timeFormat.js';
import { useNow } from '../lib/useNow.js';

/** Liste açıkken "5 dk önce" yazılarının tazelenmesi. */
const CLOCK_TICK_MS = 30_000;

const KIND_ICONS = Object.freeze({
  SECURITY: 'lock',
  PRIVACY: 'lock',
  GUEST_MESSAGE: 'message',
  URGENT_REQUEST: 'alertTriangle',
  OVERDUE_REQUEST: 'clock',
  MANUAL_TASK: 'clipboard',
  NOTIFICATION_FAILED: 'alertCircle',
  APPROVAL_REQUESTED: 'checkCheck',
  APPROVAL_DECIDED: 'checkCircle',
  WAITLIST_AVAILABLE: 'bookOpen',
  CHECKOUT_OPEN_BALANCE: 'alertTriangle',
  FOLIO_ATTENTION: 'fileText',
  AI_HANDOFF: 'bot',
  AI_BUDGET: 'zap',
  CHANNEL_BOOKING: 'globe',
  CHANNEL_SYNC: 'refresh',
  AGENCY_BONUS: 'coins',
  BANQUET: 'calendar',
  POS: 'utensils',
  INVOICE: 'fileText',
  ONLINE_CHECKIN: 'user',
  SURVEY_LOW_SCORE: 'star',
  SPA: 'sparkles',
});

const SEVERITY_TONES = Object.freeze({
  INFO: 'bg-info-soft text-info-ink',
  WARNING: 'bg-warning-soft text-warning-ink',
  CRITICAL: 'bg-danger-soft text-sec-strong',
});

const SEVERITY_KEYS = Object.freeze({ WARNING: 'layout.alertBell.severity.WARNING', CRITICAL: 'layout.alertBell.severity.CRITICAL' });

/**
 * Personele düşen uyarıların listesi: üst bardaki zil ve telefon uygulaması (modül 73) aynısını çizer.
 *
 * @param {{
 *   query: import('@tanstack/react-query').UseInfiniteQueryResult,
 *   items: Array<object>,
 *   onOpen: (alert: object) => void,
 *   mutedCount: number,
 * }} props
 */
export function AlertList({ query, items, onOpen, mutedCount }) {
  const t = useT();
  const now = useNow(CLOCK_TICK_MS);

  if (query.isPending && query.fetchStatus === 'paused') {
    return (
      <div className="p-4">
        <QueryFallback query={query} errorTitle="" />
      </div>
    );
  }
  if (query.isPending) return <Spinner className="py-10" label={t('layout.alertBell.loading')} />;
  // Tazeleme başarısızsa eldeki liste durur.
  if (query.isError && !query.data) {
    return (
      <div className="p-4">
        <Alert
          tone="danger"
          title={t('layout.alertBell.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('layout.alertBell.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
        <span className="grid size-11 place-items-center rounded-panel bg-black/[0.04] text-ink-muted">
          <Icon name="bell" className="size-5" />
        </span>
        <p className="text-sm font-bold text-ink">{t('layout.alertBell.emptyTitle')}</p>
        <p className="text-xs text-ink-muted">
          {t('layout.alertBell.emptyBody')}
          {mutedCount > 0 ? t('layout.alertBell.mutedCount', { count: mutedCount }) : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-y-auto overscroll-contain">
      <ul className="divide-y divide-line">
        {items.map((alert) => (
          <li key={alert.id}>
            <button
              type="button"
              onClick={() => onOpen(alert)}
              className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.03] focus-visible:bg-black/[0.03] ${
                alert.read ? '' : 'bg-sec/[0.035]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-item ${SEVERITY_TONES[alert.severity]}`}
              >
                <Icon name={KIND_ICONS[alert.kind] ?? 'bell'} className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className={`line-clamp-2 text-sm leading-snug text-ink ${alert.read ? 'font-medium' : 'font-bold'}`}>
                    {SEVERITY_KEYS[alert.severity] && (
                      <span className="sr-only">{t(SEVERITY_KEYS[alert.severity])}: </span>
                    )}
                    {alert.title}
                  </span>
                  <span className="shrink-0 whitespace-nowrap pt-0.5 text-[0.7rem] font-semibold text-ink-muted tabular-nums">
                    {formatElapsed(alert.occurredAt, now)}
                  </span>
                </span>
                {alert.body && <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">{alert.body}</span>}
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.7rem] font-semibold text-ink-muted">
                  <span>{t(`layout.alertKind.${alert.kind}`)}</span>
                  {alert.count > 1 && <span className="tabular-nums">{t('layout.alertBell.times', { count: alert.count })}</span>}
                  {alert.personal && <span>{t('layout.alertBell.assignedToYou')}</span>}
                </span>
              </span>
              {!alert.read && (
                <span className="mt-2 size-2 shrink-0 rounded-full bg-sec-strong">
                  <span className="sr-only">{t('layout.alertBell.unread')}</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <div className="border-t border-line p-3 text-center">
          <Button
            variant="ghost"
            size="sm"
            disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? t('layout.alertBell.loadingMore') : t('layout.alertBell.older')}
          </Button>
        </div>
      )}
    </div>
  );
}
