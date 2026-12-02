import { APARTMENT_METER_KIND_LABELS, APARTMENT_METER_UNITS, leasePeriods } from '@hotelos/hotel-contracts';
import { isoOfDate, money, prisma } from './shared.js';

/**
 * Misafir portalındaki kira bölümü (modül 64): kiracı kendi sözleşmesini, dönemlerini (fatura no), carisindeki açık bakiyeyi ve
 * son sayaç okumalarını görür. Apart olmayan tesiste / kira sözleşmesi olmayan rezervasyonda `null`.
 * @param {string} hotelId @param {string} reservationId
 */
export async function portalLease(hotelId, reservationId) {
  const lease = await prisma.lease.findFirst({
    where: { hotelId, reservationId, hotel: { vertical: 'APARTMENT' } },
    select: { id: true, monthlyRent: true, monthlyDues: true, depositAmount: true, ledgerAccount: { select: { balance: true } }, periods: { select: { period: true, status: true, folioId: true, total: true } }, reservation: { select: { checkIn: true, checkOut: true, room: { select: { id: true, number: true } } } } },
  });
  if (!lease) return null;
  const folioIds = lease.periods.map((row) => row.folioId).filter(Boolean);
  const [invoices, readings] = await Promise.all([
    folioIds.length ? prisma.invoice.findMany({ where: { hotelId, folioId: { in: folioIds }, status: { notIn: ['CANCELLED', 'DRAFT'] } }, select: { folioId: true, number: true, total: true } }) : [],
    prisma.apartmentMeterReading.findMany({ where: { hotelId, reservationId, undoneAt: null }, orderBy: { readOn: 'desc' }, take: 8, select: { kind: true, consumption: true, amount: true, readOn: true } }),
  ]);
  const invoiceOf = new Map(invoices.map((row) => [row.folioId, row]));
  const billed = new Map(lease.periods.map((row) => [row.period, row]));
  return {
    unit: lease.reservation.room?.number ?? null,
    startDate: isoOfDate(lease.reservation.checkIn),
    endDate: isoOfDate(lease.reservation.checkOut),
    monthlyRent: money(lease.monthlyRent),
    monthlyDues: money(lease.monthlyDues),
    depositAmount: money(lease.depositAmount),
    // Cari bakiyesi (borç pozitif): kiracının ödemesi gereken.
    balance: money(lease.ledgerAccount.balance),
    periods: leasePeriods(isoOfDate(lease.reservation.checkIn), isoOfDate(lease.reservation.checkOut)).map((period) => {
      const row = billed.get(period.period);
      const invoice = row?.folioId ? invoiceOf.get(row.folioId) : null;
      return { period: period.period, from: period.from, to: period.to, billed: row?.status === 'DONE', total: row?.status === 'DONE' ? money(row.total) : null, invoiceNumber: invoice?.number ?? null };
    }),
    readings: readings.map((row) => ({ kind: row.kind, kindLabel: APARTMENT_METER_KIND_LABELS[row.kind], consumption: `${money(row.consumption)} ${APARTMENT_METER_UNITS[row.kind]}`, amount: money(row.amount), readOn: isoOfDate(row.readOn) })),
  };
}
