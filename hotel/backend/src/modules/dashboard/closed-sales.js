import { toIsoDay } from '@hotelos/core';
import { DASHBOARD_CLOSED_SALES_DAYS, DASHBOARD_CLOSED_SALES_LIMIT, shiftDay } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { channelNotices } from './closed-sales-rules.js';

/**
 * Satışa kapalı günler (107, paket C): acente kontratlarının ve kanalların önümüzdeki günlere düşen stop-sale'i tek
 * listede. Kapatılan tarih unutulup oda boş kalmasın, kapanması gereken açık kalıp fazla satış olmasın diye panelde
 * hatırlatılır. Yalnız satıştaki kontrat, etkin acente ve senkrondaki kanal sayılır.
 *
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function getClosedSales(hotelId, { now = new Date() } = {}) {
  const from = toIsoDay(await getBusinessDate(hotelId, now));
  const to = shiftDay(from, DASHBOARD_CLOSED_SALES_DAYS - 1);
  const window = { startDate: { lte: new Date(`${to}T00:00:00.000Z`) }, endDate: { gte: new Date(`${from}T00:00:00.000Z`) } };
  const contractWhere = { hotelId, ...window, contract: { status: 'ACTIVE', agency: { status: 'ACTIVE' } } };

  const [channels, contractSales, contractTotal, roomTypes] = await Promise.all([
    prisma.channel.findMany({
      where: { hotelId, status: 'ACTIVE', deletedAt: null },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        rooms: { select: { roomTypeId: true } },
        stopSales: { where: window, orderBy: [{ startDate: 'asc' }, { id: 'asc' }], select: { id: true, roomTypeIds: true, startDate: true, endDate: true, reason: true } },
      },
    }),
    prisma.contractStopSale.findMany({
      where: contractWhere,
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      take: DASHBOARD_CLOSED_SALES_LIMIT,
      select: { id: true, roomTypeId: true, startDate: true, endDate: true, reason: true, contract: { select: { id: true, agency: { select: { name: true } } } } },
    }),
    prisma.contractStopSale.count({ where: contractWhere }),
    prisma.roomType.findMany({ where: { hotelId }, select: { id: true, name: true } }),
  ]);
  const typeName = new Map(roomTypes.map((row) => [row.id, row.name]));
  const row = (sale, kind, name, targetId, roomTypeIds) => ({
    id: sale.id,
    kind,
    name,
    /** Kanalın ya da kontratın kimliği (bağlantı için). */
    targetId,
    allRoomTypes: roomTypeIds.length === 0,
    roomTypes: roomTypeIds.map((id) => typeName.get(id)).filter(Boolean),
    startDate: toIsoDay(sale.startDate),
    endDate: toIsoDay(sale.endDate),
    reason: sale.reason ?? null,
  });
  const items = [
    ...channels.flatMap((channel) => channel.stopSales.map((sale) => row(sale, 'CHANNEL', channel.name, channel.id, sale.roomTypeIds))),
    ...contractSales.map((sale) => row(sale, 'AGENCY', sale.contract.agency.name, sale.contract.id, sale.roomTypeId ? [sale.roomTypeId] : [])),
  ].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name, 'tr'));

  return {
    from,
    to,
    total: channels.reduce((sum, channel) => sum + channel.stopSales.length, 0) + contractTotal,
    items: items.slice(0, DASHBOARD_CLOSED_SALES_LIMIT),
    notices: channelNotices(
      channels.map((channel) => ({
        id: channel.id,
        name: channel.name,
        roomTypeIds: channel.rooms.map((room) => room.roomTypeId),
        stopSales: channel.stopSales.map((sale) => ({ roomTypeIds: sale.roomTypeIds, startDate: toIsoDay(sale.startDate), endDate: toIsoDay(sale.endDate) })),
      })),
      from,
      to,
    ),
  };
}
