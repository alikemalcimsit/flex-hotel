import { useState } from 'react';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import { useOfflineDeskAvailable, useStoredSnapshot } from '../../lib/offlineDesk.js';
import { useOnlineStatus } from '../../lib/onlineStatus.js';
import { EvacuationView } from './EvacuationPage.jsx';

const TABS = Object.freeze(['inHouse', 'arrivals', 'departures', 'rooms', 'evacuation']);

/**
 * Çevrimdışı ön büro (`/on-buro/cevrimdisi`, modül 70): bu tarayıcıdaki son şifreli anlık görüntüden SALT OKUNUR
 * konaklayanlar, gelenler, gidenler, oda durumu ve tahliye listesi; her sekme yazdırılır. Bağlantı yokken de açılır
 * (görüntü ve ekranın kodu önceden yüklenir). Giriş / çıkış gibi işlemler bağlantı gelince yapılır.
 */
export function OfflineDeskPage() {
  const t = useT();
  const isOnline = useOnlineStatus();
  const available = useOfflineDeskAvailable();
  const { snapshot, isLoading } = useStoredSnapshot();
  const [tab, setTab] = useState('inHouse');

  const header = (
    <PageHeader
      title={t('frontDesk.offline.title')}
      description={t('frontDesk.offline.description')}
      actions={
        <>
          <Badge tone={isOnline ? 'success' : 'danger'}>{t(isOnline ? 'frontDesk.offline.online' : 'frontDesk.offline.offline')}</Badge>
          {snapshot && (
            <Button icon="fileText" onClick={() => window.print()} className="print:hidden">
              {t('frontDesk.offline.print')}
            </Button>
          )}
        </>
      }
    />
  );

  if (!available) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t('frontDesk.offline.unavailable')}</Alert>
      </div>
    );
  }
  if (isLoading) return <Spinner className="py-10" />;
  if (!snapshot) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="warning" title={t('frontDesk.offline.noneTitle')}>{t('frontDesk.offline.none')}</Alert>
      </div>
    );
  }

  const data = snapshot.data;
  const ageMinutes = Math.max(0, Math.round((Date.now() - new Date(snapshot.savedAt).getTime()) / 60_000));
  const counts = { inHouse: data.inHouse.length, arrivals: data.arrivals.length, departures: data.departures.length, rooms: data.rooms.length, evacuation: data.evacuation.totals.rooms };

  return (
    <div className="flex flex-col gap-6 print:gap-3">
      <div className="print:hidden">{header}</div>
      <Alert tone={isOnline ? 'info' : 'warning'} className="print:border print:border-black">
        {t('frontDesk.offline.snapshotInfo', { hotel: data.hotelName, time: formatDateTime(snapshot.savedAt), minutes: ageMinutes, day: formatDate(data.businessDate) })}
      </Alert>
      <div role="tablist" aria-label={t('frontDesk.offline.tabs')} className="flex flex-wrap gap-1 rounded-card bg-surface p-1.5 shadow-card print:hidden">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-item px-3.5 py-2 text-sm font-semibold transition-colors ${tab === key ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.05] hover:text-ink'}`}
          >
            {t(`frontDesk.offline.tab.${key}`)} <span className="tabular-nums opacity-70">{counts[key]}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={t(`frontDesk.offline.tab.${tab}`)}>
        {tab === 'evacuation' ? (
          <EvacuationView data={data.evacuation} embedded />
        ) : (
          <>
            <h2 className="mb-2 hidden text-lg font-bold print:block">{t(`frontDesk.offline.tab.${tab}`)} — {data.hotelName}</h2>
            <SnapshotTable tab={tab} data={data} />
          </>
        )}
      </div>
    </div>
  );
}

/** Sekmenin sütunları: [başlık anahtarı, hücre]. */
function columnsFor(tab, t) {
  const people = (row) => t('frontDesk.offline.people', { adults: row.adults, children: row.children });
  const balance = (row) => (row.balance == null ? '—' : formatMoney(row.balance, row.currency));
  const guest = (row) => (
    <>
      <span className="font-semibold text-ink">{row.guest}</span>
      <span className="block text-xs text-ink-muted">
        {row.code}
        {row.group ? ` · ${row.group}` : ''}
      </span>
    </>
  );
  const room = (row) => <span className="font-bold tabular-nums">{row.roomNumber ?? '—'}</span>;
  const notes = (row) => <span className="text-xs">{row.notes ?? '—'}</span>;
  if (tab === 'inHouse') {
    return [
      ['room', room],
      ['guest', guest],
      ['people', people],
      ['stay', (row) => `${formatDate(row.checkIn)} – ${formatDate(row.checkOut)}`],
      ['board', (row) => t(`reservations.board.${row.boardType}`)],
      ['phone', (row) => row.phone ?? '—'],
      ['balance', balance],
      ['notes', notes],
    ];
  }
  if (tab === 'arrivals') {
    return [
      ['guest', guest],
      ['room', (row) => (row.roomNumber ? room(row) : <span className="text-xs text-ink-muted">{row.roomType}</span>)],
      ['people', people],
      ['nights', (row) => row.nights],
      ['board', (row) => t(`reservations.board.${row.boardType}`)],
      ['phone', (row) => row.phone ?? '—'],
      ['notes', notes],
    ];
  }
  if (tab === 'departures') {
    return [
      ['room', room],
      ['guest', guest],
      ['checkOut', (row) => formatDate(row.checkOut)],
      ['balance', balance],
      ['phone', (row) => row.phone ?? '—'],
    ];
  }
  return [
    ['room', (row) => <span className="font-bold tabular-nums">{row.number}</span>],
    ['floor', (row) => row.floor],
    ['roomType', (row) => row.roomType],
    ['occupancy', (row) => <Badge tone={row.occupied ? 'info' : 'neutral'} dot={false}>{t(row.occupied ? 'frontDesk.offline.occupied' : 'frontDesk.offline.vacant')}</Badge>],
    ['housekeeping', (row) => t(`housekeeping.roomStatus.${row.housekeepingStatus}`)],
  ];
}

/** @param {{ tab: string, data: any }} props */
function SnapshotTable({ tab, data }) {
  const t = useT();
  const rows = data[tab];
  const columns = columnsFor(tab, t);
  if (rows.length === 0) return <Alert tone="info">{t(`frontDesk.offline.empty.${tab}`)}</Alert>;
  return (
    <div className="overflow-x-auto rounded-card bg-surface shadow-card print:overflow-visible print:rounded-none print:shadow-none">
      <table className="w-full text-left text-sm print:text-xs">
        <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted print:text-black">
          <tr className="print:border-b print:border-black">
            {columns.map(([key]) => (
              <th key={key} scope="col" className="px-4 py-2.5 print:px-1.5 print:py-1">
                {t(`frontDesk.offline.col.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line print:divide-black/40">
          {rows.map((row) => (
            <tr key={row.id ?? row.number} className="align-top">
              {columns.map(([key, cell]) => (
                <td key={key} className="px-4 py-2.5 print:px-1.5 print:py-1">
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
