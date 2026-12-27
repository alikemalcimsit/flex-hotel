import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BOARD_TYPE_LABELS, ROOM_BLOCK_TYPE_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Card, EmptyState, Icon, Spinner } from '@hotelos/ui';
import { StandingBadges } from '../../components/StandingBadges.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { api, withQuery } from '../../lib/api.js';
import { useManualTaskScope, useManualTaskSummary } from '../../lib/actors.js';
import { useApprovalSummary } from '../../lib/approvals.js';
import {
  WEEK_DAYS_BEFORE_TODAY,
  longDay,
  shiftIsoDay,
  useDashboardLive,
  useDashboardToday,
  useDashboardWeek,
} from '../../lib/dashboard.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { READINESS, frontDeskKeys } from '../../lib/front-desk.js';
import { useInboxSummary, useRequestSummary } from '../../lib/frontOffice.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { QueryError } from '../activity/shared.jsx';
import { BudgetCard } from './BudgetCard.jsx';
import { ClosedSalesCard } from './ClosedSalesCard.jsx';
import { ForecastSection } from './ForecastSection.jsx';
import { SpecialStaysCard } from './SpecialStaysCard.jsx';
import { WeekOccupancyChart } from './WeekOccupancyChart.jsx';

/** Ana sayfadaki gelecek / gidecek kısa listesinin satır sayısı (tamamı ön büroda). */
const SHORT_LIST_SIZE = 5;

/**
 * Günlük durum (modül 13): müdürün sabah baktığı tek ekran — doluluk (dünle
 * kıyaslı), kalan oda, gelecek / gidecek, oda durumu, vergiler hariç oda
 * geliri, ADR ve RevPAR, haftalık doluluk, önümüzdeki 30 günün tahmini ve
 * kritik günleri (modül 25), oda tipine göre bu gece, konaklayan misafirler,
 * günün bütçe karşılaştırması ve satışa kapalı günler (paket C),
 * yaklaşan VIP misafirler ve ücretsiz odalar (paket A), bekleyen işler,
 * bugünün kısa listeleri.
 *
 * Sayılar sunucudan hesaplanmış gelir (tanımlar oda planıyla aynı); ekran
 * yalnızca gösterir. Rezervasyon, giriş / çıkış ve oda durumu değişince
 * canlı tazelenir.
 */
export function DashboardOverview() {
  const t = useT();
  const can = useCan();
  const live = useDashboardLive({ enabled: true });
  const todayQuery = useDashboardToday({ enabled: true });
  const data = todayQuery.data;
  const weekFrom = data ? shiftIsoDay(data.businessDate, -WEEK_DAYS_BEFORE_TODAY) : null;
  const weekQuery = useDashboardWeek({ from: weekFrom });

  return (
    <section aria-labelledby="dashboard-title" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="dashboard-title" className="text-lg font-bold text-ink">
          {data ? t('dashboard.overview.titleWithDate', { date: longDay(data.businessDate) }) : t('dashboard.overview.title')}
        </h2>
        <span className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
          {todayQuery.isFetching && !todayQuery.isPending && <Spinner label={t('dashboard.overview.refreshing')} />}
          <Badge tone={live.isLive ? 'success' : 'warning'}>{live.isLive ? t('common.live') : t('dashboard.overview.notLive')}</Badge>
        </span>
      </div>

      {todayQuery.isPending && <Spinner label={t('dashboard.overview.loading')} className="py-12" />}
      {todayQuery.isError && <QueryError query={todayQuery} title={t('dashboard.overview.loadFailed')} />}

      {data && data.totalRooms === 0 && (
        <EmptyState
          icon="bed"
          title={t('dashboard.overview.noRoomsTitle')}
          description={t('dashboard.overview.noRoomsDescription')}
        />
      )}

      {data && data.totalRooms > 0 && (
        <>
          {data.today.available < 0 && (
            <Alert tone="danger" title={t('dashboard.overview.overbookedTitle')}>
              {t('dashboard.overview.overbookedBody', { count: -data.today.available })}
            </Alert>
          )}
          {data.today.otherCurrencies.length > 0 && (
            <Alert tone="warning" title={t('dashboard.overview.otherCurrencyTitle')}>
              {t('dashboard.overview.otherCurrencyBody', {
                amounts: data.today.otherCurrencies.map((entry) => formatMoney(entry.amount, entry.currency)).join(', '),
                currency: data.currency,
              })}
            </Alert>
          )}
          <KpiGrid data={data} can={can} />
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <WeekOccupancyChart query={weekQuery} />
            <PendingWork faults={data.faults} can={can} />
          </div>
          <div className={can(PERMISSIONS.BUDGET_VIEW) ? 'grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''}>
            {can(PERMISSIONS.BUDGET_VIEW) && <BudgetCard />}
            <ClosedSalesCard />
          </div>
          <SpecialStaysCard data={data.specialStays} canOpen={can(PERMISSIONS.RESERVATIONS_VIEW)} />
          <ForecastSection />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <RoomTypesTonight rows={data.roomTypes} />
            <GuestsTonight guests={data.guests} />
          </div>
          {can(PERMISSIONS.STAYS_VIEW) && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <StayShortList kind="arrivals" title={t('dashboard.shortList.arrivalsTitle')} total={data.arrivals.expected} to="/on-buro/gelecekler" />
              <StayShortList kind="departures" title={t('dashboard.shortList.departuresTitle')} total={data.departures.expected} to="/on-buro/gidecekler" />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Doluluk farkı (puan) — dün geceye göre.
 * @param {number} today
 * @param {number} yesterday
 */
function pointsDiff(today, yesterday) {
  const diff = today - yesterday;
  if (diff === 0) return tNow('dashboard.kpi.same');
  return tNow('dashboard.kpi.points', { sign: diff > 0 ? '+' : '−', value: Math.abs(diff) });
}

/**
 * Gelir farkı (yüzde) — dün geceye göre; dün gelir yoksa kıyas yok.
 * @param {string} today
 * @param {string} yesterday
 */
function percentDiff(today, yesterday) {
  const base = Number(yesterday);
  if (!(base > 0)) return null;
  const change = Math.round(((Number(today) - base) / base) * 100);
  if (change === 0) return tNow('dashboard.kpi.same');
  return tNow('dashboard.kpi.percentChange', { sign: change > 0 ? '+' : '−', value: Math.abs(change) });
}

/**
 * Altı kart: doluluk, gelecekler, gidecekler, odalar, kat hizmeti ve arıza, gelir.
 * @param {{ data: any, can: (permission: string) => boolean }} props
 */
function KpiGrid({ data, can }) {
  const t = useT();
  const { today, yesterday, arrivals, departures, rooms } = data;
  const staysLink = can(PERMISSIONS.STAYS_VIEW);
  const roomsLink = can(PERMISSIONS.ROOMS_VIEW);
  // Odası verilmemiş gelecekler, şu an verilebilecek (hazır ve kimseye atanmamış) odadan fazlaysa temizlik yetişmeli.
  const cleaningBehind = arrivals.unassigned > rooms.vacantReadyFree;
  const revenueChange = percentDiff(today.revenue, yesterday.revenue);
  const taxNote = Number(data.includedTaxRate) > 0 ? t('dashboard.kpi.taxExcluded', { rate: formatPercent(data.includedTaxRate) }) : t('dashboard.kpi.noIncludedTax');

  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Kpi
        icon="percent"
        label={t('dashboard.kpi.occupancy')}
        value={t('dashboard.percent', { value: today.occupancyPct })}
        valueHint={t('dashboard.kpi.lastNight', { value: yesterday.occupancyPct, diff: pointsDiff(today.occupancyPct, yesterday.occupancyPct) })}
        tone={today.available < 0 ? 'danger' : today.occupancyPct < data.thresholds.lowPct ? 'warning' : 'neutral'}
        lines={[
          today.pendingSold > 0
            ? t('dashboard.kpi.soldWithOption', { sold: today.sold, sellable: today.sellable, pending: today.pendingSold })
            : t('dashboard.kpi.sold', { sold: today.sold, sellable: today.sellable }),
          today.available > 0
            ? t('dashboard.kpi.available', { count: today.available })
            : today.available === 0
              ? t('dashboard.kpi.noneAvailable')
              : t('dashboard.kpi.oversold', { count: -today.available }),
          today.outOfOrder > 0 ? t('dashboard.kpi.outOfOrderExcluded', { count: today.outOfOrder }) : t('dashboard.kpi.noOutOfOrder'),
        ]}
        to={roomsLink ? '/oda-plani' : null}
      />
      <Kpi
        icon="arrowRight"
        label={t('dashboard.kpi.arrivals')}
        value={String(arrivals.expected)}
        valueHint={t('dashboard.kpi.expected')}
        tone={arrivals.late > 0 ? 'danger' : arrivals.unassigned > 0 ? 'warning' : 'neutral'}
        lines={[
          t('dashboard.kpi.checkedInToday', { count: arrivals.checkedIn }),
          arrivals.unassigned === 1 ? t('dashboard.kpi.unassignedOne') : arrivals.unassigned > 0 ? t('dashboard.kpi.unassigned', { count: arrivals.unassigned }) : t('dashboard.kpi.allAssigned'),
          ...(arrivals.late > 0 ? [t('dashboard.kpi.lateArrivals', { count: arrivals.late })] : []),
        ]}
        to={staysLink ? '/on-buro/gelecekler' : null}
      />
      <Kpi
        icon="logout"
        label={t('dashboard.kpi.departures')}
        value={String(departures.expected)}
        valueHint={t('dashboard.kpi.departureExpected')}
        tone={departures.overdue > 0 ? 'danger' : 'neutral'}
        lines={[
          t('dashboard.kpi.checkedOutToday', { count: departures.checkedOut }),
          departures.overdue > 0 ? t('dashboard.kpi.overdueDepartures', { count: departures.overdue }) : t('dashboard.kpi.inHouse', { count: data.inHouse }),
        ]}
        to={staysLink ? '/on-buro/gidecekler' : null}
      />
      <Kpi
        icon="bed"
        label={t('dashboard.kpi.rooms')}
        value={t('dashboard.kpi.roomsValue', { occupied: rooms.occupied, vacant: rooms.vacant })}
        lines={[t('dashboard.kpi.vacantReady', { count: rooms.vacantReady }), t('dashboard.kpi.vacantReadyFree', { count: rooms.vacantReadyFree })]}
        to={roomsLink ? '/odalar/liste' : null}
      />
      <Kpi
        icon="wrench"
        label={t('dashboard.kpi.housekeeping')}
        value={t('dashboard.kpi.housekeepingValue', { dirty: rooms.dirty, outOfOrder: today.outOfOrder })}
        tone={cleaningBehind ? 'warning' : 'neutral'}
        lines={[
          cleaningBehind
            ? t('dashboard.kpi.cleaningBehind', { guests: arrivals.unassigned, rooms: rooms.vacantReadyFree })
            : t('dashboard.kpi.cleaningStatus', { cleaning: rooms.cleaning, inspected: rooms.inspected }),
          today.outOfService > 0 ? t('dashboard.kpi.outOfService', { count: today.outOfService }) : t('dashboard.kpi.noOutOfService'),
        ]}
        to={roomsLink ? '/odalar/liste' : null}
      />
      <Kpi
        icon="bookOpen"
        label={t('dashboard.kpi.revenue')}
        value={formatMoney(today.revenue, data.currency)}
        valueHint={revenueChange ? t('dashboard.kpi.revenueChange', { change: revenueChange }) : undefined}
        lines={[
          `ADR ${today.adr !== null ? formatMoney(today.adr, data.currency) : '—'} · RevPAR ${
            today.revpar !== null ? formatMoney(today.revpar, data.currency) : '—'
          }`,
          Number(today.pendingRevenue) > 0
            ? t('dashboard.kpi.taxNoteWithOption', { note: taxNote, amount: formatMoney(today.pendingRevenue, data.currency) })
            : taxNote,
        ]}
      />
    </ul>
  );
}

const TONES = Object.freeze({ neutral: 'text-ink', warning: 'text-warning-ink', danger: 'text-sec-strong' });

/**
 * @param {{ icon: string, label: string, value: string, valueHint?: string, lines: string[],
 *   tone?: 'neutral' | 'warning' | 'danger', to?: string | null }} props
 */
function Kpi({ icon, label, value, valueHint, lines, tone = 'neutral', to = null }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-ink-muted">{label}</p>
        <span className="grid size-9 place-items-center rounded-control bg-black/[0.05] text-ink">
          <Icon name={icon} className="size-4" />
        </span>
      </div>
      <p className={`mt-2 text-2xl font-bold leading-tight ${TONES[tone]}`}>{value}</p>
      {valueHint && <p className="text-xs font-semibold text-ink-muted">{valueHint}</p>}
      <ul className="mt-2 space-y-0.5 text-xs text-ink-muted">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
  const className = 'block h-full rounded-card bg-surface p-5 shadow-card';
  return (
    <li>
      {to ? (
        <Link to={to} className={`${className} transition duration-200 hover:-translate-y-0.5 hover:shadow-float`}>
          {body}
        </Link>
      ) : (
        <div className={className}>{body}</div>
      )}
    </li>
  );
}

/**
 * Oda tipine göre bu gece: satılan / satılabilir, doluluk, kalan. Rezervasyon
 * ekranının "yer var mı" cevabıyla aynı sayı; negatif kalan fazla satıştır.
 * @param {{ rows: any[] }} props
 */
function RoomTypesTonight({ rows }) {
  const t = useT();
  return (
    <Card title={t('dashboard.roomTypes.title')} description={t('dashboard.roomTypes.description')}>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-muted">{t('dashboard.roomTypes.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] text-sm">
            <thead className="text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th scope="col" className="px-2 py-2 font-bold">{t('dashboard.roomTypes.colType')}</th>
                <th scope="col" className="px-2 py-2 text-right font-bold">{t('dashboard.roomTypes.colSold')}</th>
                <th scope="col" className="px-2 py-2 text-right font-bold">{t('dashboard.roomTypes.colOccupancy')}</th>
                <th scope="col" className="px-2 py-2 text-right font-bold">{t('dashboard.roomTypes.colAvailable')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-line">
                  <th scope="row" className="px-2 py-2 text-left font-semibold text-ink">
                    {row.name}
                    <span className="ml-1 font-mono text-[0.7rem] text-ink-muted">{row.code}</span>
                    {row.outOfOrder > 0 && <span className="ml-1 text-xs font-normal text-ink-muted">· {t('dashboard.roomTypes.outOfOrder', { count: row.outOfOrder })}</span>}
                  </th>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {row.sold} / {row.sellable}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{t('dashboard.percent', { value: row.occupancyPct })}</td>
                  <td
                    className={`px-2 py-2 text-right font-bold tabular-nums ${
                      row.available < 0 ? 'text-sec-strong' : row.available === 0 ? 'text-warning-ink' : 'text-ink'
                    }`}
                  >
                    {row.available < 0 ? t('dashboard.roomTypes.over', { count: row.available }) : row.available === 0 ? t('dashboard.roomTypes.full') : row.available}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/**
 * Bu gece konaklayanlar: kişi sayısı ve pansiyon dağılımı (kahvaltı ve mutfak
 * planı). Eldeki rezervasyonun kişi sayısı; opsiyonlular dahil.
 * @param {{ guests: any }} props
 */
function GuestsTonight({ guests }) {
  const t = useT();
  return (
    <Card title={t('dashboard.guests.title')} description={t('dashboard.guests.description')}>
      {guests.stays === 0 ? (
        <p className="py-4 text-center text-sm text-ink-muted">{t('dashboard.guests.empty')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-2xl font-bold text-ink">
            {t('dashboard.guests.count', { count: guests.guests })}
            <span className="ml-2 text-sm font-semibold text-ink-muted">
              {t('dashboard.guests.breakdown', { adults: guests.adults, children: guests.children, rooms: guests.stays })}
            </span>
          </p>
          <ul className="divide-y divide-line text-sm">
            {guests.byBoard.map((entry) => (
              <li key={entry.boardType} className="flex items-baseline justify-between gap-3 py-2">
                <span className="text-ink-soft">{t(`dashboard.board.${entry.boardType}`, BOARD_TYPE_LABELS[entry.boardType] ?? entry.boardType)}</span>
                <span className="tabular-nums text-ink">
                  <span className="font-bold">{entry.guests}</span> {t('dashboard.guests.people')}
                  <span className="ml-1 text-xs text-ink-muted">{t('dashboard.guests.rooms', { count: entry.stays })}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/**
 * Bekleyen işler: onaylar, manuel görevler, cevapsız mesajlar, açık
 * istekler, açık arızalar. Kişi yalnızca yetkisi olanı görür; özetler
 * sunucuda önbellekli (her panel ayrı hesaplatmaz).
 *
 * @param {{ faults: { total: number, items: any[] }, can: (permission: string) => boolean }} props
 */
function PendingWork({ faults, can }) {
  const t = useT();
  const canApprovals = can(PERMISSIONS.APPROVALS_VIEW);
  const canMessages = can(PERMISSIONS.MESSAGES_VIEW);
  const canRequests = can(PERMISSIONS.REQUESTS_VIEW);
  const taskScope = useManualTaskScope();
  const approvals = useApprovalSummary({ enabled: canApprovals });
  const tasks = useManualTaskSummary({ enabled: !taskScope.empty });
  const inbox = useInboxSummary({ enabled: canMessages });
  const requests = useRequestSummary({ enabled: canRequests });

  return (
    <Card title={t('dashboard.pending.title')} description={t('dashboard.pending.description')}>
      <ul className="divide-y divide-line">
        {canApprovals && (
          <PendingRow
            icon="checkCheck"
            label={t('dashboard.pending.approvals')}
            query={approvals}
            value={(summary) => summary.pending}
            hint={(summary) =>
              summary.pending === 0
                ? t('dashboard.pending.noApprovals')
                : summary.expiringSoon > 0
                  ? t('dashboard.pending.expiringSoon', { count: summary.expiringSoon })
                  : t('dashboard.pending.noneExpiring')
            }
            urgent={(summary) => summary.expiringSoon > 0}
            to="/onaylar/bekleyen"
          />
        )}
        {!taskScope.empty && (
          <PendingRow
            icon="wrench"
            label={t('dashboard.pending.tasks')}
            query={tasks}
            value={(summary) => summary.open}
            hint={(summary) =>
              summary.open === 0
                ? t('dashboard.pending.noTasks')
                : summary.open - summary.claimed > 0
                  ? t('dashboard.pending.unclaimed', { count: summary.open - summary.claimed })
                  : t('dashboard.pending.allClaimed')
            }
            urgent={(summary) => summary.open - summary.claimed > 0}
            to="/gorevler"
          />
        )}
        {canMessages && (
          <PendingRow
            icon="message"
            label={t('dashboard.pending.messages')}
            query={inbox}
            value={(summary) => summary.waiting}
            hint={(summary) =>
              summary.waiting === 0
                ? t('dashboard.pending.noMessages')
                : summary.waitingTooLong > 0
                  ? t('dashboard.pending.waitingTooLong', { count: summary.waitingTooLong, minutes: summary.replyWarningMinutes })
                  : t('dashboard.pending.allNew')
            }
            urgent={(summary) => summary.waitingTooLong > 0}
            to="/mesajlar"
          />
        )}
        {canRequests && (
          <PendingRow
            icon="clipboard"
            label={t('dashboard.pending.requests')}
            query={requests}
            value={(summary) => summary.open}
            hint={(summary) => (summary.overdue > 0 ? t('dashboard.pending.requestsOverdue', { count: summary.overdue }) : summary.open === 0 ? t('dashboard.pending.noRequests') : t('dashboard.pending.noneOverdue'))}
            urgent={(summary) => summary.overdue > 0}
            to="/istekler"
          />
        )}
        <li className="py-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-control bg-black/[0.05] text-ink">
              <Icon name="alertTriangle" className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">{t('dashboard.pending.faults')}</span>
              <span className="block text-xs text-ink-muted">
                {faults.total === 0 ? t('dashboard.pending.noFaults') : t('dashboard.pending.faultsHint')}
              </span>
            </span>
            <span className={`text-xl font-bold tabular-nums ${faults.total > 0 ? 'text-warning-ink' : 'text-ink'}`}>{faults.total}</span>
          </div>
          {faults.items.length > 0 && (
            <ul className="mt-2 space-y-1 pl-12 text-xs">
              {faults.items.map((fault) => (
                <li key={fault.id} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-bold tabular-nums text-ink">{fault.roomNumber}</span>
                  <Badge tone={fault.type === 'OUT_OF_ORDER' ? 'danger' : 'warning'}>{t(`dashboard.blockType.${fault.type}`, ROOM_BLOCK_TYPE_LABELS[fault.type])}</Badge>
                  <span className="min-w-0 flex-1 truncate text-ink-soft" title={fault.reason}>
                    {fault.reason}
                  </span>
                  <span className="text-ink-muted">{fault.endDate ? t('dashboard.pending.faultEnds', { date: longDay(fault.endDate) }) : t('dashboard.pending.faultOpenEnded')}</span>
                </li>
              ))}
              {faults.total > faults.items.length && (
                <li className="text-ink-muted">{t('dashboard.pending.moreFaults', { count: faults.total - faults.items.length })}</li>
              )}
            </ul>
          )}
        </li>
      </ul>
    </Card>
  );
}

/**
 * @param {{ icon: string, label: string, query: import('@tanstack/react-query').UseQueryResult<any>,
 *   value: (summary: any) => number, hint: (summary: any) => string, urgent: (summary: any) => boolean, to: string }} props
 */
function PendingRow({ icon, label, query, value, hint, urgent, to }) {
  const t = useT();
  const summary = query.data;
  return (
    <li className="py-3">
      <Link to={to} className="flex items-center gap-3 rounded-item hover:bg-black/[0.02]">
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-black/[0.05] text-ink">
          <Icon name={icon} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{label}</span>
          <span className="block text-xs text-ink-muted">
            {query.isPending ? t('common.loading') : query.isError ? t('dashboard.pending.loadFailed') : hint(summary)}
          </span>
        </span>
        <span className={`text-xl font-bold tabular-nums ${summary && urgent(summary) ? 'text-sec-strong' : 'text-ink'}`}>
          {summary ? value(summary) : '—'}
        </span>
      </Link>
    </li>
  );
}

/**
 * Bugünün gelecek / gidecek kısa listesi; tamamı ön büroda. Dünden kalan
 * gelen (gelmedi adayı) ve gecikmiş çıkış ayrıca işaretli.
 * @param {{ kind: 'arrivals' | 'departures', title: string, total: number, to: string }} props
 */
function StayShortList({ kind, title, total, to }) {
  const t = useT();
  const filters = { view: 'EXPECTED', page: 1, pageSize: SHORT_LIST_SIZE, shortList: true };
  const query = useQuery({
    queryKey: frontDeskKeys.list(kind, filters),
    queryFn: () => api(withQuery(`/front-desk/${kind}`, { view: 'EXPECTED', page: 1, pageSize: SHORT_LIST_SIZE })),
  });
  const items = query.data?.items ?? [];
  return (
    <Card
      title={title}
      actions={
        <Link to={to} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink hover:underline">
          {t('dashboard.shortList.all', { count: total })} <Icon name="arrowRight" className="size-4" />
        </Link>
      }
    >
      {query.isPending && <Spinner label={t('common.loading')} className="py-6" />}
      {query.isError && <QueryError query={query} title={t('dashboard.shortList.loadFailed')} />}
      {query.isSuccess && items.length === 0 && (
        <p className="py-4 text-center text-sm text-ink-muted">
          {kind === 'arrivals' ? t('dashboard.shortList.noArrivals') : t('dashboard.shortList.noDepartures')}
        </p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-line">
          {items.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
              <span className="w-12 shrink-0 text-base font-bold tabular-nums text-ink">{row.room?.number ?? '—'}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                  {row.guest.name}
                  <StandingBadges standing={row.standing} />
                </span>
                <Link to={`/rezervasyonlar/${row.id}`} className="font-mono text-xs font-bold text-info-ink underline-offset-2 hover:underline">
                  {row.confirmationCode}
                </Link>
              </span>
              {kind === 'arrivals' && row.lateArrival && <Badge tone="danger">{t('dashboard.shortList.lateArrival')}</Badge>}
              {kind === 'arrivals' && !row.room && <Badge tone="warning">{t('dashboard.shortList.noRoom')}</Badge>}
              {kind === 'arrivals' && row.roomState && (
                <Badge tone={READINESS[row.roomState.readiness]?.tone}>{READINESS[row.roomState.readiness] ? t(`frontDesk.readiness.${row.roomState.readiness}`) : row.roomState.readiness}</Badge>
              )}
              {kind === 'departures' && row.overdue && <Badge tone="danger">{t('dashboard.shortList.overdue')}</Badge>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
