/**
 * Ana ekranın saf kararları (modül 73): selamlama ve günün sayıları.
 */

/** @param {number} hour otelin saatiyle 0–23 @returns {'morning' | 'day' | 'evening'} */
export function greetingOf(hour) {
  if (hour >= 5 && hour < 12) return 'morning';
  return hour >= 12 && hour < 18 ? 'day' : 'evening';
}

/** Sayım üst sınırda kesildiyse "1000+". @param {number} count @param {number} [cap] */
const capped = (count, cap) => (cap && count > cap ? `${cap}+` : String(count));

/**
 * Kişinin görebildiği sayılardan kutular. Verisi gelmeyen (izni ya da lisansı olmayan) alanın kutusu çizilmez.
 *
 * @param {{
 *   dashboard?: any, frontDesk?: any, housekeeping?: any, isCleaner?: boolean, formatPercent: (value: number) => string,
 *   messages?: { count: number, urgent: boolean } | null, requests?: { count: number, urgent: boolean } | null,
 *   approvals?: { count: number, urgent: boolean } | null, tasks?: { count: number, urgent: boolean } | null,
 * }} source
 * @returns {Array<{ id: string, to: string, value: string, detail: number | null, isUrgent: boolean }>}
 */
export function dayTiles({ dashboard, frontDesk, housekeeping, isCleaner = false, formatPercent, messages, requests, approvals, tasks }) {
  const tile = (id, to, value, isUrgent = false, detail = null) => ({ id, to, value, detail, isUrgent });
  const badge = (id, to, source) => source && tile(id, to, String(source.count), source.count > 0 && source.urgent);
  return [
    dashboard && tile('occupancy', '/', formatPercent(dashboard.today.occupancyPct), false, dashboard.today.available),
    frontDesk && tile('arrivals', '/on-buro/gelecekler', capped(frontDesk.arrivals.expected, frontDesk.countCap), false, frontDesk.arrivals.checkedIn),
    frontDesk && tile('departures', '/on-buro/gidecekler', capped(frontDesk.departures.expected, frontDesk.countCap), frontDesk.departures.overdue > 0, frontDesk.departures.checkedOut),
    frontDesk && tile('inHouse', '/on-buro/konaklayanlar', capped(frontDesk.inHouse, frontDesk.countCap)),
    housekeeping && tile('housekeeping', isCleaner ? '/kat-hizmetleri/gorevlerim' : '/kat-hizmetleri/gorevler', String(housekeeping.open), housekeeping.issues > 0, housekeeping.done),
    badge('messages', '/mesajlar', messages),
    badge('requests', '/istekler', requests),
    badge('approvals', '/onaylar/bekleyen', approvals),
    badge('tasks', '/gorevler', tasks),
  ].filter(Boolean);
}

/** Rolün asıl işini söyleyen sayılar; kalanlar her zamanki sırasıyla arkadan gelir. */
const LEADING_TILES = Object.freeze({
  HOUSEKEEPING: ['housekeeping', 'requests', 'tasks'],
  ACCOUNTING: ['approvals'],
});

/** @template {{ id: string }} T @param {readonly T[]} tiles @param {string | undefined} role @returns {T[]} */
export function tilesForRole(tiles, role) {
  const leading = LEADING_TILES[role ?? ''] ?? [];
  const first = leading.flatMap((id) => tiles.filter((tile) => tile.id === id));
  return [...first, ...tiles.filter((tile) => !leading.includes(tile.id))];
}
