import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { allergenLabel } from '../../lib/crm.js';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useStoredSnapshot } from '../../lib/offlineDesk.js';

/** Acil durumda liste her açılışta tazelenir; ekranda dururken de dakikada bir. */
const REFRESH_MS = 60_000;

/** @param {{ kind: string, value: string }} need @param {(key: string) => string} t */
function needText(need, t) {
  if (need.kind === 'ALLERGY') return `${t('frontDesk.evacuation.need.ALLERGY')}: ${allergenLabel(need.value)}`;
  if (need.kind === 'TAG') return need.value;
  return need.value;
}

/** Kata göre gruplar (odasız konaklama "Oda verilmemiş" grubunda, en sonda). */
function groupByFloor(rows) {
  const groups = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last.floor === row.floor) last.rows.push(row);
    else groups.push({ floor: row.floor, rows: [row] });
  }
  return groups;
}

/**
 * Acil durum tahliye listesi (`/on-buro/tahliye`, modül 70): içerideki herkes kat kat — oda, misafirler, kişi sayısı,
 * özel ihtiyaç; toplanma alanında işaretlemek için boş kontrol sütunu. Tek tıkla yazdırılır (A4, menü ve düğmeler çıkmaz).
 * Sunucuya ulaşılamazsa bu tarayıcıdaki son şifreli kopya (en çok 24 saat, 5 dakikada bir tazelenir) gösterilir.
 */
export function EvacuationPage() {
  const t = useT();
  // Çevrimdışıyken de denensin ve hata versin (varsayılan "çevrimiçi olunca dene" sorguyu bekletir).
  const query = useQuery({ queryKey: ['front-desk', 'evacuation'], queryFn: () => api('/front-desk/evacuation'), refetchInterval: REFRESH_MS, networkMode: 'always', retry: 1 });
  const { snapshot } = useStoredSnapshot();

  if (query.isPending) return <Spinner className="py-10" />;
  if (query.isError) {
    if (snapshot) return <EvacuationView data={snapshot.data.evacuation} offlineSince={snapshot.savedAt} />;
    return (
      <Alert tone="danger" title={t('frontDesk.evacuation.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  return <EvacuationView data={query.data} />;
}

/**
 * @param {{ data: any, offlineSince?: string | null, embedded?: boolean }} props `embedded`: çevrimdışı ekranın sekmesi
 *   (başlık ve geri bağlantısı yok).
 */
export function EvacuationView({ data, offlineSince = null, embedded = false }) {
  const t = useT();
  const Heading = embedded ? 'h2' : 'h1';
  const FloorHeading = embedded ? 'h3' : 'h2';
  return (
    <div className="flex flex-col gap-5 print:gap-3">
      {offlineSince && (
        <Alert tone="warning" title={t('frontDesk.evacuation.offlineTitle')}>
          {t('frontDesk.evacuation.offlineCopy', { time: formatDateTime(offlineSince) })}
        </Alert>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Heading className={`${embedded ? 'text-xl' : 'text-[1.75rem]'} font-bold leading-tight text-ink print:text-xl`}>{t('frontDesk.evacuation.title', { hotel: data.hotelName })}</Heading>
          <p className="mt-1 text-sm text-ink-muted">
            {t(offlineSince || embedded ? 'frontDesk.evacuation.generatedCopy' : 'frontDesk.evacuation.generated', { time: formatDateTime(data.generatedAt), day: formatDate(data.businessDate) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {!embedded && (
            <Link to="/on-buro/konaklayanlar" className="inline-flex items-center rounded-control px-3.5 py-2 text-sm font-semibold text-ink-muted hover:text-ink">
              {t('frontDesk.evacuation.back')}
            </Link>
          )}
          <Button icon="fileText" onClick={() => window.print()}>
            {t('frontDesk.evacuation.print')}
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5 print:grid-cols-5 print:gap-2">
        {[
          ['rooms', data.totals.rooms],
          ['people', data.totals.people],
          ['adults', data.totals.adults],
          ['children', data.totals.children],
          ['specialNeeds', data.totals.withSpecialNeeds],
        ].map(([key, value]) => (
          <div key={key} className="rounded-card bg-surface px-4 py-3 shadow-card print:rounded-none print:border print:border-black print:px-2 print:py-1 print:shadow-none">
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t(`frontDesk.evacuation.total.${key}`)}</dt>
            <dd className={`text-2xl font-bold tabular-nums ${key === 'specialNeeds' && value > 0 ? 'text-sec-strong' : 'text-ink'} print:text-lg`}>{value}</dd>
          </div>
        ))}
      </dl>

      {data.rows.length === 0 ? (
        <Alert tone="info">{t('frontDesk.evacuation.empty')}</Alert>
      ) : (
        groupByFloor(data.rows).map((group) => (
          <section key={group.floor ?? 'none'} className="break-inside-avoid-page" aria-labelledby={`floor-${group.floor ?? 'none'}`}>
            <FloorHeading id={`floor-${group.floor ?? 'none'}`} className="mb-2 text-base font-bold text-ink">
              {group.floor == null ? t('frontDesk.evacuation.noRoom') : t('frontDesk.evacuation.floor', { floor: group.floor })}
              <span className="ml-2 text-sm font-medium text-ink-muted">
                {t('frontDesk.evacuation.floorSummary', { rooms: group.rows.length, people: group.rows.reduce((sum, row) => sum + row.people, 0) })}
              </span>
            </FloorHeading>
            <div className="overflow-x-auto rounded-card bg-surface shadow-card print:overflow-visible print:rounded-none print:shadow-none">
              <table className="w-full text-left text-sm print:text-xs">
                <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted print:text-black">
                  <tr className="print:border-b print:border-black">
                    {['room', 'guests', 'people', 'needs', 'phone', 'check'].map((column) => (
                      <th key={column} scope="col" className={`px-4 py-2.5 print:px-1.5 print:py-1 ${column === 'check' ? 'w-20 whitespace-nowrap text-center' : ''}`}>
                        {t(`frontDesk.evacuation.col.${column}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line print:divide-black/40">
                  {group.rows.map((row) => (
                    <tr key={row.reservationId} className={`align-top ${row.specialNeeds.length > 0 ? 'bg-danger-soft/40 print:bg-transparent' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-2.5 print:px-1.5 print:py-1">
                        <span className="text-base font-bold tabular-nums text-ink print:text-sm">{row.roomNumber ?? '—'}</span>
                        {row.roomType && <span className="block text-xs text-ink-muted">{row.roomType}</span>}
                      </td>
                      <td className="px-4 py-2.5 print:px-1.5 print:py-1">
                        {row.guests.map((guest) => (
                          <span key={guest.name} className={`block ${guest.isPrimary ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
                            {guest.name}
                          </span>
                        ))}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums print:px-1.5 print:py-1">
                        <span className="font-bold">{row.people}</span>
                        <span className="block text-xs text-ink-muted">{t('frontDesk.evacuation.peopleSplit', { adults: row.adults, children: row.children })}</span>
                      </td>
                      <td className="px-4 py-2.5 print:px-1.5 print:py-1">
                        {row.children > 0 && (
                          <Badge tone="warning" dot={false}>
                            {t('frontDesk.evacuation.childrenBadge', { count: row.children })}
                          </Badge>
                        )}
                        {row.specialNeeds.map((need) => (
                          <span key={`${need.kind}-${need.guest}-${need.value}`} className="mt-1 block font-semibold text-sec-strong print:text-black">
                            ⚠ {needText(need, t)}
                            {row.guests.length > 1 && <span className="font-normal text-ink-muted"> · {need.guest}</span>}
                          </span>
                        ))}
                        {row.children === 0 && row.specialNeeds.length === 0 && <span className="text-ink-muted">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums print:px-1.5 print:py-1">{row.phone ?? '—'}</td>
                      <td className="px-4 py-2.5 text-center print:px-1.5 print:py-1">
                        <span aria-hidden="true" className="inline-block size-5 rounded-sm border-2 border-ink-muted print:border-black" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
      <p className="text-xs text-ink-muted">{t('frontDesk.evacuation.footer')}</p>
    </div>
  );
}
