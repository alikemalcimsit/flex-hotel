import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MARINA_PLAN_DAY_OPTIONS } from '@hotelos/hotel-contracts';
import { Alert, Button, EmptyState, Input, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { api, withQuery } from '../../lib/api.js';
import { contractKindLabel, contractStateLabel, formatDay, formatMeters, marinaKeys } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ContractDialog } from './ContractDialog.jsx';
import { MarinaGuard } from './MarinaShared.jsx';

const DAY_OPTIONS = MARINA_PLAN_DAY_OPTIONS.map((value) => ({ value: String(value), label: `${value} gün` }));
/** Şerit renkleri (durum). */
const SEGMENT_CLASS = {
  BERTHED: 'bg-success-soft text-success-ink border-success-ink/30',
  UPCOMING: 'bg-info-soft text-info-ink border-info-ink/30',
  ENDED: 'bg-black/[0.05] text-ink-muted border-line',
  CANCELLED: 'bg-black/[0.05] text-ink-muted border-line',
  BLOCK: 'bg-danger-soft text-danger-ink border-danger-ink/30 [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgba(0,0,0,0.05)_6px_12px)]',
};
const weekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', timeZone: 'UTC' });

/** "YYYY-AA-GG" + n gün. */
function addDays(isoDay, days) {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
/** İki gün arası gün sayısı. */
const between = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * İskele planı (modül 67; oda planının marina uyarlaması): bir iskelenin bağlama yerleri satır, günler sütun. Şerit
 * teknenin adı ve boyuyla sözleşmeyi gösterir (renk: bağlı / gelecek / ayrıldı), çizgili kırmızı şerit arıza / bakım.
 * Şerit sözleşmeye götürür; sözleşme yetkisi olan boş yere yeni sözleşme açar (yer önerisi formda).
 */
export function PlanPage() {
  const can = useCan();
  const hotel = useHotelContext();
  const today = hotel.data?.today;
  const [fromInput, setFrom] = useState('');
  const [days, setDays] = useState('31');
  const [pierId, setPierId] = useState('');
  const [contracting, setContracting] = useState(false);
  const from = fromInput || (today ? addDays(today, -3) : '');
  const plan = useQuery({
    queryKey: marinaKeys.plan({ from, days, pierId }),
    queryFn: () => api(withQuery('/marina/plan', { from, days, pierId: pierId || undefined })),
    enabled: Boolean(from),
    placeholderData: (previous) => previous,
  });
  const data = plan.data;
  const count = Number(days);
  const columns = Array.from({ length: count }, (_, index) => addDays(from || '2000-01-01', index));

  const shift = (delta) => setFrom(addDays(from, delta));

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="İskele planı"
          description="Bağlama yerleri ve sözleşmeler gün gün. Bağlandı / ayrıldı ön büroda; arıza / bakım (yer kapatma) Ön büro › Bağlama yerleri'nden."
          actions={can(PERMISSIONS.MARINA_CONTRACT) ? <Button icon="plus" onClick={() => setContracting(true)}>Yeni sözleşme</Button> : null}
        />

        {plan.isPending && !data ? (
          <Spinner label="Plan yükleniyor…" className="py-16" />
        ) : plan.isError && !data ? (
          <Alert tone="danger" title="Plan alınamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => plan.refetch()}>Tekrar dene</Button>}>{plan.error.message}</Alert>
        ) : !data || data.piers.length === 0 ? (
          <div className="rounded-card bg-surface p-8 shadow-card">
            <EmptyState icon="anchor" title="Henüz iskele yok" description="İskele ve bağlama yerleri Tanımlar › İskeleler'den açılır." />
          </div>
        ) : (
          <>
            {plan.isError && (
              <Alert tone="warning" title="Plan tazelenemedi; son görünen gösteriliyor" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => plan.refetch()}>Tekrar dene</Button>}>
                {plan.error.message}
              </Alert>
            )}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              <SummaryTile label="Bağlama yeri" value={data.summary.berths} hint={`${data.pier.code} — ${data.pier.name}`} icon="anchor" />
              <SummaryTile label="Bağlı (bugün)" value={data.summary.berthed} hint="Yerde tekne var" icon="checkCircle" />
              <SummaryTile label="Kapalı (bugün)" value={data.summary.blocked} hint="Arıza / bakım" icon="wrench" tone={data.summary.blocked > 0 ? 'warning' : 'neutral'} />
              <SummaryTile label="Boş (bugün)" value={data.summary.free} hint="Gelecek sözleşmesi olabilir" icon="layers" />
            </div>

            <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card">
              <ChoiceChips label="İskele" options={data.piers.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))} value={data.pier.id} onChange={setPierId} />
              <div className="flex flex-wrap items-center gap-3">
                <ChoiceChips label="Pencere" options={DAY_OPTIONS} value={days} onChange={setDays} />
                <span className="hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
                <Button variant="outline" size="sm" icon="chevronLeft" aria-label="Önceki hafta" onClick={() => shift(-7)} />
                <Input aria-label="Başlangıç günü" type="date" value={from} onChange={(event) => event.target.value && setFrom(event.target.value)} className="w-44" />
                <Button variant="outline" size="sm" icon="chevronRight" aria-label="Sonraki hafta" onClick={() => shift(7)} />
                <Button variant="ghost" size="sm" onClick={() => setFrom('')}>Bugün</Button>
              </div>
            </div>

            {data.berths.length === 0 ? (
              <div className="rounded-card bg-surface p-8 shadow-card">
                <EmptyState icon="anchor" title="Bu iskelede bağlama yeri yok" description="Bağlama yerleri Tanımlar › İskeleler'den açılır." />
              </div>
            ) : (
              <div className={`overflow-hidden rounded-card bg-surface shadow-card ${plan.isFetching ? 'opacity-80' : ''}`}>
                <div className="overflow-x-auto">
                  <div role="table" aria-label={`${data.pier.name} planı, ${formatDay(data.from)} – ${formatDay(addDays(data.to, -1))}`} className="min-w-max">
                    <div role="row" className="sticky top-0 z-10 flex border-b border-line bg-surface-muted text-[0.7rem] text-ink-muted">
                      <div role="columnheader" className="sticky left-0 z-20 w-36 shrink-0 border-r border-line bg-surface-muted px-3 py-2 font-bold uppercase tracking-[0.06em]">Yer</div>
                      {columns.map((day) => {
                        const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
                        return (
                          <div key={day} role="columnheader" className={`w-10 shrink-0 px-0.5 py-1.5 text-center ${day === today ? 'bg-ink text-surface' : weekend ? 'bg-black/[0.03]' : ''}`}>
                            <span className="block font-bold">{Number(day.slice(8))}</span>
                            <span className="block">{weekday.format(new Date(`${day}T00:00:00Z`))}</span>
                          </div>
                        );
                      })}
                    </div>
                    {data.berths.map((berth) => (
                      <div key={berth.id} role="row" className="flex border-b border-line last:border-b-0">
                        <div role="rowheader" className="sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-surface px-3 py-2">
                          <span className="block text-sm font-bold text-ink">{berth.number}</span>
                          <span className="block truncate text-[0.7rem] text-ink-muted">{formatMeters(berth.maxLength)} × {formatMeters(berth.maxBeam)}{berth.powerAmps ? ` · ${berth.powerAmps} A` : ''}</span>
                        </div>
                        <div role="cell" className="relative grid shrink-0" style={{ gridTemplateColumns: `repeat(${count}, 2.5rem)` }}>
                          {/* Gün hücreleri açık sütunla: otomatik yerleşim şeritlerin kapladığı sütunları atlayıp kayardı. */}
                          {columns.map((day, index) => (
                            <span key={day} aria-hidden="true" className={`h-12 border-r border-line/60 ${day === today ? 'bg-ink/[0.04]' : ''}`} style={{ gridRow: 1, gridColumn: index + 1 }} />
                          ))}
                          {berth.segments.map((segment) => (
                            <Segment key={segment.reservationId ?? segment.blockId} segment={segment} from={data.from} count={count} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <ul className="flex flex-wrap gap-4 text-xs text-ink-muted" aria-label="Plan renkleri">
              <li className="flex items-center gap-2"><span className={`size-3 rounded-sm border ${SEGMENT_CLASS.BERTHED}`} />Bağlı</li>
              <li className="flex items-center gap-2"><span className={`size-3 rounded-sm border ${SEGMENT_CLASS.UPCOMING}`} />Gelecek</li>
              <li className="flex items-center gap-2"><span className={`size-3 rounded-sm border ${SEGMENT_CLASS.ENDED}`} />Ayrıldı</li>
              <li className="flex items-center gap-2"><span className={`size-3 rounded-sm border ${SEGMENT_CLASS.BLOCK}`} />Arıza / bakım</li>
            </ul>
          </>
        )}
      </div>
      {contracting && <ContractDialog onClose={() => setContracting(false)} onCreated={() => setContracting(false)} />}
    </MarinaGuard>
  );
}

/** Bir şerit: pencereye kırpılmış gün aralığı. */
function Segment({ segment, from, count }) {
  const start = Math.max(0, between(from, segment.start));
  const end = segment.end ? Math.min(count, between(from, segment.end)) : count;
  if (end <= start) return null;
  const span = { gridRow: 1, gridColumn: `${start + 1} / ${end + 1}` };
  if (segment.kind === 'BLOCK') {
    const label = `Kapalı: ${segment.reason} (${formatDay(segment.start)}${segment.end ? ` – ${formatDay(segment.end)}` : ', süresiz'})`;
    return (
      <span className={`z-[1] m-1 flex items-center overflow-hidden truncate rounded-control border px-2 text-xs font-semibold ${SEGMENT_CLASS.BLOCK}`} style={span} title={label} aria-label={label}>
        {segment.reason}
      </span>
    );
  }
  const label = `${segment.boatName}${segment.boatLength ? ` (${formatMeters(segment.boatLength)})` : ''} · ${segment.contractKind ? contractKindLabel(segment.contractKind) : 'Konaklama'} · ${contractStateLabel(segment.state)} · ${formatDay(segment.start)} – ${formatDay(segment.end)} · ${segment.owner}`;
  const body = (
    <>
      <span className="truncate font-bold">{segment.boatName}</span>
      {segment.boatLength && end - start > 2 && <span className="ml-1.5 shrink-0 opacity-80">{formatMeters(segment.boatLength)}</span>}
    </>
  );
  const className = `z-[1] m-1 flex items-center overflow-hidden rounded-control border px-2 text-xs transition hover:brightness-95 focus-visible:outline-2 ${SEGMENT_CLASS[segment.state] ?? SEGMENT_CLASS.ENDED}`;
  return segment.contractId ? (
    <Link to={`/marina/sozlesmeler/${segment.contractId}`} className={className} style={span} title={label} aria-label={label}>
      {body}
    </Link>
  ) : (
    <Link to={`/rezervasyonlar/${segment.reservationId}`} className={className} style={span} title={label} aria-label={label}>
      {body}
    </Link>
  );
}
