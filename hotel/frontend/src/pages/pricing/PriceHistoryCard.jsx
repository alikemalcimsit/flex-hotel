import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Select, Spinner } from '@hotelos/ui';
import { api } from '../../lib/api.js';
import { useT } from '../../i18n/index.jsx';
import { formatDate } from '../../lib/format.js';
import { QueryError } from '../activity/shared.jsx';

const RANGES = ['30', '60', '90'];

/** Çubuğun en fazla yüzde genişliği (±%50 ve üstü tam bar). */
const BAR_CAP_PCT = 50;

const isoDay = (date) => date.toISOString().slice(0, 10);

/**
 * Uygulanmış dinamik fiyat ayarları (modül 34): gece gece onaylı çarpanlar.
 * Grafik kütüphanesiz — artış sağa (amber), indirim sola (mavi) yatay çubuk.
 * Dönem geçmişe ve 30 gün ileriye bakar (onaylı gelecek ayarları da görünür).
 */
export function PriceHistoryCard({ roomTypes }) {
  const t = useT();
  const [roomTypeId, setRoomTypeId] = useState('');
  const [range, setRange] = useState('30');

  const window = useMemo(() => {
    const now = Date.now();
    return {
      from: isoDay(new Date(now - Number(range) * 86_400_000)),
      to: isoDay(new Date(now + 30 * 86_400_000)),
    };
  }, [range]);

  const query = useQuery({
    queryKey: ['pricing', 'history', window.from, window.to, roomTypeId],
    queryFn: () => {
      const params = new URLSearchParams({ from: window.from, to: window.to });
      if (roomTypeId) params.set('roomTypeId', roomTypeId);
      return api(`/pricing/history?${params}`);
    },
  });
  const rows = query.data ?? [];

  return (
    <Card
      title={t('pricing.history.title')}
      description={t('pricing.history.description')}
      actions={
        <div className="flex gap-2">
          <Select
            name="history-room-type"
            aria-label={t('pricing.history.roomType')}
            value={roomTypeId}
            onChange={(event) => setRoomTypeId(event.target.value)}
            options={[{ value: '', label: t('pricing.history.allTypes') }, ...roomTypes.map((type) => ({ value: type.id, label: type.name }))]}
            className="w-44"
          />
          <Select
            name="history-range"
            aria-label={t('pricing.history.period')}
            value={range}
            onChange={(event) => setRange(event.target.value)}
            options={RANGES.map((value) => ({ value, label: t(`pricing.history.range${value}`) }))}
            className="w-56"
          />
        </div>
      }
    >
      {query.isPending && <Spinner label={t('pricing.history.loading')} className="py-8" />}
      {query.isError && <QueryError query={query} title={t('pricing.history.loadFailed')} />}
      {!query.isPending && !query.isError && rows.length === 0 && (
        <p className="py-6 text-center text-sm text-ink-muted">{t('pricing.history.empty')}</p>
      )}
      {rows.length > 0 && (
        <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto pr-1">
          {rows.map((row) => {
            const pct = Math.round((Number(row.multiplier) - 1) * 100);
            const width = Math.min(Math.abs(pct), BAR_CAP_PCT) * (100 / BAR_CAP_PCT);
            return (
              <li key={`${row.roomTypeId}:${row.date}`} className="grid grid-cols-[7rem_5rem_1fr_4rem] items-center gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">{formatDate(row.date)}</span>
                <span className="truncate font-semibold">{row.roomTypeCode}</span>
                <span className="relative h-3 rounded-sm bg-surface-muted">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-line" aria-hidden />
                  <span
                    className={`absolute inset-y-0 rounded-sm ${pct >= 0 ? 'left-1/2 bg-amber-400' : 'right-1/2 bg-sky-400'}`}
                    style={{ width: `${width / 2}%` }}
                    aria-hidden
                  />
                </span>
                <span className={`text-right font-semibold ${pct >= 0 ? 'text-amber-600' : 'text-sky-600'}`}>
                  {pct >= 0 ? t('pricing.pctUp', { pct }) : t('pricing.pctDown', { pct: Math.abs(pct) })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
