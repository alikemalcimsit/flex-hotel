import { shiftDay } from '@hotelos/hotel-contracts';

/**
 * "Satışa kapalı günler" kartının saf kuralı (107, paket C).
 *
 * Kanal o gün **kapalı** sayılır: tarihi kapsayan stop-sale bütün oda tiplerini ya da kanala bağlı tiplerin hepsini
 * kapatıyorsa. Hepsi kapalıysa satış yalnız otelin kendisinden, tek kanal açıksa satış tek kanaldan sürüyordur;
 * ikisi de müdürün bilmesi gereken hâldir (oda biterken ya da boş kalırken).
 */

/**
 * @param {{ roomTypeIds: string[], stopSales: Array<{ startDate: string, endDate: string, roomTypeIds: string[] }> }} channel
 * @param {string} day
 */
function isClosed(channel, day) {
  const closed = new Set();
  for (const sale of channel.stopSales) {
    if (day < sale.startDate || day > sale.endDate) continue;
    if (sale.roomTypeIds.length === 0) return true;
    for (const id of sale.roomTypeIds) closed.add(id);
  }
  return channel.roomTypeIds.length > 0 && channel.roomTypeIds.every((id) => closed.has(id));
}

/**
 * Tek kanala kalan ya da bütün kanalları kapalı günler; ardışık günler tek satırda.
 *
 * @param {Array<{ id: string, name: string, roomTypeIds: string[], stopSales: Array<{ startDate: string, endDate: string, roomTypeIds: string[] }> }>} channels satıştaki kanallar
 * @param {string} from @param {string} to uçlar dahil
 * @returns {Array<{ kind: 'ALL_CLOSED' | 'SINGLE_CHANNEL', channelId: string | null, channelName: string | null, from: string, to: string }>}
 */
export function channelNotices(channels, from, to) {
  if (channels.length === 0) return [];
  const notices = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    const open = channels.filter((channel) => !isClosed(channel, day));
    // Tek kanalı olan otelde o kanalın açık olması haber değildir.
    const kind = open.length === 0 ? 'ALL_CLOSED' : open.length === 1 && channels.length > 1 ? 'SINGLE_CHANNEL' : null;
    if (!kind) continue;
    const channel = kind === 'SINGLE_CHANNEL' ? open[0] : null;
    const last = notices.at(-1);
    if (last && last.kind === kind && last.channelId === (channel?.id ?? null) && last.to === shiftDay(day, -1)) last.to = day;
    else notices.push({ kind, channelId: channel?.id ?? null, channelName: channel?.name ?? null, from: day, to: day });
  }
  return notices;
}
