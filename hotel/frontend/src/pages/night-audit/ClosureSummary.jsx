import { useT } from '../../i18n/index.jsx';
import { formatMoney, formatPercent } from '../../lib/format.js';

/**
 * Bir kapanışın günlük özeti (doluluk, oda geliri, ADR, RevPAR, tahsilat) —
 * sihirbazın kapanış sonrası ekranı ve geçmiş ayrıntısı ortak kullanır.
 *
 * @param {{ stats: any, noShowCount?: number }} props
 */
export function ClosureSummary({ stats, noShowCount }) {
  const t = useT();
  if (!stats) return null;
  const currency = stats.currency ?? '';
  const tiles = [
    { label: t('nightAudit.occupancy'), value: formatPercent(stats.occupancyPct), hint: t('nightAudit.summary.roomsHint', { sold: stats.roomsSold, sellable: stats.roomsSellable }) },
    { label: t('nightAudit.roomRevenue'), value: formatMoney(stats.roomRevenue, currency), hint: t('nightAudit.summary.revenueHint') },
    { label: t('nightAudit.summary.adr'), value: formatMoney(stats.adr, currency), hint: t('nightAudit.summary.adrHint') },
    { label: t('nightAudit.summary.revpar'), value: formatMoney(stats.revpar, currency), hint: t('nightAudit.summary.revparHint') },
    { label: t('nightAudit.collections'), value: formatMoney(stats.collections, currency), hint: t('nightAudit.summary.collectionsHint') },
    ...(noShowCount !== undefined ? [{ label: t('nightAudit.noShows'), value: String(noShowCount), hint: t('nightAudit.summary.noShowsHint') }] : []),
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-card border border-transparent bg-surface p-4 shadow-soft">
          <span className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{tile.label}</span>
          <span className="mt-1 block text-2xl font-bold tabular-nums text-ink">{tile.value}</span>
          <span className="mt-0.5 block text-xs text-ink-muted">{tile.hint}</span>
        </div>
      ))}
    </div>
  );
}
