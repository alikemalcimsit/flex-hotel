import { randomUUID } from 'node:crypto';
import { addDays, currentActor, toDecimal, toIsoDay, toMoneyString } from '@hotelos/core';
import {
  FOLIO_ITEM_SOURCE_LABELS,
  FOLIO_ITEM_TYPE_LABELS,
  FOLIO_MAX_WINDOWS,
  FOLIO_ROUTABLE_TYPES,
  PERMISSIONS,
  RESERVATION_COUNT_CAP,
  TAX_APPLIES_TO,
  folioActionError,
  folioDisplayName,
  folioItemActionError,
  folioPath,
  folioTaxCategory,
} from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { AppError, ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockFolios, lockHouseAccounts, lockReservations } from '../../lib/locks.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { MATCH_NOTHING, containsText, isFuzzyToken, matchGuestIds, matchReservationIdsByCode, matchRoomIdsByNumber, searchTokens } from '../../lib/search.js';
import { SQL_NOW, sqlTimestamp } from '../../lib/sql-time.js';
import { findActiveStaffByEmail } from '../../lib/staff.js';
import { writeWithEvents } from '../../lib/write.js';
import { requestApproval } from '../approvals/service.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { releaseFolioInvoices } from '../invoicing/guards.js';
import { stayPaymentStatus, transferFolioToLedgerInTx } from '../payments/service.js';
import { ensurePartnerAccount } from '../accounting/shared.js';
import { GUEST_STANDING_SELECT, guestStandingReader } from '../guests/standing.js';
import { guestFullName } from '../reservations/guests.js';
import { getActiveTaxes, getHotelSettings } from '../settings/service.js';
import { alignAgencyFolio, awaitsAgencyFolio, ensureAgencyFolios } from './agency.js';
import {
  FOLIO_OWNER_SELECT,
  LIVE_STAY_STATUSES,
  accountRef,
  assertAccountPostable,
  createAccountFolio,
  ensureAccountFolio,
  folioOwner,
  folioOwnerIds,
  folioOwnerOf,
  liveRoutedStays,
  lockFolioOwner,
} from './owner.js';
import { planServiceSpecs } from './service-plan.js';
import { alertBlockedCharge, chargeBlockOf } from './stay-extras.js';
import {
  activeFeeItems,
  createStayFolio,
  dayStart,
  dotted,
  loadStayFolioState,
  money,
  planStayRoomSpecs,
  postRoomCharges,
  postSpecs,
  refreshFolioTotals,
  reverseItems,
  postToFolio,
  targetOf,
} from './posting.js';
import { balanceIsZero, chargeLine, linesTotal, resolvePostingFolio } from './rules.js';

/**
 * Folyo yönetimi (modül 15).
 *
 * ### Kim ne yazar
 *
 * - **Personel** (bu dosyanın ilk yarısı): elle harcama / indirim, iptal isteği
 *   (onay kuyruğuna gider), aktarma, bölme, birleştirme, yönlendirme, kapatma,
 *   yeniden açma, eksik oda ücretlerini işleme.
 * - **Folyo aktörü** (billing-worker, ikinci yarı): girişte folyo açar ve erken
 *   giriş ücretini, her gece oda ücretlerini, çıkışta kalan geceleri ve geç
 *   çıkış ücretini, iptal / gelmedi ücretini, restoran ve minibar kalemlerini
 *   işler; giriş / çıkış / iptal geri alınınca kendi işlediği ücreti ters
 *   kayıtla düşer. Aktör kapalıysa bu işler manuel göreve düşer; personel aynı
 *   işi folyo ekranından yapar (aynı fonksiyonlar, aynı tekrar işleme anahtarı).
 * - **Ödeme** (modül 17, `payments/service.js`) `Payment` yazar; folyo
 *   kilidini alıp `refreshFolioTotals` çağırır (toplamlar kilit altında
 *   tutarlı kalır). Onay bekleyen ödeme / iade ve ödeme iptali folyonun
 *   kapanmasını engeller; ödemeden sonra bitmiş konaklamanın sıfırlanan
 *   folyosunu aktör kapatır (`closeFolioIfSettled`).
 *
 * ### Para kuralları
 *
 * Kalem silinmez; iptal ters kayıttır (ikinci bir yetkilinin onayıyla).
 * Bakiye = Σ kalem toplamı − Σ ödeme (kurla). Kapalı folyoya kalem düşmez;
 * bakiyesi sıfır olmayan folyo kapanmaz; içerideki misafirin son açık folyosu
 * kapanmaz (kalemleri bir yere düşmeli).
 *
 * Folyonun sahibi konaklama ya da müşteri hesabıdır (paket B, `owner.js`); bu dosyadaki kurallar ikisinde de
 * aynıdır. Kalem bölme `split.js`, planlı hizmet ve harcamaya kapatma `stay-extras.js`, döküm `statement.js`.
 */

/** Toplu gece çalışmasında bir transaction'daki konaklama sayısı. */
export const ROOM_CHARGE_CHUNK_SIZE = 100;

/** "İptal / gelmedi ücreti" kalemlerinin vergi kategorisi (vergi ayarındaki "Diğer"). */
const RESERVATION_FEE_TAX_CATEGORY = 'OTHER';

const FEE_DESCRIPTIONS = Object.freeze({
  EARLY_CHECK_IN: 'Erken giriş ücreti',
  LATE_CHECK_OUT: 'Geç çıkış ücreti',
  CANCELLATION: 'İptal ücreti',
  NO_SHOW: 'Gelmedi (no-show) ücreti',
});

const iso = (value) => (value ? value.toISOString() : null);

/** Müşteri hesabı ekranında birden gösterilen en fazla folyo (eskiler "Folyolar → Kapananlar"da). */
const ACCOUNT_FOLIO_LIMIT = 12;

/* ══════════════════ Okuma yardımcıları ══════════════════ */

export const STAY_HEADER_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  confirmationCode: true,
  status: true,
  guestId: true,
  checkIn: true,
  checkOut: true,
  adults: true,
  children: true,
  currency: true,
  groupId: true,
  plannedPayment: true,
  voucherNo: true,
  chargesBlockedAt: true,
  chargesBlockedBy: true,
  chargesBlockedReason: true,
  agency: { select: { id: true, name: true } },
  guest: { select: { id: true, firstName: true, lastName: true } },
  room: { select: { id: true, number: true } },
  roomType: { select: { code: true, name: true } },
});

/** @param {any} stay */
export function stayHeader(stay) {
  return {
    id: stay.id,
    confirmationCode: stay.confirmationCode,
    status: stay.status,
    checkIn: toIsoDay(stay.checkIn),
    checkOut: toIsoDay(stay.checkOut),
    adults: stay.adults,
    children: stay.children,
    currency: stay.currency,
    groupId: stay.groupId ?? null,
    // Ödeme şekli ve voucher (paket A): ödeme alınırken karşılaştırılır.
    plannedPayment: stay.plannedPayment ?? null,
    voucherNo: stay.voucherNo ?? null,
    chargesBlocked: chargeBlockOf(stay),
    agency: stay.agency ?? null,
    guest: { id: stay.guest.id, name: guestFullName(stay.guest) },
    room: stay.room ? { id: stay.room.id, number: stay.room.number } : null,
    roomType: stay.roomType ? { code: stay.roomType.code, name: stay.roomType.name } : null,
  };
}

/** Başka konaklamanın ya da müşteri hesabının folyosuna işaret ederken gösterilen kısa bilgi. */
export const FOLIO_REF_SELECT = Object.freeze({ id: true, window: true, payerName: true, status: true, ...FOLIO_OWNER_SELECT });

/** @param {any} folio */
export function folioRef(folio) {
  if (!folio) return null;
  const owner = folioOwner(folio);
  return {
    id: folio.id,
    window: folio.window,
    name: folioDisplayName(folio),
    status: folio.status,
    reservationId: folio.reservationId,
    houseAccountId: folio.houseAccountId,
    // Müşteri hesabında `confirmationCode` hesabın numarası, `guestName` hesabın adı.
    confirmationCode: owner.code,
    roomNumber: owner.roomNumber,
    guestName: owner.name,
    path: folioPath(folio),
  };
}

export const FOLIO_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  reservationId: true,
  houseAccountId: true,
  houseAccount: FOLIO_OWNER_SELECT.houseAccount,
  guestId: true,
  window: true,
  payerName: true,
  payerAgencyId: true,
  status: true,
  currency: true,
  chargesTotal: true,
  paymentsTotal: true,
  balance: true,
  openedBy: true,
  createdAt: true,
  updatedAt: true,
  closedAt: true,
  closedBy: true,
  mergedAt: true,
  mergedBy: true,
  mergedInto: { select: FOLIO_REF_SELECT },
});

/** @param {any} row */
export function toFolioDto(row) {
  return {
    id: row.id,
    reservationId: row.reservationId,
    houseAccountId: row.houseAccountId,
    window: row.window,
    payerName: row.payerName ?? null,
    /** Acentenin penceresi: oda geceleri buraya düşer, çıkışta acentenin carisine geçer (paket A). */
    payerAgencyId: row.payerAgencyId ?? null,
    name: folioDisplayName(row),
    status: row.status,
    currency: row.currency,
    chargesTotal: money(row.chargesTotal),
    paymentsTotal: money(row.paymentsTotal),
    balance: money(row.balance),
    openedBy: row.openedBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    closedAt: iso(row.closedAt),
    closedBy: row.closedBy ?? null,
    mergedInto: folioRef(row.mergedInto),
    mergedAt: iso(row.mergedAt),
    mergedBy: row.mergedBy ?? null,
  };
}

const ITEM_SELECT = Object.freeze({
  id: true,
  folioId: true,
  reservationId: true,
  type: true,
  source: true,
  description: true,
  amount: true,
  quantity: true,
  taxCategory: true,
  netAmount: true,
  taxAmount: true,
  total: true,
  taxLines: true,
  serviceDate: true,
  postedBy: true,
  postedAt: true,
  reversalOfId: true,
  splitFromId: true,
  voidedAt: true,
  voidedBy: true,
  voidReason: true,
  voidApprovalId: true,
  voidRequestedAt: true,
  voidRequestedBy: true,
  transferredAt: true,
  transferredBy: true,
  transferredFrom: { select: FOLIO_REF_SELECT },
  reservation: {
    select: { id: true, confirmationCode: true, room: { select: { number: true } }, guest: { select: { firstName: true, lastName: true } } },
  },
});

/**
 * @param {any} row
 * @param {string | null} folioReservationId folyonun konaklaması (müşteri hesabında yok): kalem başka konaklamadan geldiyse kaynağı gösterilir
 */
function toItemDto(row, folioReservationId) {
  return {
    id: row.id,
    folioId: row.folioId,
    reservationId: row.reservationId,
    type: row.type,
    source: row.source,
    description: row.description,
    amount: money(row.amount),
    quantity: row.quantity,
    taxCategory: row.taxCategory ?? null,
    netAmount: money(row.netAmount),
    taxAmount: money(row.taxAmount),
    total: money(row.total),
    taxLines: row.taxLines ?? [],
    serviceDate: toIsoDay(row.serviceDate),
    postedBy: row.postedBy,
    postedAt: iso(row.postedAt),
    reversalOfId: row.reversalOfId ?? null,
    splitFromId: row.splitFromId ?? null,
    voided: Boolean(row.voidedAt),
    voidedAt: iso(row.voidedAt),
    voidedBy: row.voidedBy ?? null,
    voidReason: row.voidReason ?? null,
    voidPending: Boolean(row.voidRequestedAt),
    voidApprovalId: row.voidApprovalId ?? null,
    voidRequestedAt: iso(row.voidRequestedAt),
    voidRequestedBy: row.voidRequestedBy ?? null,
    transferredFrom: folioRef(row.transferredFrom),
    transferredAt: iso(row.transferredAt),
    transferredBy: row.transferredBy ?? null,
    origin:
      row.reservationId !== folioReservationId && row.reservation
        ? {
            reservationId: row.reservation.id,
            confirmationCode: row.reservation.confirmationCode,
            roomNumber: row.reservation.room?.number ?? null,
            guestName: guestFullName(row.reservation.guest),
          }
        : null,
  };
}

/** Denetim izine yazılan kalem özeti. */
export const itemAudit = (item) => ({
  folioId: item.folioId,
  type: item.type,
  source: item.source,
  description: item.description,
  amount: money(item.amount),
  quantity: item.quantity,
  total: money(item.total),
  serviceDate: item.serviceDate ? toIsoDay(item.serviceDate) : null,
});

/** Denetim izine yazılan folyo özeti. */
const folioAudit = (folio) => ({
  window: folio.window,
  payerName: folio.payerName ?? null,
  status: folio.status,
  balance: money(folio.balance),
  mergedIntoId: folio.mergedIntoId ?? folio.mergedInto?.id ?? null,
});

/**
 * @param {string} hotelId
 * @param {string} folioId
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} [client]
 */
export async function findFolio(hotelId, folioId, client = prisma) {
  const folio = await client.folio.findFirst({ where: { id: folioId, hotelId }, select: FOLIO_SELECT });
  if (!folio) throw new NotFoundError('Folyo bulunamadı');
  return folio;
}

/**
 * Folyo işlem kuralı ihlali → 409.
 * @param {any} folio
 * @param {Parameters<typeof folioActionError>[1]} action
 * @param {Parameters<typeof folioActionError>[2]} [context]
 */
export function assertFolio(folio, action, context) {
  const reason = folioActionError(folio, action, context);
  if (reason) throw new ConflictError(reason, folio.status === 'OPEN' ? 'FOLIO_RULE' : 'FOLIO_NOT_OPEN', { status: folio.status });
}

/** @param {string} hotelId */
async function businessDay(hotelId) {
  return toIsoDay(await getBusinessDate(hotelId));
}

/**
 * Konaklama satırı (kilitli okuma için).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} reservationId
 */
async function readStayForPosting(tx, hotelId, reservationId) {
  const stay = await tx.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: {
      id: true,
      guestId: true,
      currency: true,
      status: true,
      checkedOutAt: true,
      cancellationFee: true,
      noShowFee: true,
      roomId: true,
      confirmationCode: true,
    },
  });
  if (!stay) throw new NotFoundError('Konaklama bulunamadı');
  return stay;
}

/* ══════════════════ Okuma ══════════════════ */

/**
 * Konaklamanın folyoları (sekmeler), yönlendirmesi ve eksik oda ücretleri.
 * @param {string} hotelId
 * @param {string} reservationId
 */
export async function getStayFolios(hotelId, reservationId) {
  const stay = await prisma.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: {
      ...STAY_HEADER_SELECT,
      vipLevel: true,
      guest: { select: { ...STAY_HEADER_SELECT.guest.select, ...GUEST_STANDING_SELECT } },
      checkedInAt: true, depositMethod: true, depositAmount: true, depositReference: true,
    },
  });
  if (!stay) throw new NotFoundError('Konaklama bulunamadı');
  const businessDate = await businessDay(hotelId);

  const [folios, routes, pending, payments] = await Promise.all([
    prisma.folio.findMany({ where: { hotelId, reservationId }, select: FOLIO_SELECT, orderBy: { window: 'asc' } }),
    prisma.folioRoute.findMany({
      where: { hotelId, reservationId },
      select: { type: true, folio: { select: FOLIO_REF_SELECT } },
      orderBy: { type: 'asc' },
    }),
    pendingRoomCharges(hotelId, stay, businessDate),
    stayPaymentStatus(prisma, hotelId, stay),
  ]);
  const [tabs, standingOf] = await Promise.all([folioTabs(hotelId, folios, payments.pendingByFolio), guestStandingReader(hotelId)]);

  return {
    stay: { ...stayHeader(stay), standing: standingOf(stay.guest, stay.vipLevel) },
    businessDate,
    folios: tabs,
    routes: routes.map((route) => ({ type: route.type, folio: folioRef(route.folio) })),
    roomCharges: pending,
    // Ödeme (modül 17): onay bekleyen ödeme / iade toplamları, girişte alınan teminatın ödeme durumu.
    payments: {
      pendingPayments: payments.pendingPayments,
      pendingRefunds: payments.pendingRefunds,
      deposit: payments.deposit,
    },
  };
}

/**
 * Folyo sekmeleri: kalem ve onay bekleyen iş sayılarıyla.
 * @param {string} hotelId @param {any[]} folios `FOLIO_SELECT` satırları @param {Map<string, number>} pendingByFolio onay bekleyen ödeme / iade
 */
async function folioTabs(hotelId, folios, pendingByFolio) {
  const ids = folios.map((folio) => folio.id);
  if (ids.length === 0) return [];
  const [counts, paymentVoids] = await Promise.all([
    prisma.$queryRaw`
      SELECT i."folioId" AS "folioId",
             COUNT(*)::int AS "items",
             COUNT(*) FILTER (WHERE i."voidRequestedAt" IS NOT NULL)::int AS "pendingVoids"
      FROM "FolioItem" i
      WHERE i."hotelId" = ${hotelId} AND i."folioId" = ANY(${ids}::text[]) AND i."deletedAt" IS NULL
      GROUP BY i."folioId"`,
    pendingPaymentVoids(prisma, hotelId, ids),
  ]);
  const countBy = new Map(counts.map((row) => [row.folioId, row]));
  return folios.map((folio) => ({
    ...toFolioDto(folio),
    items: countBy.get(folio.id)?.items ?? 0,
    // Onay bekleyen kalem ve ödeme iptalleri; onay bekleyen ödeme / iade ayrı.
    pendingVoids: (countBy.get(folio.id)?.pendingVoids ?? 0) + (paymentVoids.get(folio.id) ?? 0),
    pendingPayments: pendingByFolio.get(folio.id) ?? 0,
  }));
}

/**
 * Müşteri hesabının folyoları: açık olanlar ve son kapananlar (eskiden yeniye).
 * @param {string} hotelId
 * @param {string} accountId
 * @param {string | null} [folioId] adresle gelinen folyo, eski de olsa listede olmalı
 */
export async function getAccountFolios(hotelId, accountId, folioId = null) {
  const where = { hotelId, houseAccountId: accountId };
  const recent = await prisma.folio.findMany({ where, select: FOLIO_SELECT, orderBy: { window: 'desc' }, take: ACCOUNT_FOLIO_LIMIT });
  const shown = new Set(recent.map((folio) => folio.id));
  const [extra, total] = await Promise.all([
    prisma.folio.findMany({ where: { ...where, id: { notIn: [...shown] }, OR: [{ status: 'OPEN' }, ...(folioId ? [{ id: folioId }] : [])] }, select: FOLIO_SELECT }),
    prisma.folio.count({ where }),
  ]);
  const folios = [...recent, ...extra].sort((a, b) => a.window - b.window);
  const pending = await pendingPaymentCounts(prisma, hotelId, folios.map((folio) => folio.id));
  return { businessDate: await businessDay(hotelId), folios: await folioTabs(hotelId, folios, pending), olderFolios: total - folios.length };
}

/**
 * Folyoların onay bekleyen ödeme iptali sayısı.
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client
 * @param {string} hotelId
 * @param {string[]} folioIds
 * @returns {Promise<Map<string, number>>}
 */
async function pendingPaymentVoids(client, hotelId, folioIds) {
  if (folioIds.length === 0) return new Map();
  const rows = await client.payment.groupBy({
    by: ['folioId'],
    where: { hotelId, folioId: { in: folioIds }, voidRequestedAt: { not: null } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.folioId, row._count._all]));
}

/**
 * Folyoların onay bekleyen ödeme / iade sayısı (kapatmayı engeller).
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client
 * @param {string} hotelId
 * @param {string[]} folioIds
 * @returns {Promise<Map<string, number>>}
 */
async function pendingPaymentCounts(client, hotelId, folioIds) {
  if (folioIds.length === 0) return new Map();
  const rows = await client.payment.groupBy({
    by: ['folioId'],
    where: { hotelId, folioId: { in: folioIds }, status: 'PENDING' },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.folioId, row._count._all]));
}

/**
 * İşlenmesi gereken ama işlenmemiş oda geceleri ve planlı hizmetler: içerideki misafirde dün
 * geceye kadar, çıkmış misafirde bütün geceler. "Eksik oda ücretlerini işle"
 * düğmesi ve aktör kapalıyken personelin görmesi için.
 *
 * @param {string} hotelId
 * @param {{ id: string, status: string }} stay
 * @param {string} businessDate
 */
async function pendingRoomCharges(hotelId, stay, businessDate) {
  const throughNight =
    stay.status === 'CHECKED_IN' ? toIsoDay(addDays(dayStart(businessDate), -1)) : stay.status === 'CHECKED_OUT' ? null : undefined;
  if (throughNight === undefined) return { throughNight: null, nights: 0, services: 0, amount: '0.00' };
  const [rooms, services] = await Promise.all([
    planStayRoomSpecs(prisma, hotelId, [stay.id], { throughNight }),
    planServiceSpecs(prisma, hotelId, [stay.id], { through: throughNight ?? businessDate }),
  ]);
  const amount = [...rooms, ...services].reduce((acc, spec) => acc.plus(toDecimal(spec.amount).times(spec.quantity)), toDecimal(0));
  return { throughNight, nights: rooms.length, services: services.length, amount: toMoneyString(amount) };
}

/**
 * Folyo başlığı: toplamlar (harcama türüne göre de), vergi özeti, sahibi.
 * @param {string} hotelId
 * @param {string} folioId
 */
export async function getFolio(hotelId, folioId) {
  const folio = await findFolio(hotelId, folioId);
  const [stay, taxes, totals, types, paidOut] = await Promise.all([
    folio.reservationId ? prisma.reservation.findFirst({ where: { id: folio.reservationId, hotelId }, select: STAY_HEADER_SELECT }) : null,
    prisma.$queryRaw`
      SELECT t->>'name' AS "name", t->>'rate' AS "rate", (t->>'included')::boolean AS "included",
             SUM((t->>'amount')::numeric)::text AS "amount"
      FROM "FolioItem" i
      CROSS JOIN LATERAL jsonb_array_elements(i."taxLines") t
      WHERE i."folioId" = ${folioId} AND i."deletedAt" IS NULL
      GROUP BY 1, 2, 3
      ORDER BY 1, 2`,
    prisma.$queryRaw`
      SELECT COALESCE(SUM(i."netAmount"), 0)::text AS "net",
             COALESCE(SUM(i."taxAmount"), 0)::text AS "tax",
             COUNT(*) FILTER (WHERE i."voidRequestedAt" IS NOT NULL)::int AS "pendingVoids"
      FROM "FolioItem" i
      WHERE i."folioId" = ${folioId} AND i."deletedAt" IS NULL`,
    // İptal edilen kalem ve ters kaydı birbirini götürür; adet yalnız geçerli kalemleri sayar.
    prisma.$queryRaw`
      SELECT i."type"::text AS "type", SUM(i."total")::text AS "total",
             COUNT(*) FILTER (WHERE i."voidedAt" IS NULL AND i."source" <> 'REVERSAL')::int AS "items"
      FROM "FolioItem" i
      WHERE i."folioId" = ${folioId} AND i."deletedAt" IS NULL
      GROUP BY 1`,
    prisma.payment.aggregate({ where: { hotelId, folioId, kind: 'PAID_OUT', status: 'POSTED', voidedAt: null }, _sum: { folioAmount: true } }),
  ]);
  // Misafir adına kasadan ödenen folyoda eksi ödemedir; "Ödenen" ile karışmasın diye ayrı verilir.
  const paidOutTotal = toDecimal(paidOut._sum.folioAmount ?? 0).negated();
  const totalByType = new Map(types.map((row) => [row.type, row]));
  return {
    folio: toFolioDto(folio),
    stay: stay ? stayHeader(stay) : null,
    account: accountRef(folio.houseAccount),
    typeTotals: Object.keys(FOLIO_ITEM_TYPE_LABELS)
      .filter((type) => (totalByType.get(type)?.items ?? 0) > 0)
      .map((type) => ({ type, items: totalByType.get(type).items, total: money(totalByType.get(type).total) })),
    paidOutTotal: toMoneyString(paidOutTotal),
    receivedTotal: toMoneyString(toDecimal(folio.paymentsTotal).plus(paidOutTotal)),
    netTotal: money(totals[0]?.net ?? '0'),
    taxTotal: money(totals[0]?.tax ?? '0'),
    pendingVoids: totals[0]?.pendingVoids ?? 0,
    taxSummary: taxes
      .map((row) => ({ name: row.name, rate: row.rate, included: row.included, amount: money(row.amount) }))
      .filter((row) => !toDecimal(row.amount).isZero()),
  };
}

/**
 * Döküm imleci: hizmet günü + işlenme anı + kimlik. Bozuksa doğrulama hatası.
 * @param {string | undefined} raw
 * @returns {{ day: string, at: Date, id: string } | null}
 */
function parseItemCursor(raw) {
  if (!raw) return null;
  try {
    const { d, t, i } = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const at = new Date(t);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(at.getTime()) && /^[0-9a-f-]{36}$/i.test(i)) return { day: d, at, id: i };
  } catch {
    // aşağıda
  }
  throw new ValidationError('Sayfalama imleci geçersiz; listeyi yenileyin.', { field: 'cursor' });
}

/** @param {{ serviceDate: Date, postedAt: Date, id: string }} row */
const itemCursor = (row) =>
  Buffer.from(JSON.stringify({ d: toIsoDay(row.serviceDate), t: row.postedAt.toISOString(), i: row.id }), 'utf8').toString('base64url');

/**
 * Folyo dökümü: hizmet gününe göre (oda ücreti gecesinde, harcama işlendiği
 * günde), aynı gün içinde işlenme sırasıyla; imleçli ("daha fazla").
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ cursor?: string, limit: number, includeVoided: boolean }} query
 */
export async function listFolioItems(hotelId, folioId, query) {
  const folio = await prisma.folio.findFirst({ where: { id: folioId, hotelId }, select: { id: true, reservationId: true } });
  if (!folio) throw new NotFoundError('Folyo bulunamadı');
  const cursor = parseItemCursor(query.cursor);
  const day = cursor ? dayStart(cursor.day) : null;
  const rows = await prisma.folioItem.findMany({
    where: {
      folioId,
      hotelId,
      ...(query.includeVoided ? {} : { voidedAt: null, source: { not: 'REVERSAL' } }),
      // Baştaki `>=` index taramasını imleçten başlatır (bkz. lib/cursor.js).
      ...(cursor
        ? {
            serviceDate: { gte: day },
            OR: [
              { serviceDate: { gt: day } },
              { serviceDate: day, postedAt: { gt: cursor.at } },
              { serviceDate: day, postedAt: cursor.at, id: { gt: cursor.id } },
            ],
          }
        : {}),
    },
    select: ITEM_SELECT,
    orderBy: [{ serviceDate: 'asc' }, { postedAt: 'asc' }, { id: 'asc' }],
    take: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toItemDto(row, folio.reservationId)),
    nextCursor: rows.length > query.limit && last ? itemCursor(last) : null,
  };
}

/**
 * Folyo listesi (görünüm + arama, sayfalı; sayım 2000'de kesilir).
 * @param {string} hotelId
 * @param {{ view: string, search?: string, page: number, pageSize: number }} query
 */
export async function listFolios(hotelId, query) {
  const and = [];
  switch (query.view) {
    case 'IN_HOUSE':
      and.push({ status: 'OPEN', reservation: { status: 'CHECKED_IN' } });
      break;
    case 'OPEN_BALANCE':
      and.push({
        status: 'OPEN',
        NOT: { balance: 0 },
        // Müşteri hesabı da buradadır; odaları henüz çıkmamış grup ana hesabı değildir (hesabı sürüyor).
        OR: [
          { reservation: { status: { not: 'CHECKED_IN' } } },
          { houseAccountId: { not: null }, routes: { none: { reservation: { status: { in: [...LIVE_STAY_STATUSES] } } } } },
        ],
      });
      break;
    case 'CLOSED':
      and.push({ status: 'CLOSED' });
      break;
    default:
      and.push({ status: 'OPEN' });
  }
  for (const token of searchTokens(query.search)) {
    const [guestIds, codeIds, roomIds] = await Promise.all([
      isFuzzyToken(token) ? matchGuestIds(prisma, hotelId, token) : Promise.resolve([]),
      isFuzzyToken(token) ? matchReservationIdsByCode(prisma, hotelId, token) : Promise.resolve([]),
      matchRoomIdsByNumber(prisma, hotelId, token),
    ]);
    const or = [];
    if (guestIds.length) or.push({ reservation: { guestId: { in: guestIds } } });
    if (codeIds.length) or.push({ reservationId: { in: codeIds } });
    if (roomIds.length) or.push({ reservation: { roomId: { in: roomIds } } });
    if (isFuzzyToken(token)) or.push({ payerName: containsText(token) }, { houseAccount: { name: containsText(token) } }, { houseAccount: { code: containsText(token) } });
    and.push(or.length ? { OR: or } : MATCH_NOTHING);
  }
  const where = { hotelId, AND: and };
  const orderBy =
    query.view === 'IN_HOUSE'
      ? [{ reservation: { room: { number: 'asc' } } }, { window: 'asc' }, { id: 'asc' }]
      : query.view === 'CLOSED'
        ? [{ closedAt: 'desc' }, { id: 'desc' }]
        : [{ updatedAt: 'desc' }, { id: 'desc' }];

  const [rows, counted] = await Promise.all([
    prisma.folio.findMany({
      where,
      orderBy,
      ...toSkipTake(query),
      select: { ...FOLIO_SELECT, reservation: { select: STAY_HEADER_SELECT } },
    }),
    prisma.folio.count({ where, take: RESERVATION_COUNT_CAP + 1 }),
  ]);
  const totalCapped = counted > RESERVATION_COUNT_CAP;
  const page = buildPage(
    rows.map((row) => ({ ...toFolioDto(row), stay: row.reservation ? stayHeader(row.reservation) : null, account: accountRef(row.houseAccount) })),
    totalCapped ? RESERVATION_COUNT_CAP : counted,
    query,
  );
  return { ...page, meta: { ...page.meta, totalCapped } };
}

/**
 * Harcama formunun önizlemesi: vergi dökümü ve toplam (sunucunun hesabı).
 * @param {string} hotelId
 * @param {{ type: string, discountCategory?: string | null, amount: string, quantity: number }} input
 */
export async function previewCharge(hotelId, input) {
  const taxes = await getActiveTaxes(hotelId);
  const amount = input.type === 'DISCOUNT' ? toMoneyString(toDecimal(input.amount).negated()) : input.amount;
  return chargeLine({ amount, quantity: input.quantity, taxCategory: folioTaxCategory(input.type, input.discountCategory), taxes });
}

/**
 * Gece oda ücreti çalışmasının durumu: son işlenen gece, bu gece için
 * çalışma bekleniyor mu, eksik gecesi olan içerideki misafir sayısı.
 * @param {string} hotelId
 */
export async function getRoomChargeStatus(hotelId) {
  const [businessDate, hotel] = await Promise.all([businessDay(hotelId), getHotelSettings(hotelId)]);
  const dueNight = toIsoDay(addDays(dayStart(businessDate), -1));
  const [lastRun, dueRun, missing] = await Promise.all([
    prisma.roomChargeRun.findFirst({ where: { hotelId, completedAt: { not: null } }, orderBy: { night: 'desc' } }),
    prisma.roomChargeRun.findFirst({ where: { hotelId, night: dayStart(dueNight) } }),
    prisma.$queryRaw`
      SELECT COUNT(DISTINCT n."reservationId")::int AS "stays", COUNT(*)::int AS "nights"
      FROM "ReservationNight" n
      JOIN "Reservation" r ON r."id" = n."reservationId"
      WHERE r."hotelId" = ${hotelId} AND r."status" = 'CHECKED_IN' AND r."deletedAt" IS NULL
        AND n."deletedAt" IS NULL AND n."amount" > 0 AND n."date" <= ${sqlTimestamp(dayStart(dueNight))}
        AND NOT EXISTS (
          SELECT 1 FROM "FolioItem" i
          WHERE i."reservationId" = n."reservationId" AND i."source" = 'ROOM_NIGHT' AND i."serviceDate" = n."date"::date
        )`,
  ]);
  const runDto = (run) =>
    run
      ? {
          night: toIsoDay(run.night),
          dueAt: iso(run.dueAt),
          completedAt: iso(run.completedAt),
          completedBy: run.completedBy ?? null,
          stays: run.stays ?? 0,
          items: run.items ?? 0,
          total: money(run.total ?? '0'),
        }
      : null;
  return {
    businessDate,
    dueNight,
    currency: hotel.currency,
    lastRun: runDto(lastRun),
    dueRun: runDto(dueRun),
    missingStays: missing[0]?.stays ?? 0,
    missingNights: missing[0]?.nights ?? 0,
  };
}

/* ══════════════════ Personel: harcama, iptal ══════════════════ */

/**
 * Elle harcama / indirim. Aynı istek kimliğiyle ikinci gönderim ikinci kalem
 * açmaz (`created: false`). İndirim folyodaki harcamalardan büyük olamaz.
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ requestId: string, type: string, discountCategory?: string | null, description: string, amount: string, quantity: number }} input
 * @returns {Promise<{ item: object, created: boolean }>}
 */
export async function postCharge(hotelId, folioId, input) {
  const [taxes, serviceDate] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const sourceKey = `manual:${input.requestId}`;
  const discount = input.type === 'DISCOUNT';
  try {
    const outcome = await writeWithEvents(async (tx, stage) => {
      if (!(await lockFolios(tx, hotelId, [folioId])).has(folioId)) throw new NotFoundError('Folyo bulunamadı');
      const existing = await tx.folioItem.findFirst({ where: { hotelId, sourceKey }, select: { id: true, folioId: true } });
      if (existing) return { itemId: existing.id, folioId: existing.folioId, created: false };

      const folio = await findFolio(hotelId, folioId, tx);
      assertFolio(folio, 'post');
      assertAccountPostable(folio);
      const amount = discount ? toMoneyString(toDecimal(input.amount).negated()) : input.amount;
      const line = chargeLine({
        amount,
        quantity: input.quantity,
        taxCategory: folioTaxCategory(input.type, input.discountCategory),
        taxes,
      });
      if (discount && toDecimal(line.total).abs().greaterThan(toDecimal(money(folio.chargesTotal)))) {
        throw new ValidationError(
          `İndirim folyodaki harcamalardan (${money(folio.chargesTotal)} ${folio.currency}) büyük olamaz; fazlası iade ödemesidir.`,
          { field: 'amount' },
        );
      }

      const item = await tx.folioItem.create({
        data: {
          hotelId,
          folioId,
          reservationId: folio.reservationId,
          type: input.type,
          source: 'MANUAL',
          description: input.description,
          amount: line.amount,
          quantity: line.quantity,
          taxCategory: folioTaxCategory(input.type, input.discountCategory),
          netAmount: line.netAmount,
          taxAmount: line.taxAmount,
          total: line.total,
          taxLines: line.taxLines,
          serviceDate: dayStart(serviceDate),
          sourceKey,
          postedBy: currentActor(),
        },
        select: { id: true, folioId: true, type: true, source: true, description: true, amount: true, quantity: true, total: true, serviceDate: true },
      });
      await refreshFolioTotals(tx, [folioId]);
      await recordAudit(tx, { hotelId, entity: 'FolioItem', entityId: item.id, action: 'CREATE', after: itemAudit(item) });
      await stage('folio.charge.posted', {
        hotelId,
        folioId,
        ...folioOwnerIds(folio),
        itemIds: [item.id],
        source: 'MANUAL',
        total: line.total,
      });
      return { itemId: item.id, folioId, created: true };
    });
    return { item: await readItem(hotelId, outcome.itemId), created: outcome.created };
  } catch (error) {
    rethrowPrismaError(error);
  }
}

/** @param {string} hotelId @param {string} itemId */
export async function readItem(hotelId, itemId) {
  const row = await prisma.folioItem.findFirst({ where: { id: itemId, hotelId }, select: { ...ITEM_SELECT, folio: { select: { reservationId: true } } } });
  if (!row) throw new NotFoundError('Kalem bulunamadı');
  return toItemDto(row, row.folio.reservationId);
}

/**
 * Kalem iptali isteği: onay kuyruğuna gider (ikinci bir yetkili karar verir;
 * isteyen kendi isteğini onaylayamaz). Onaylanınca ters kayıt işlenir
 * (`applyVoidDecision`).
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {string} itemId
 * @param {{ reason: string }} input
 * @returns {Promise<{ approvalId: string }>}
 */
export async function requestVoid(hotelId, folioId, itemId, { reason }) {
  const actor = currentActor();
  try {
    return await writeWithEvents(async (tx, stage) => {
      if (!(await lockFolios(tx, hotelId, [folioId])).has(folioId)) throw new NotFoundError('Folyo bulunamadı');
      const folio = await findFolio(hotelId, folioId, tx);
      assertFolio(folio, 'post');
      const item = await tx.folioItem.findFirst({
        where: { id: itemId, folioId, hotelId },
        select: {
          id: true,
          folioId: true,
          type: true,
          source: true,
          description: true,
          amount: true,
          quantity: true,
          total: true,
          serviceDate: true,
          voidedAt: true,
          voidRequestedAt: true,
          // Kalemin kendi konaklaması (grup hesabında hangi odadan geldiği); yoksa folyonun sahibi.
          reservation: FOLIO_OWNER_SELECT.reservation,
        },
      });
      if (!item) throw new NotFoundError('Kalem bu folyoda bulunamadı; ekranı yenileyin.');
      const blocked = folioItemActionError({ ...item, voidPending: Boolean(item.voidRequestedAt) }, 'void');
      if (blocked) throw new ConflictError(blocked, 'ITEM_RULE');

      const owner = folioOwner(item.reservation ? item : folio);
      const { approvalId } = await requestApproval(tx, stage, {
        hotelId,
        type: 'FOLIO_VOID',
        summary: `Folyo kalemi iptali: ${owner.short} — ${item.description}`.slice(0, 200),
        reason,
        amount: toMoneyString(toDecimal(money(item.total)).abs()),
        currency: folio.currency,
        // Onay ekranı veriyi yorumlamadan gösterir: onaylayanın okuyacağı etiketlerle.
        // Kalemin kimliği `entityId`'de (karar dinleyicisi oradan okur).
        data: {
          [owner.title]: owner.label,
          Folyo: folioDisplayName(folio),
          Kalem: item.description,
          Tür: `${FOLIO_ITEM_TYPE_LABELS[item.type] ?? item.type} · ${FOLIO_ITEM_SOURCE_LABELS[item.source] ?? item.source}`,
          'Adet × birim': `${item.quantity} × ${money(item.amount)} ${folio.currency}`,
          Toplam: `${money(item.total)} ${folio.currency}`,
          'Hizmet günü': dotted(item.serviceDate),
        },
        entityType: 'FolioItem',
        entityId: item.id,
        requestedBy: actor,
      });
      await tx.folioItem.update({
        where: { id: item.id },
        data: { voidApprovalId: approvalId, voidRequestedAt: new Date(), voidRequestedBy: actor, voidReason: reason },
      });
      await recordAudit(tx, {
        hotelId,
        entity: 'FolioItem',
        entityId: item.id,
        action: 'UPDATE',
        before: { voidPending: false },
        after: { voidPending: true, approvalId, reason },
      });
      await stage('folio.item.void_requested', { hotelId, folioId, ...folioOwnerIds(folio), itemId: item.id, approvalId });
      return { approvalId };
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
}

/**
 * Kalem iptali onayının sonucu (onay kuyruğunun olayı): onaylandıysa ters
 * kayıt işlenir; reddedildi ya da süresi dolduysa kalem olduğu gibi kalır.
 * İsteyenin ziline sonuç düşer. Aynı haber iki kez gelse de bir kez uygulanır
 * (kalemdeki bekleyen onay kimliği eşleşmezse dokunulmaz).
 *
 * @param {{ hotelId: string, approvalId: string, type: string, decidedBy?: string }} payload
 * @param {{ name: string }} envelope
 * @returns {Promise<{ handled: boolean, applied?: boolean }>}
 */
export async function applyVoidDecision(payload, envelope) {
  if (payload.type !== 'FOLIO_VOID') return { handled: false };
  const approval = await prismaUnfiltered.approval.findFirst({
    where: { id: payload.approvalId, hotelId: payload.hotelId },
    select: { id: true, entityId: true, requestedBy: true, decidedBy: true, note: true, status: true, summary: true },
  });
  if (!approval?.entityId) return { handled: false };
  const hotelId = payload.hotelId;
  const granted = envelope.name === 'approval.granted';
  const serviceDate = await businessDay(hotelId);

  const outcome = await writeWithEvents(async (tx, stage) => {
    const item = await tx.folioItem.findFirst({
      where: { id: approval.entityId, hotelId },
      select: { id: true, folioId: true, voidApprovalId: true, voidRequestedAt: true, voidReason: true, folio: { select: { reservationId: true, houseAccountId: true, status: true } } },
    });
    if (!item || item.voidApprovalId !== approval.id || !item.voidRequestedAt) return { applied: false, stale: true };

    if (granted) {
      await lockFolios(tx, hotelId, [item.folioId]);
      const folio = await tx.folio.findFirst({ where: { id: item.folioId, hotelId }, select: { status: true } });
      if (folio?.status === 'OPEN') {
        await reverseItems(tx, stage, { hotelId, itemIds: [item.id], reason: item.voidReason ?? 'Onaylı iptal', serviceDate, approvalId: approval.id });
        await recordAudit(tx, {
          hotelId,
          entity: 'FolioItem',
          entityId: item.id,
          action: 'UPDATE',
          before: { voided: false },
          after: { voided: true, approvalId: approval.id, decidedBy: approval.decidedBy },
        });
        return { applied: true };
      }
      // Kapanmış folyoya ters kayıt düşmez (kapatma bekleyen iptal varken engelli; buraya yalnızca yarışla gelinir).
      await clearVoidRequest(tx, hotelId, item.id);
      await raiseStaffAlert(tx, stage, {
        hotelId,
        kind: 'FOLIO_ATTENTION',
        severity: 'WARNING',
        permission: PERMISSIONS.FOLIO_ADJUST,
        title: 'Onaylanan kalem iptali uygulanamadı',
        body: `${approval.summary}: folyo kapalı. Folyoyu yeniden açıp iptali tekrar isteyin.`,
        link: folioPath({ id: item.folioId, ...item.folio }),
        entityType: 'FolioItem',
        entityId: item.id,
      });
      return { applied: false, closed: true };
    }

    await clearVoidRequest(tx, hotelId, item.id);
    const outcomeName = envelope.name === 'approval.denied' ? 'DENIED' : 'EXPIRED';
    await recordAudit(tx, {
      hotelId,
      entity: 'FolioItem',
      entityId: item.id,
      action: 'UPDATE',
      before: { voidPending: true },
      after: { voidPending: false, outcome: outcomeName, approvalId: approval.id },
    });
    await stage('folio.item.void_declined', {
      hotelId,
      folioId: item.folioId,
      ...folioOwnerIds(item.folio),
      itemId: item.id,
      approvalId: approval.id,
      outcome: outcomeName,
    });
    return { applied: false };
  });

  if (!outcome.stale) await alertVoidRequester(hotelId, approval, granted ? (outcome.applied ? 'GRANTED' : 'FAILED') : envelope.name);
  return { handled: true, applied: Boolean(outcome.applied) };
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} itemId
 */
function clearVoidRequest(tx, hotelId, itemId) {
  return tx.folioItem.updateMany({ where: { id: itemId, hotelId }, data: { voidRequestedAt: null, voidRequestedBy: null, voidReason: null } });
}

/**
 * İptali isteyen personelin ziline sonuç (kişi bulunamazsa folyo yetkilisine).
 * @param {string} hotelId
 * @param {{ id: string, requestedBy: string, note: string | null, summary: string }} approval
 * @param {string} outcome
 */
async function alertVoidRequester(hotelId, approval, outcome) {
  const staff = approval.requestedBy?.includes('@')
    ? await findActiveStaffByEmail(prismaUnfiltered, hotelId, approval.requestedBy.toLowerCase())
    : null;
  const titles = {
    GRANTED: `Kalem iptali onaylandı: ${approval.summary}`,
    FAILED: `Kalem iptali onaylandı ama uygulanamadı: ${approval.summary}`,
    'approval.denied': `Kalem iptali reddedildi: ${approval.summary}`,
    'approval.expired': `Kalem iptali onayının süresi doldu: ${approval.summary}`,
  };
  await writeWithEvents((tx, stage) =>
    raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'APPROVAL_DECIDED',
      severity: outcome === 'GRANTED' ? 'INFO' : 'WARNING',
      title: titles[outcome] ?? approval.summary,
      body: outcome === 'approval.denied' ? `Gerekçe: ${approval.note ?? '—'}` : null,
      link: `/onaylar/gecmis?onay=${approval.id}`,
      userId: staff?.id ?? null,
      permission: staff ? null : PERMISSIONS.FOLIO_POST,
      entityType: 'Approval',
      entityId: approval.id,
      dedupeKey: `approval-decided:${approval.id}`,
    }),
  );
}

/* ══════════════════ Personel: aktarma, bölme, birleştirme ══════════════════ */

/**
 * Seçilen kalemleri başka bir açık folyoya aktarır (aynı konaklamanın diğer
 * penceresi ya da başka konaklamanın folyosu). İptal edilmiş, ters kayıt ve
 * iptal onayı bekleyen kalem taşınmaz.
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ itemIds: string[], targetFolioId: string }} input
 */
export async function transferItems(hotelId, folioId, { itemIds, targetFolioId }) {
  if (targetFolioId === folioId) throw new ValidationError('Kaynak ve hedef folyo aynı', { field: 'targetFolioId' });
  const actor = currentActor();
  try {
    await writeWithEvents(async (tx, stage) => {
      const locked = await lockFolios(tx, hotelId, [folioId, targetFolioId]);
      if (!locked.has(folioId)) throw new NotFoundError('Folyo bulunamadı');
      if (!locked.has(targetFolioId)) throw new NotFoundError('Hedef folyo bulunamadı');
      const [source, target] = await Promise.all([findFolio(hotelId, folioId, tx), findFolio(hotelId, targetFolioId, tx)]);
      assertFolio(source, 'transfer');
      assertFolio(target, 'post');
      assertAccountPostable(target);
      if (source.currency !== target.currency) throw new ConflictError('Folyoların para birimi farklı; aktarılamaz.', 'CURRENCY_MISMATCH');

      await moveItems(tx, { hotelId, source, itemIds, targetId: targetFolioId, actor });
      await refreshFolioTotals(tx, [folioId, targetFolioId]);
      await recordAudit(tx, {
        hotelId,
        entity: 'Folio',
        entityId: folioId,
        action: 'UPDATE',
        before: { itemIds, folioId },
        after: { itemIds, folioId: targetFolioId, target: folioDisplayName(target), targetReservationId: target.reservationId, targetHouseAccountId: target.houseAccountId },
      });
      await stage('folio.items.transferred', {
        hotelId,
        fromFolioId: folioId,
        toFolioId: targetFolioId,
        reservationIds: [...new Set([source.reservationId, target.reservationId].filter(Boolean))],
        itemIds,
      });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getFolio(hotelId, folioId);
}

/**
 * Kalemleri kaynaktan hedefe taşır (kilitler çağıranda). Hepsi kaynakta olmalı
 * ve taşınabilir olmalı.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ hotelId: string, source: { id: string }, itemIds: string[], targetId: string, actor: string }} input
 */
async function moveItems(tx, { hotelId, source, itemIds, targetId, actor }) {
  if (itemIds.length === 0) return;
  const items = await tx.folioItem.findMany({
    where: { id: { in: itemIds }, folioId: source.id, hotelId },
    select: { id: true, source: true, voidedAt: true, voidRequestedAt: true, description: true },
  });
  if (items.length !== itemIds.length) {
    throw new ConflictError('Seçilen kalemlerden bazıları artık bu folyoda değil; ekranı yenileyip tekrar seçin.', 'ITEMS_CHANGED');
  }
  for (const item of items) {
    const blocked = folioItemActionError({ ...item, voidPending: Boolean(item.voidRequestedAt) }, 'transfer');
    if (blocked) throw new ConflictError(`${item.description}: ${blocked}`, 'ITEM_RULE');
  }
  await tx.folioItem.updateMany({
    where: { id: { in: itemIds }, folioId: source.id, hotelId },
    data: { folioId: targetId, transferredFromFolioId: source.id, transferredAt: new Date(), transferredBy: actor },
  });
}

/** Kalemleri taşır, çağıranın transaction'ında (apart'ın aylık döngüsü, modül 64: sonraki ayın kalemleri yeni folyoya). */
export const moveFolioItemsLocked = (tx, input) => moveItems(tx, input);

/**
 * Folyonun sahibine yeni pencere (bölme, kalem bölme, ara hesap). Çağıran sahibi kilitlemiş olmalı.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ hotelId: string, source: any, payerName?: string | null }} input `source`: aynı sahibin bir folyosu
 */
export async function openSiblingFolio(tx, stage, { hotelId, source, payerName = null }) {
  if (source.houseAccountId) return createAccountFolio(tx, stage, { hotelId, accountId: source.houseAccountId, payerName });
  const stay = await readStayForPosting(tx, hotelId, source.reservationId);
  const windows = (await tx.folio.findMany({ where: { hotelId, reservationId: stay.id }, select: { window: true } })).map((row) => row.window);
  if (windows.length >= FOLIO_MAX_WINDOWS) {
    throw new ConflictError(`Bir konaklamanın en fazla ${FOLIO_MAX_WINDOWS} folyosu olabilir.`, 'FOLIO_LIMIT');
  }
  return createStayFolio(tx, stage, { hotelId, stay: { ...stay, currency: source.currency }, windows, payerName });
}

/**
 * Böl: aynı konaklamada (ya da müşteri hesabında) yeni folyo açar, seçilen kalemleri ona
 * taşır; istenirse sonraki sistem kalemlerini (ör. oda ücreti) yeni folyoya
 * yönlendirir. Grup ana hesabında yönlendirme bütün odalar için değişir.
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ itemIds: string[], payerName: string | null, routeTypes: string[] }} input
 * @returns {Promise<{ folioId: string }>}
 */
export async function splitFolio(hotelId, folioId, { itemIds, payerName, routeTypes }) {
  const actor = currentActor();
  const seed = await folioOwnerOf(hotelId, folioId);
  try {
    const created = await writeWithEvents(async (tx, stage) => {
      await lockFolioOwner(tx, hotelId, seed);
      await lockFolios(tx, hotelId, [folioId]);
      const source = await findFolio(hotelId, folioId, tx);
      assertFolio(source, 'split');
      assertAccountPostable(source);
      if (routeTypes.length && source.houseAccountId && source.houseAccount.kind !== 'GROUP') {
        throw new ValidationError('Yönlendirme yalnızca konaklamada ve grup ana hesabında olur', { field: 'routeTypes' });
      }
      const folio = await openSiblingFolio(tx, stage, { hotelId, source, payerName });
      await moveItems(tx, { hotelId, source, itemIds, targetId: folio.id, actor });
      /** @type {string[]} yönlendirmesi değişen konaklamalar */
      let routed = [];
      if (routeTypes.length && source.houseAccountId) {
        // Grup hesabı: odaların bu tiplerdeki yönlendirmesi hesabın yeni folyosuna geçer.
        const where = { hotelId, type: { in: routeTypes }, folio: { houseAccountId: source.houseAccountId } };
        routed = (await tx.folioRoute.findMany({ where, distinct: ['reservationId'], select: { reservationId: true } })).map((row) => row.reservationId);
        await tx.folioRoute.updateMany({ where, data: { folioId: folio.id, createdBy: actor } });
      } else if (routeTypes.length) {
        for (const type of routeTypes) {
          await tx.folioRoute.upsert({
            where: { reservationId_type: { reservationId: source.reservationId, type } },
            create: { hotelId, reservationId: source.reservationId, type, folioId: folio.id, createdBy: actor },
            update: { folioId: folio.id, createdBy: actor },
          });
        }
        routed = [source.reservationId];
      }
      await refreshFolioTotals(tx, [folioId, folio.id]);
      await recordAudit(tx, {
        hotelId,
        entity: 'Folio',
        entityId: folio.id,
        action: 'CREATE',
        after: { window: folio.window, payerName, splitFrom: folioId, itemIds, routeTypes },
      });
      await stage('folio.split', { hotelId, folioId, ...folioOwnerIds(source), newFolioId: folio.id, itemIds });
      for (const reservationId of routed) await stage('folio.routes.changed', { hotelId, reservationId });
      return folio.id;
    });
    return { folioId: created };
  } catch (error) {
    rethrowPrismaError(error);
  }
}

/**
 * Birleştir (grup hesabı): kaynak folyoların bütün kalem ve ödemeleri bu
 * folyoya taşınır, kaynaklar "birleştirildi" olur. Kaynağın konaklamasında o
 * folyoya düşen sistem kalemleri (oda ücreti vb.) bundan sonra buraya düşer.
 *
 * @param {string} hotelId
 * @param {string} targetId
 * @param {{ sourceFolioIds: string[] }} input
 */
export async function mergeFolios(hotelId, targetId, { sourceFolioIds }) {
  if (sourceFolioIds.includes(targetId)) throw new ValidationError('Folyo kendisiyle birleştirilemez', { field: 'sourceFolioIds' });
  const actor = currentActor();
  const all = [targetId, ...sourceFolioIds];
  try {
    await writeWithEvents(async (tx, stage) => {
      const locked = await lockFolios(tx, hotelId, all);
      if (all.some((id) => !locked.has(id))) throw new NotFoundError('Folyolardan biri bulunamadı; listeyi yenileyin.');
      const folios = await tx.folio.findMany({ where: { id: { in: all }, hotelId }, select: FOLIO_SELECT });
      const target = folios.find((folio) => folio.id === targetId);
      const sources = folios.filter((folio) => folio.id !== targetId);
      assertFolio(target, 'post');
      assertAccountPostable(target);
      for (const source of sources) {
        const blocked = folioActionError(source, 'merge');
        if (blocked) throw new ConflictError(`${folioDisplayName(source)}: ${blocked}`, 'FOLIO_NOT_OPEN');
        if (source.currency !== target.currency) throw new ConflictError('Folyoların para birimi farklı; birleştirilemez.', 'CURRENCY_MISMATCH');
      }

      // Kaynak konaklamalarda, birleşen folyoya düşen tipler hedefe yönlenir
      // (diğer pencerelere düşenler olduğu gibi kalır).
      const otherStays = [...new Set(sources.map((folio) => folio.reservationId))].filter((id) => id && id !== target.reservationId);
      const state = await loadStayFolioState(tx, hotelId, otherStays);
      const sourceIds = new Set(sourceFolioIds);
      const now = new Date();

      await tx.$executeRaw`
        UPDATE "FolioItem"
        SET "transferredFromFolioId" = "folioId", "folioId" = ${targetId}, "transferredAt" = ${SQL_NOW},
            "transferredBy" = ${actor}, "updatedAt" = ${SQL_NOW}
        WHERE "folioId" = ANY(${sourceFolioIds}::text[]) AND "hotelId" = ${hotelId}`;
      await tx.payment.updateMany({ where: { folioId: { in: sourceFolioIds }, hotelId }, data: { folioId: targetId } });
      await tx.folioRoute.updateMany({ where: { folioId: { in: sourceFolioIds }, hotelId }, data: { folioId: targetId } });
      for (const reservationId of otherStays) {
        const entry = state.get(reservationId);
        for (const type of FOLIO_ROUTABLE_TYPES) {
          const resolved = resolvePostingFolio({ type, routes: entry.routes, stayFolios: entry.folios });
          if (!resolved || !sourceIds.has(resolved.folioId)) continue;
          await tx.folioRoute.upsert({
            where: { reservationId_type: { reservationId, type } },
            create: { hotelId, reservationId, type, folioId: targetId, createdBy: actor },
            update: { folioId: targetId, createdBy: actor },
          });
        }
      }
      await tx.folio.updateMany({
        where: { id: { in: sourceFolioIds }, hotelId },
        data: { status: 'TRANSFERRED', mergedIntoId: targetId, mergedAt: now, mergedBy: actor },
      });
      await refreshFolioTotals(tx, all);

      for (const source of sources) {
        await recordAudit(tx, {
          hotelId,
          entity: 'Folio',
          entityId: source.id,
          action: 'UPDATE',
          before: folioAudit(source),
          after: { ...folioAudit(source), status: 'TRANSFERRED', mergedIntoId: targetId, balance: '0.00' },
        });
      }
      const reservationIds = [...new Set(sources.map((folio) => folio.reservationId).filter(Boolean))];
      await stage('folio.merged', { hotelId, folioId: targetId, ...folioOwnerIds(target), sourceFolioIds, reservationIds });
      for (const reservationId of otherStays) await stage('folio.routes.changed', { hotelId, reservationId });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getFolio(hotelId, targetId);
}

/**
 * Konaklamanın yönlendirmesi: tip → folyo (`null` kaldırır). Hedef açık
 * olmalı; başka konaklamanın folyosu da olabilir (grup hesabı).
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ routes: Array<{ type: string, folioId: string | null }> }} input
 */
export async function setRoutes(hotelId, reservationId, { routes }) {
  const actor = currentActor();
  try {
    await writeWithEvents(async (tx, stage) => {
      if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
      const stay = await readStayForPosting(tx, hotelId, reservationId);
      const targetIds = [...new Set(routes.map((route) => route.folioId).filter(Boolean))];
      const targets = await tx.folio.findMany({ where: { id: { in: targetIds }, hotelId }, select: { id: true, status: true, currency: true, window: true, payerName: true, houseAccount: { select: { isActive: true } } } });
      const byId = new Map(targets.map((folio) => [folio.id, folio]));
      for (const id of targetIds) {
        const folio = byId.get(id);
        if (!folio) throw new NotFoundError('Yönlendirilen folyo bulunamadı');
        if (folio.status !== 'OPEN') throw new ConflictError(`${folioDisplayName(folio)} açık değil; kapalı folyoya yönlendirilemez.`, 'FOLIO_NOT_OPEN');
        if (folio.currency !== stay.currency) throw new ConflictError('Para birimi farklı folyoya yönlendirilemez.', 'CURRENCY_MISMATCH');
        assertAccountPostable(folio);
      }
      const before = await tx.folioRoute.findMany({ where: { hotelId, reservationId }, select: { type: true, folioId: true } });
      for (const route of routes) {
        if (!route.folioId) {
          await tx.folioRoute.deleteMany({ where: { hotelId, reservationId, type: route.type } });
          continue;
        }
        await tx.folioRoute.upsert({
          where: { reservationId_type: { reservationId, type: route.type } },
          create: { hotelId, reservationId, type: route.type, folioId: route.folioId, createdBy: actor },
          update: { folioId: route.folioId, createdBy: actor },
        });
      }
      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: reservationId,
        action: 'UPDATE',
        before: { folioRoutes: before },
        after: { folioRoutes: routes },
      });
      await stage('folio.routes.changed', { hotelId, reservationId });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getStayFolios(hotelId, reservationId);
}

/* ══════════════════ Personel: aç, kapat, yeniden aç ══════════════════ */

/**
 * Konaklamaya folyo aç (hiç açık folyosu yoksa: gelmeden önce depozito için,
 * aktör kapalıyken girişte). Açık folyosu varsa yeni pencere bölmeyle açılır.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ payerName?: string | null }} input
 */
export async function openFolio(hotelId, reservationId, { payerName = null }) {
  try {
    await writeWithEvents(async (tx, stage) => {
      if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
      const stay = await readStayForPosting(tx, hotelId, reservationId);
      const folios = await tx.folio.findMany({ where: { hotelId, reservationId }, select: { window: true, status: true } });
      if (folios.some((folio) => folio.status === 'OPEN')) {
        throw new ConflictError('Konaklamanın açık folyosu var; yeni folyo için bölmeyi kullanın.', 'FOLIO_EXISTS');
      }
      if (folios.length >= FOLIO_MAX_WINDOWS) throw new ConflictError(`Bir konaklamanın en fazla ${FOLIO_MAX_WINDOWS} folyosu olabilir.`, 'FOLIO_LIMIT');
      const folio = await createStayFolio(tx, stage, { hotelId, stay, windows: folios.map((row) => row.window), payerName });
      await recordAudit(tx, { hotelId, entity: 'Folio', entityId: folio.id, action: 'CREATE', after: { window: folio.window, payerName } });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getStayFolios(hotelId, reservationId);
}

/**
 * Ödeyen adını düzelt.
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ payerName: string | null }} input
 */
export async function updateFolio(hotelId, folioId, { payerName }) {
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockFolios(tx, hotelId, [folioId])).has(folioId)) throw new NotFoundError('Folyo bulunamadı');
    const folio = await findFolio(hotelId, folioId, tx);
    if (folio.status === 'TRANSFERRED') throw new ConflictError('Birleştirilmiş folyo düzenlenemez.', 'FOLIO_NOT_OPEN');
    await tx.folio.update({ where: { id: folioId }, data: { payerName } });
    await recordAudit(tx, { hotelId, entity: 'Folio', entityId: folioId, action: 'UPDATE', before: folioAudit(folio), after: { ...folioAudit(folio), payerName } });
    await stage('folio.updated', { hotelId, folioId, ...folioOwnerIds(folio) });
  });
  return getFolio(hotelId, folioId);
}

/**
 * Folyoyu kapat (bakiye sıfır, bekleyen iptal yok, içerideki misafirin son açık
 * folyosu değil). Bu folyoya yönlenen tipler serbest kalır (konaklamalarının
 * ilk açık folyosuna düşer).
 *
 * `openNext` (ara hesap): misafir kalmaya devam ederken bugüne kadarki hesabını kapatıp faturasını alır. Başka açık
 * folyosu yoksa önce yenisi açılır; sonraki harcamalar oraya düşer, kapanan folyodakiler ikinci kez faturalanmaz.
 * Grup hesabında odaların yönlendirmesi de yeni folyoya geçer (yoksa oda ücretleri misafire dönerdi).
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ openNext?: boolean }} [options]
 */
export async function closeFolio(hotelId, folioId, { openNext = false } = {}) {
  const seed = await folioOwnerOf(hotelId, folioId);
  await writeWithEvents(async (tx, stage) => {
    await lockFolioOwner(tx, hotelId, seed);
    await lockFolios(tx, hotelId, [folioId]);
    if (openNext) {
      const source = await findFolio(hotelId, folioId, tx);
      assertFolio(source, 'split');
      const sibling = await tx.folio.findFirst({
        where: { hotelId, ...folioOwnerIds(source), status: 'OPEN', payerAgencyId: null, id: { not: folioId } },
        orderBy: { window: 'asc' },
        select: { id: true },
      });
      const next = sibling ?? (await openSiblingFolio(tx, stage, { hotelId, source }));
      if (source.houseAccountId) await tx.folioRoute.updateMany({ where: { hotelId, folioId }, data: { folioId: next.id } });
    }
    await closeLocked(tx, stage, { hotelId, folioId, actorLabel: currentActor() });
  });
  return getFolio(hotelId, folioId);
}

/**
 * Kilitli folyoyu kapatır (kurallar denetlenir).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, folioId: string, actorLabel: string }} input
 */
async function closeLocked(tx, stage, { hotelId, folioId, actorLabel }) {
  const totals = (await refreshFolioTotals(tx, [folioId])).get(folioId);
  const folio = await findFolio(hotelId, folioId, tx);
  const [stay, openSiblings, activeRoutes, pendingVoids, paymentVoids, pendingPayments] = await Promise.all([
    folio.reservationId ? tx.reservation.findFirst({ where: { id: folio.reservationId, hotelId }, select: { status: true } }) : null,
    tx.folio.count({ where: { hotelId, ...folioOwnerIds(folio), status: 'OPEN', id: { not: folioId } } }),
    folio.houseAccountId ? liveRoutedStays(tx, hotelId, [folioId]) : 0,
    tx.folioItem.count({ where: { hotelId, folioId, voidRequestedAt: { not: null } } }),
    tx.payment.count({ where: { hotelId, folioId, voidRequestedAt: { not: null } } }),
    tx.payment.count({ where: { hotelId, folioId, status: 'PENDING' } }),
  ]);
  assertFolio(folio, 'close', {
    balanceZero: balanceIsZero(totals?.balance ?? money(folio.balance)),
    pendingVoids: pendingVoids + paymentVoids,
    pendingPayments,
    lastOpenOfInHouseStay: stay?.status === 'CHECKED_IN' && openSiblings === 0,
    activeRoutes,
  });
  const routed = await tx.folioRoute.findMany({ where: { hotelId, folioId }, select: { reservationId: true } });
  await tx.folioRoute.deleteMany({ where: { hotelId, folioId } });
  await tx.folio.update({ where: { id: folioId }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: actorLabel } });
  await recordAudit(tx, {
    hotelId,
    entity: 'Folio',
    entityId: folioId,
    action: 'UPDATE',
    before: folioAudit(folio),
    after: { ...folioAudit(folio), status: 'CLOSED' },
  });
  await stage('folio.closed', {
    hotelId,
    folioId,
    ...folioOwnerIds(folio),
    chargesTotal: totals?.chargesTotal ?? money(folio.chargesTotal),
    currency: folio.currency,
  });
  for (const reservationId of new Set(routed.map((route) => route.reservationId))) {
    await stage('folio.routes.changed', { hotelId, reservationId });
  }
}

/**
 * Kilitli folyoyu kapatır (çağıranın transaction'ında; rezervasyon ve folyo kilitli olmalı). Apart'ın aylık döngüsü (modül 64)
 * kullanır: kurallar personelin kapatmasıyla aynı (bakiye sıfır, bekleyen iş yok, içerideki misafirin son açık folyosu değil).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {Function} stage @param {{ hotelId: string, folioId: string, actorLabel: string }} input
 */
export const closeFolioLocked = (tx, stage, input) => closeLocked(tx, stage, input);

/** Konaklaması bitmiş sayılan durumlar: folyo ödemeyle sıfırlanınca kendiliğinden kapanır. */
const ENDED_STAY_STATUSES = Object.freeze(['CHECKED_OUT', 'CANCELLED', 'NO_SHOW']);

/**
 * Ödemeden sonra (folyo aktörü, modül 17): konaklaması bitmiş (çıkmış, iptal,
 * gelmedi) misafirin folyosu bakiyesi sıfırlandıysa kapanır (`folio.closed` →
 * fatura). Kapatma kuralları aynı (`closeLocked`): bekleyen iptal ya da onay
 * bekleyen ödeme varsa kapanmaz. İçerideki misafirin folyosuna dokunulmaz.
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @returns {Promise<{ closed: boolean, reason?: string, balance?: string }>}
 */
export async function closeFolioIfSettled(hotelId, folioId) {
  const seed = await prisma.folio.findFirst({ where: { id: folioId, hotelId }, select: { reservationId: true } });
  if (!seed) return { closed: false, reason: 'Folyo bulunamadı' };
  if (!seed.reservationId) return { closed: false, reason: 'Müşteri hesabının folyosunu personel kapatır' };
  return writeWithEvents(async (tx, stage) => {
    await lockReservations(tx, hotelId, [seed.reservationId]);
    await lockFolios(tx, hotelId, [folioId]);
    const folio = await findFolio(hotelId, folioId, tx);
    if (folio.status !== 'OPEN') return { closed: false, reason: 'Folyo açık değil' };
    const stay = await tx.reservation.findFirst({ where: { id: folio.reservationId, hotelId }, select: { status: true } });
    if (!ENDED_STAY_STATUSES.includes(stay?.status ?? '')) return { closed: false, reason: 'Konaklama sürüyor; folyo açık kalır' };
    const totals = (await refreshFolioTotals(tx, [folioId])).get(folioId);
    const balance = totals?.balance ?? money(folio.balance);
    if (!balanceIsZero(balance)) return { closed: false, reason: 'Bakiye sıfır değil', balance };
    const [itemVoids, paymentVoids, pendingPayments] = await Promise.all([
      tx.folioItem.count({ where: { hotelId, folioId, voidRequestedAt: { not: null } } }),
      tx.payment.count({ where: { hotelId, folioId, voidRequestedAt: { not: null } } }),
      tx.payment.count({ where: { hotelId, folioId, status: 'PENDING' } }),
    ]);
    if (itemVoids + paymentVoids + pendingPayments > 0) return { closed: false, reason: 'Folyoda onay bekleyen iş var' };
    await closeLocked(tx, stage, { hotelId, folioId, actorLabel: currentActor() });
    return { closed: true };
  });
}

/**
 * Kapanmış folyoyu yeniden aç (yetkiliyle, gerekçeli): geç gelen harcama,
 * yanlış kapanış. Faturası kesilmiş folyo açılmaz (önce fatura iptal edilir; `releaseFolioInvoices`).
 *
 * @param {string} hotelId
 * @param {string} folioId
 * @param {{ reason: string }} input
 */
export async function reopenFolio(hotelId, folioId, { reason }) {
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockFolios(tx, hotelId, [folioId])).has(folioId)) throw new NotFoundError('Folyo bulunamadı');
    const folio = await findFolio(hotelId, folioId, tx);
    assertFolio(folio, 'reopen');
    assertAccountPostable(folio);
    await reopenLocked(tx, stage, { hotelId, folio, reason });
  });
  return getFolio(hotelId, folioId);
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, folio: any, reason: string }} input
 */
async function reopenLocked(tx, stage, { hotelId, folio, reason }) {
  // Faturalı folyo açılmaz; taslağı silinir (modül 16 / 49). Bütün yeniden açma yolları buradan geçer.
  await releaseFolioInvoices(tx, stage, { hotelId, folioIds: [folio.id] });
  await tx.folio.update({ where: { id: folio.id }, data: { status: 'OPEN', closedAt: null, closedBy: null } });
  await recordAudit(tx, {
    hotelId,
    entity: 'Folio',
    entityId: folio.id,
    action: 'UPDATE',
    before: folioAudit(folio),
    after: { ...folioAudit(folio), status: 'OPEN', reason },
  });
  await stage('folio.reopened', { hotelId, folioId: folio.id, ...folioOwnerIds(folio), reason });
}

/* ══════════════════ Oda ücretleri ══════════════════ */

/**
 * Konaklamanın eksik oda ücretlerini işler (personelin düğmesi; aktör kapalıyken
 * gece çalışmasının tek konaklamalık karşılığı). İçerideyse dün geceye kadar,
 * çıkmışsa bütün geceler.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 */
export async function postStayRoomCharges(hotelId, reservationId) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const result = await writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
    const stay = await readStayForPosting(tx, hotelId, reservationId);
    if (!['CHECKED_IN', 'CHECKED_OUT'].includes(stay.status)) {
      throw new ConflictError('Oda ücreti yalnızca girişi yapılmış konaklamaya işlenir.', 'INVALID_STATUS');
    }
    const throughNight = stay.status === 'CHECKED_IN' ? toIsoDay(addDays(dayStart(today), -1)) : null;
    return postRoomCharges(tx, stage, { hotelId, stays: [stay], throughNight, taxes, servicesThrough: throughNight ?? today });
  });
  return { items: result.items.length, total: linesTotal(result.items) };
}

/**
 * Peşin oda ücreti (paket B): içerideki misafir kalacağı gecelerin parasını şimdiden ödeyip faturasını istiyorsa
 * o geceler bugünden folyoya işlenir. Kalem kendi gecesinde durur (gelir o günün geliridir) ve gece çalışması onu
 * ikinci kez işlemez. Misafir erken ayrılırsa fazlası çıkışta kendiliğinden düşer.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ throughNight: string }} input
 */
export async function postAdvanceRoomCharges(hotelId, reservationId, { throughNight }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const result = await writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
    const stay = await tx.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, guestId: true, currency: true, status: true, checkOut: true } });
    if (stay.status !== 'CHECKED_IN') throw new ConflictError('Peşin oda ücreti yalnızca içerideki misafire işlenir.', 'INVALID_STATUS');
    const lastNight = toIsoDay(addDays(dayStart(toIsoDay(stay.checkOut)), -1));
    if (throughNight < today || throughNight > lastNight) {
      throw new ValidationError(`Bugün ile son gece (${dotted(lastNight)}) arasında bir gece seçin`, { field: 'throughNight' });
    }
    return postRoomCharges(tx, stage, { hotelId, stays: [stay], throughNight, taxes, servicesThrough: null });
  });
  return { items: result.items.length, total: linesTotal(result.items) };
}

/**
 * Gecenin oda ücretleri: içerideki bütün konaklamaların o geceye kadar (dahil)
 * eksik geceleri işlenir. Konaklamalar parça parça (ayrı transaction'larda)
 * işlenir; yarıda kesilen çalışma tekrarlanınca kalan yerden devam eder
 * (işlenmiş gece yeniden işlenmez). Sonunda çalışma kaydı tamamlanır ve tek
 * özet olay yayınlanır (2500 oda için 2500 socket haberi yerine).
 *
 * @param {string} hotelId
 * @param {{ night?: string }} [options] verilmezse dün gece (otelin iş gününe göre)
 */
export async function runRoomCharges(hotelId, { night, allowCurrent = false } = {}) {
  const taxes = await getActiveTaxes(hotelId);
  const today = await businessDay(hotelId);
  const throughNight = night ?? toIsoDay(addDays(dayStart(today), -1));
  // Gece kapanışı (modül 18) o anki gecenin "bittiğini" bildirir: `allowCurrent`
  // ile iş gününün gecesi de işlenir (yalnız gelecek gece engellenir).
  const ceiling = allowCurrent ? toIsoDay(addDays(dayStart(today), 1)) : today;
  if (throughNight >= ceiling) throw new ValidationError('Henüz bitmemiş gecenin oda ücreti işlenmez.', { field: 'night' });
  const nextDay = addDays(dayStart(throughNight), 1);
  const totals = { stays: 0, items: 0, total: toDecimal(0) };

  let cursor = null;
  for (;;) {
    const batch = await prisma.reservation.findMany({
      where: { hotelId, status: 'CHECKED_IN', checkIn: { lt: nextDay }, ...(cursor ? { id: { gt: cursor } } : {}) },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: ROOM_CHARGE_CHUNK_SIZE,
    });
    if (batch.length === 0) break;
    cursor = batch.at(-1).id;
    const ids = batch.map((row) => row.id);
    const result = await writeWithEvents(async (tx, stage) => {
      await lockReservations(tx, hotelId, ids);
      const stays = await tx.reservation.findMany({
        where: { id: { in: ids }, hotelId, status: 'CHECKED_IN' },
        select: { id: true, guestId: true, currency: true },
      });
      return postRoomCharges(tx, stage, { hotelId, stays, throughNight, taxes, announce: false, servicesThrough: throughNight });
    });
    totals.stays += result.stays;
    totals.items += result.items.length;
    totals.total = totals.total.plus(linesTotal(result.items));
  }

  const actor = currentActor();
  const summary = { night: throughNight, stays: totals.stays, items: totals.items, total: toMoneyString(totals.total) };
  await writeWithEvents(async (tx, stage) => {
    const run = await tx.roomChargeRun.upsert({
      where: { hotelId_night: { hotelId, night: dayStart(throughNight) } },
      create: { hotelId, night: dayStart(throughNight), completedAt: new Date(), completedBy: actor, stays: totals.stays, items: totals.items, total: summary.total },
      update: { completedAt: new Date(), completedBy: actor, stays: totals.stays, items: totals.items, total: summary.total },
      select: { id: true },
    });
    await recordAudit(tx, { hotelId, entity: 'RoomChargeRun', entityId: run.id, action: 'UPDATE', after: summary });
    await stage('folio.room_charges.posted', { hotelId, ...summary });
  });
  return summary;
}

/**
 * Zamanlayıcı: her otelde gün dönünce (iş günü ilerleyince) dünün gecesi için
 * bir kez çalışma kaydı açar ve folyo aktörüne haber verir. Kayıt tekil
 * (`hotelId`, `night`): sunucu yeniden başlasa da haber ikinci kez çıkmaz.
 * Aktör kapalıysa iş "oda ücretleri işlenecek" manuel görevine düşer.
 *
 * @param {Date} [now]
 * @returns {Promise<number>} açılan çalışma sayısı
 */
export async function scheduleDueRoomCharges(now = new Date()) {
  const hotels = await prismaUnfiltered.hotel.findMany({ where: { deletedAt: null }, select: { id: true } });
  let opened = 0;
  for (const hotel of hotels) {
    const night = toIsoDay(addDays(await getBusinessDate(hotel.id, now), -1));
    const inserted = await writeWithEvents(async (tx, stage) => {
      const rows = await tx.$queryRaw`
        INSERT INTO "RoomChargeRun" ("id", "hotelId", "night", "dueAt", "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${hotel.id}, ${night}::date, ${SQL_NOW}, ${SQL_NOW}, ${SQL_NOW})
        ON CONFLICT ("hotelId", "night") DO NOTHING
        RETURNING "id"`;
      if (rows.length > 0) await stage('folio.room_charges.due', { hotelId: hotel.id, night });
      return rows.length;
    });
    opened += inserted;
  }
  return opened;
}

/* ══════════════════ Çıkış (modül 6'nın bakiye sorusu) ══════════════════ */

/**
 * Çıkışta henüz folyoya işlenmemiş ama işlenecek tutarlar: kalan oda geceleri
 * (uzlaştırmayla), günü gelmiş planlı hizmetler ve geç çıkış ücreti — vergileriyle. Yönlendirmeyle başka
 * konaklamanın folyosuna düşecek olanlar (`elsewhere`) ve acentenin penceresine
 * düşecek oda geceleri (`agency`) misafirin borcuna yazılmaz. Yazmaz; çıkış transaction'ında da önizlemede de çalışır.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client
 * @param {string} hotelId
 * @param {{ id: string }} stay
 * @param {{ keptNights: Array<{ date: string, amount: string }>, lateFee: string | null }} input
 * @returns {Promise<{ own: Array<{ source: string, label: string, total: string }>, elsewhere: Array<{ source: string, label: string, total: string, folio: object }>, agency: Array<{ source: string, label: string, total: string }>, ownTotal: string, agencyTotal: string }>}
 */
export async function pendingStayCharges(client, hotelId, stay, { keptNights, lateFee }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const specs = await planStayRoomSpecs(client, hotelId, [stay.id], { throughNight: null, nightsOverride: new Map([[stay.id, keptNights]]) });
  specs.push(...(await planServiceSpecs(client, hotelId, [stay.id], { through: today })));
  if (lateFee && (await activeFeeItems(client, hotelId, stay.id, ['LATE_CHECK_OUT'])).length === 0) {
    specs.push({ ...feeSpec(stay.id, 'LATE_CHECK_OUT', lateFee, 'ROOM', null), serviceDate: toIsoDay(new Date()) });
  }
  if (specs.length === 0) return { own: [], elsewhere: [], agency: [], ownTotal: '0.00', agencyTotal: '0.00' };

  const state = (await loadStayFolioState(client, hotelId, [stay.id])).get(stay.id);
  // Acentenin penceresi oda gecesi yazılırken açılacaksa (giriş işi gecikmiş) geceler yine acentenindir.
  const agencyPending = await awaitsAgencyFolio(client, hotelId, stay.id);
  const agencyFolioIds = new Set(state.folios.filter((folio) => folio.payerAgencyId).map((folio) => folio.id));
  const ownIds = new Set(state.folios.map((folio) => folio.id));
  const externalIds = [...new Set(state.routes.map((route) => route.folio.id).filter((id) => !ownIds.has(id)))];
  const externals = externalIds.length
    ? await client.folio.findMany({ where: { id: { in: externalIds }, hotelId }, select: FOLIO_REF_SELECT })
    : [];
  const externalById = new Map(externals.map((folio) => [folio.id, folioRef(folio)]));

  const own = [];
  const elsewhere = [];
  const agency = [];
  for (const spec of specs) {
    const line = chargeLine({ amount: spec.amount, quantity: spec.quantity, taxCategory: spec.taxCategory, taxes });
    const target = targetOf(spec, state);
    const external = target?.external ? externalById.get(target.folioId) : null;
    const entry = { source: spec.source, label: spec.description, total: line.total };
    if (external) elsewhere.push({ ...entry, folio: external });
    else if (agencyFolioIds.has(target?.folioId) || (agencyPending && spec.source === 'ROOM_NIGHT')) agency.push(entry);
    else own.push(entry);
  }
  return { own, elsewhere, agency, ownTotal: linesTotal(own), agencyTotal: linesTotal(agency) };
}

/**
 * Tek seferlik ücret kalemi (erken giriş, geç çıkış, iptal, gelmedi).
 * @param {string} reservationId
 * @param {'EARLY_CHECK_IN' | 'LATE_CHECK_OUT' | 'CANCELLATION' | 'NO_SHOW'} source
 * @param {string} amount
 * @param {string} taxCategory
 * @param {string | null} eventId
 * @returns {import('./posting.js').PostingSpec}
 */
function feeSpec(reservationId, source, amount, taxCategory, eventId) {
  return {
    reservationId,
    type: taxCategory === 'ROOM' ? 'ROOM' : 'OTHER',
    routeType: taxCategory === 'ROOM' ? 'ROOM' : 'OTHER',
    taxCategory,
    description: FEE_DESCRIPTIONS[source],
    amount: money(amount),
    quantity: 1,
    serviceDate: '',
    source,
    sourceKey: eventId ? `evt:${eventId}` : null,
  };
}

/* ══════════════════ Aktör işleri (billing-worker) ══════════════════ */

/**
 * Misafir girdi: folyo açılır (yoksa), erken giriş ücreti işlenir (konaklamada
 * etkin erken giriş ücreti yoksa — giriş geri alınıp yeniden yapıldıysa ikinci
 * ücret çıkmaz). Oda ücretini acente ödüyorsa acentenin penceresi de açılır.
 * Giriş bu arada geri alındıysa bir şey yapılmaz.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ earlyCheckInFee: string | null, eventId: string }} input
 */
export async function openStayOnCheckIn(hotelId, reservationId, { earlyCheckInFee, eventId }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  return writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
    const stay = await readStayForPosting(tx, hotelId, reservationId);
    if (stay.status !== 'CHECKED_IN') return { skipped: 'Konaklama içeride değil (giriş geri alınmış)' };

    const state = (await loadStayFolioState(tx, hotelId, [stay.id])).get(stay.id);
    let opened = false;
    if (!state.folios.some((folio) => folio.status === 'OPEN')) {
      await createStayFolio(tx, stage, { hotelId, stay, windows: state.folios.map((folio) => folio.window) });
      opened = true;
    }
    const released = await alignAgencyFolio(tx, { hotelId, reservationId: stay.id });
    if (released) {
      await lockFolios(tx, hotelId, [released]);
      await closeLocked(tx, stage, { hotelId, folioId: released, actorLabel: currentActor() });
    }
    await ensureAgencyFolios(tx, stage, { hotelId, reservationIds: [stay.id] });
    let feePosted = null;
    if (earlyCheckInFee && (await activeFeeItems(tx, hotelId, stay.id, ['EARLY_CHECK_IN'])).length === 0) {
      const { items } = await postSpecs(tx, stage, {
        hotelId,
        specs: [{ ...feeSpec(stay.id, 'EARLY_CHECK_IN', earlyCheckInFee, 'ROOM', eventId), serviceDate: today }],
        stays: new Map([[stay.id, stay]]),
        taxes,
      });
      feePosted = items[0]?.total ?? null;
    }
    return { opened, feePosted };
  });
}

/**
 * Misafir çıktı: kalan oda geceleri ve geç çıkış ücreti işlenir, bakiyesi
 * sıfır olan folyolar kapanır (`folio.closed` → fatura). Bakiye kalan folyo
 * açık kalır; çıkış bakiyeyle yapılmadıysa (beklenmedik fark) folyo
 * yetkilisinin ziline uyarı düşer. Acentenin penceresi ardından kendi işleminde
 * acentenin carisine geçer (`settleAgencyFolio`): cari sorunu misafirin
 * folyosunun kapanmasını engellemez.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ lateCheckOutFee: string | null, openBalance: string | null, eventId: string }} input
 */
export async function settleStayOnCheckOut(hotelId, reservationId, { lateCheckOutFee, openBalance, eventId }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const outcome = await writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
    const stay = await readStayForPosting(tx, hotelId, reservationId);
    if (stay.status !== 'CHECKED_OUT') return { skipped: 'Konaklama çıkmış değil (çıkış geri alınmış)' };

    const rooms = await postRoomCharges(tx, stage, { hotelId, stays: [stay], throughNight: null, taxes, servicesThrough: today });
    let feePosted = null;
    if (lateCheckOutFee && (await activeFeeItems(tx, hotelId, stay.id, ['LATE_CHECK_OUT'])).length === 0) {
      const { items } = await postSpecs(tx, stage, {
        hotelId,
        specs: [{ ...feeSpec(stay.id, 'LATE_CHECK_OUT', lateCheckOutFee, 'ROOM', eventId), serviceDate: today }],
        stays: new Map([[stay.id, stay]]),
        taxes,
      });
      feePosted = items[0]?.total ?? null;
    }

    const allOpen = await tx.folio.findMany({
      where: { hotelId, reservationId, status: 'OPEN' },
      select: { id: true, window: true, payerName: true, payerAgencyId: true },
      orderBy: { window: 'asc' },
    });
    const agencyFolioId = allOpen.find((folio) => folio.payerAgencyId)?.id ?? null;
    const open = allOpen.filter((folio) => !folio.payerAgencyId);
    const openIds = open.map((folio) => folio.id);
    await lockFolios(tx, hotelId, openIds);
    const totals = await refreshFolioTotals(tx, openIds);
    // Bekleyen kalem / ödeme iptali ya da onay bekleyen ödeme / iade olan folyo kapanmaz.
    const [itemVoids, paymentVoids, pendingPayments] = await Promise.all([
      tx.folioItem.groupBy({
        by: ['folioId'],
        where: { hotelId, folioId: { in: openIds }, voidRequestedAt: { not: null } },
        _count: { _all: true },
      }),
      pendingPaymentVoids(tx, hotelId, openIds),
      pendingPaymentCounts(tx, hotelId, openIds),
    ]);
    const blockedIds = new Set([...itemVoids.map((row) => row.folioId), ...paymentVoids.keys(), ...pendingPayments.keys()]);
    const closed = [];
    const remaining = [];
    for (const folio of open) {
      const balance = totals.get(folio.id)?.balance ?? '0.00';
      if (balanceIsZero(balance) && !blockedIds.has(folio.id)) {
        await closeLocked(tx, stage, { hotelId, folioId: folio.id, actorLabel: currentActor() });
        closed.push(folio.id);
      } else {
        remaining.push({ folioId: folio.id, name: folioDisplayName(folio), balance, blocked: blockedIds.has(folio.id) });
      }
    }
    if (remaining.length > 0 && !openBalance) {
      await raiseStaffAlert(tx, stage, {
        hotelId,
        kind: 'FOLIO_ATTENTION',
        severity: 'WARNING',
        permission: PERMISSIONS.FOLIO_POST,
        title: `${stay.confirmationCode}: çıkıştan sonra folyo kapanmadı`,
        body: remainingFoliosNote(remaining, stay.currency),
        link: `/folyolar/${stay.id}`,
        entityType: 'Reservation',
        entityId: stay.id,
        dedupeKey: `folio-balance:${stay.id}`,
      });
    }
    return { roomItems: rooms.items.length, feePosted, closed: closed.length, open: remaining.length, agencyFolioId };
  });
  const { agencyFolioId, ...settled } = outcome;
  if (!agencyFolioId) return settled;
  const agency = await settleAgencyFolio(hotelId, reservationId, agencyFolioId, { eventId });
  return { ...settled, closed: settled.closed + (agency.closed ? 1 : 0), open: settled.open + (agency.closed ? 0 : 1), agencyTransfer: agency.amount };
}

/**
 * Acentenin penceresi çıkışta: bakiyesi acentenin cari hesabına geçer ("Acente / cari" ödemesi) ve kapanır; fatura
 * taslağı acenteye çıkar. Eksi bakiye (acente peşin ödemiş), onay bekleyen iş ya da kullanım dışı cari varsa pencere açık
 * kalır ve folyo yetkilisinin ziline sebebiyle düşer. Aynı çıkış ikinci kez işlenirse ikinci aktarım olmaz.
 *
 * @param {string} hotelId @param {string} reservationId @param {string} folioId @param {{ eventId: string }} input
 * @returns {Promise<{ closed: boolean, amount: string | null }>}
 */
async function settleAgencyFolio(hotelId, reservationId, folioId, { eventId }) {
  try {
    return await writeWithEvents(async (tx, stage) => {
      await lockReservations(tx, hotelId, [reservationId]);
      await lockFolios(tx, hotelId, [folioId]);
      const folio = await tx.folio.findFirst({
        where: { id: folioId, hotelId },
        select: { status: true, payerAgencyId: true, reservation: { select: { status: true } } },
      });
      if (folio?.status !== 'OPEN' || !folio.payerAgencyId) return { closed: folio?.status === 'CLOSED', amount: null };
      // Çıkış bu arada geri alındı: pencere konaklamayla birlikte açık kalır, sonraki çıkışta aktarılır.
      if (folio.reservation.status !== 'CHECKED_OUT') return { closed: false, amount: null };
      const { balance } = (await refreshFolioTotals(tx, [folioId])).get(folioId);
      if (toDecimal(balance).isNegative()) {
        throw new ConflictError('Acente penceresinde fazla ödeme var; iade ya da cari düzeltmesi gerekiyor.', 'AGENCY_FOLIO_CREDIT');
      }
      let amount = null;
      if (!balanceIsZero(balance)) {
        const account = await ensurePartnerAccount(tx, hotelId, { agencyId: folio.payerAgencyId });
        await transferFolioToLedgerInTx(tx, stage, {
          hotelId,
          folioId,
          ledgerAccountId: account.id,
          amount: balance,
          sourceKey: `agency:${folioId}:${eventId}`,
          note: 'Çıkışta acentenin carisine',
          receivedBy: currentActor(),
        });
        amount = balance;
      }
      await closeLocked(tx, stage, { hotelId, folioId, actorLabel: currentActor() });
      return { closed: true, amount };
    });
  } catch (error) {
    // İş kuralı: pencere açık kalır, personel tamamlar. Altyapı hatası yeniden denenir.
    if (!(error instanceof AppError)) throw error;
    await alertAgencyFolio(hotelId, reservationId, folioId, error.message);
    return { closed: false, amount: null };
  }
}

/** @param {string} hotelId @param {string} reservationId @param {string} folioId @param {string} reason */
async function alertAgencyFolio(hotelId, reservationId, folioId, reason) {
  await writeWithEvents(async (tx, stage) => {
    const folio = await tx.folio.findFirst({
      where: { id: folioId, hotelId },
      select: { payerName: true, balance: true, currency: true, reservation: { select: { confirmationCode: true } } },
    });
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'FOLIO_ATTENTION',
      severity: 'WARNING',
      permission: PERMISSIONS.FOLIO_POST,
      title: `${folio.reservation.confirmationCode}: oda ücreti acentenin carisine geçmedi`,
      body: `${folio.payerName ?? 'Acente'} · bakiye ${money(folio.balance)} ${folio.currency}. ${reason}`,
      link: `/folyolar/${reservationId}`,
      entityType: 'Reservation',
      entityId: reservationId,
      dedupeKey: `folio-agency:${folioId}`,
    });
  });
}

/**
 * Çıkıştan sonra kapanmayan folyoların açıklaması (zil): pencere başına bakiye;
 * toplam sıfırsa pencereler dengesizdir (ör. misafirin ödemesi ana pencereye,
 * şirketin harcaması diğerine düştü) — kalem aktararak düzeltilir.
 *
 * @param {Array<{ name: string, balance: string, blocked: boolean }>} remaining
 * @param {string} currency
 */
function remainingFoliosNote(remaining, currency) {
  const lines = remaining.map((row) => `${row.name}: ${row.balance} ${currency}${row.blocked ? ' (onay bekleyen iş var)' : ''}`);
  const net = remaining.reduce((acc, row) => acc.plus(row.balance), toDecimal(0));
  const hint = remaining.every((row) => balanceIsZero(row.balance))
    ? 'Onay bekleyen iptal / ödeme karara bağlanınca folyoyu kapatın.'
    : net.isZero()
      ? 'Toplam sıfır ama pencereler dengesiz: kalemleri ödemenin düştüğü folyoya aktarın ya da doğru folyoda iade / tahsilat yapın.'
      : 'Tahsilat ya da iade gerekiyor.';
  return `${lines.join('; ')}. ${hint}`;
}

/**
 * Yanlış giriş geri alındı: bu girişin erken giriş ücreti ters kayıtla düşer.
 * Geri almadan sonra yapılan yeni girişin ücretine dokunulmaz (`occurredAt`).
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ reason: string, occurredAt: Date }} input
 */
export async function reverseCheckInFees(hotelId, reservationId, { reason, occurredAt }) {
  const today = await businessDay(hotelId);
  return writeWithEvents(async (tx, stage) => {
    await lockReservations(tx, hotelId, [reservationId]);
    const fees = await activeFeeItems(tx, hotelId, reservationId, ['EARLY_CHECK_IN'], { postedBefore: occurredAt });
    const reversed = await reverseItems(tx, stage, {
      hotelId,
      itemIds: fees.map((fee) => fee.id),
      reason: `Giriş geri alındı: ${reason}`,
      serviceDate: today,
    });
    return { reversed: reversed.length };
  });
}

/**
 * Yanlış çıkış geri alındı: misafir yine içeride. Açık folyosu kalmadıysa ana
 * folyo yeniden açılır; geç çıkış ücreti (geri almadan önce işlenmişse) ters
 * kayıtla düşer. Çıkışta işlenen geceler geçerli kalır (konaklama sürüyor).
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ reason: string, occurredAt: Date }} input
 */
export async function reopenStayOnCheckOutRevert(hotelId, reservationId, { reason, occurredAt }) {
  const today = await businessDay(hotelId);
  return writeWithEvents(async (tx, stage) => {
    await lockReservations(tx, hotelId, [reservationId]);
    const fees = await activeFeeItems(tx, hotelId, reservationId, ['LATE_CHECK_OUT'], { postedBefore: occurredAt });
    const folios = await tx.folio.findMany({ where: { hotelId, reservationId }, select: { id: true, window: true, status: true } });
    const reopenIds = new Set(fees.map((fee) => fee.folioId));
    if (!folios.some((folio) => folio.status === 'OPEN')) {
      const primary = folios.filter((folio) => folio.status === 'CLOSED').sort((a, b) => a.window - b.window)[0];
      if (primary) reopenIds.add(primary.id);
    }
    await lockFolios(tx, hotelId, [...reopenIds]);
    let reopened = 0;
    for (const id of reopenIds) {
      const folio = await findFolio(hotelId, id, tx);
      if (folio.status !== 'CLOSED') continue;
      await reopenLocked(tx, stage, { hotelId, folio, reason: `Çıkış geri alındı: ${reason}` });
      reopened += 1;
    }
    const reversed = await reverseItems(tx, stage, {
      hotelId,
      itemIds: fees.map((fee) => fee.id),
      reason: `Çıkış geri alındı: ${reason}`,
      serviceDate: today,
    });
    return { reopened, reversed: reversed.length };
  });
}

/**
 * İptal / gelmedi ücreti: rezervasyona yazılan ücret folyoya işlenir (folyo
 * yoksa açılır; tahsilat ödeme modülünde). Rezervasyon bu arada geri
 * alındıysa ya da ücret yoksa bir şey yapılmaz.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ kind: 'CANCELLATION' | 'NO_SHOW', eventId: string }} input
 */
export async function postReservationFee(hotelId, reservationId, { kind, eventId }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  return writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Konaklama bulunamadı');
    const stay = await readStayForPosting(tx, hotelId, reservationId);
    const expected = kind === 'CANCELLATION' ? 'CANCELLED' : 'NO_SHOW';
    if (stay.status !== expected) return { skipped: 'Rezervasyonun durumu değişmiş' };
    const fee = money(kind === 'CANCELLATION' ? stay.cancellationFee : stay.noShowFee);
    if (!fee || balanceIsZero(fee)) return { skipped: 'Ücret yok' };
    if ((await activeFeeItems(tx, hotelId, stay.id, [kind])).length > 0) return { skipped: 'Ücret zaten işlenmiş' };
    const { items } = await postSpecs(tx, stage, {
      hotelId,
      specs: [{ ...feeSpec(stay.id, kind, fee, RESERVATION_FEE_TAX_CATEGORY, eventId), serviceDate: today }],
      stays: new Map([[stay.id, stay]]),
      taxes,
    });
    return { posted: items[0]?.total ?? null };
  });
}

/**
 * İptal / gelmedi geri alındı: o ücretler ters kayıtla düşer.
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ occurredAt: Date }} input
 */
export async function reverseReservationFees(hotelId, reservationId, { occurredAt }) {
  const today = await businessDay(hotelId);
  return writeWithEvents(async (tx, stage) => {
    await lockReservations(tx, hotelId, [reservationId]);
    const fees = await activeFeeItems(tx, hotelId, reservationId, ['CANCELLATION', 'NO_SHOW'], { postedBefore: occurredAt });
    if (fees.length === 0) return { reversed: 0 };
    // Ücretin folyosu kapanmışsa (tahsil edilip kapatılmış) önce açılır: geri alınan iptalin ücreti iade edilecek.
    await lockFolios(tx, hotelId, fees.map((fee) => fee.folioId));
    for (const folioId of new Set(fees.map((fee) => fee.folioId))) {
      const folio = await findFolio(hotelId, folioId, tx);
      if (folio.status === 'CLOSED') await reopenLocked(tx, stage, { hotelId, folio, reason: 'Rezervasyon geri alındı' });
    }
    const reversed = await reverseItems(tx, stage, { hotelId, itemIds: fees.map((fee) => fee.id), reason: 'Rezervasyon geri alındı', serviceDate: today });
    return { reversed: reversed.length };
  });
}

/** Harcamaya kapalı odaya da yazılan kaynaklar (tüketim çoktan olmuş); resepsiyon uyarılır. */
const ALREADY_CONSUMED = Object.freeze({ MINIBAR: 'minibar', LAUNDRY: 'çamaşır', PHONE: 'telefon' });

/** Kaynak → folyo kalem türü. Telefon ayrı gelir türü değildir (muhasebe / rapor eşlemesi bozulmasın): "Diğer". */
const EXTERNAL_CHARGE_TYPES = Object.freeze({ FNB_ORDER: 'FNB', MINIBAR: 'MINIBAR', LAUNDRY: 'LAUNDRY', SPA: 'SPA', PHONE: 'OTHER' });

/**
 * Dış kaynaklı harcama (restoran siparişi, minibar tüketimi, teslim edilen
 * çamaşır, spa randevusu / iptal bedeli, santralden konuşma ücreti): konaklama verilmişse ona, yalnızca oda verilmişse o odada
 * içerideki misafire işlenir.
 *
 * **Geç kalem** (modül 19): konaklama açıkça verilmişse ve misafir çıkış
 * yapmışsa harcama, konaklamanın **açık** folyosuna işlenir (çıkıştan sonra
 * odada bulunan minibar, çıkıştan sonra teslim edilen çamaşır). Açık folyosu
 * kalmadıysa (ödenip kapandıysa) yeni folyo açılmaz: iş kuralı hatası —
 * aktör tekrar denemez, iş folyo yetkilisine görev olarak düşer (yeniden açıp
 * işler ya da kayıp yazar). İçeride misafir yoksa (yalnızca oda verilmiş) de
 * aynı. Aynı olay iki kez gelse de kalemler tek yazılır (`evt:<olay>:<sıra>`).
 *
 * Müşteri hesabına yazılan restoran harcaması (paket B) hesabın açık folyosuna düşer; açık folyosu yoksa açılır.
 *
 * @param {string} hotelId
 * @param {{ reservationId: string | null, houseAccountId?: string | null, roomId: string | null, reference: string, items: Array<{ description: string, unitPrice: string, quantity: number, taxCategory?: string }> }} charge
 * @param {{ source: 'FNB_ORDER' | 'MINIBAR' | 'LAUNDRY' | 'SPA' | 'PHONE', eventId: string }} options
 */
export async function postExternalCharge(hotelId, charge, { source, eventId }) {
  const [taxes, today] = await Promise.all([getActiveTaxes(hotelId), businessDay(hotelId)]);
  const type = EXTERNAL_CHARGE_TYPES[source];
  const specsFor = (reservationId) =>
    charge.items.map((item, index) => ({
      reservationId,
      type,
      // Kalem kendi kategorisini taşıyabilir (karışık kategorili adisyon); yoksa kaynağınki.
      taxCategory: item.taxCategory && TAX_APPLIES_TO.includes(item.taxCategory) ? item.taxCategory : type,
      description: `${item.description} (${charge.reference})`.slice(0, 200),
      amount: money(item.unitPrice),
      quantity: item.quantity,
      serviceDate: today,
      source,
      sourceKey: `evt:${eventId}:${index}`,
    }));
  if (charge.houseAccountId) {
    const accountId = charge.houseAccountId;
    return writeWithEvents(async (tx, stage) => {
      await lockHouseAccounts(tx, hotelId, [accountId]);
      const specs = specsFor(null);
      const posted = await tx.folioItem.findFirst({ where: { hotelId, sourceKey: specs[0].sourceKey }, select: { id: true } });
      if (posted) return { reservationId: null, houseAccountId: accountId, items: 0, total: '0.00', late: false };
      const folio = await ensureAccountFolio(tx, stage, { hotelId, accountId });
      const items = await postToFolio(tx, stage, { hotelId, folioId: folio.id, specs, taxes });
      return { reservationId: null, houseAccountId: accountId, items: items.length, total: linesTotal(items), late: false };
    });
  }
  const stayRef = charge.reservationId
    ? await prisma.reservation.findFirst({ where: { id: charge.reservationId, hotelId }, select: { id: true, status: true } })
    : await prisma.reservation.findFirst({ where: { hotelId, roomId: charge.roomId, status: 'CHECKED_IN' }, select: { id: true, status: true }, orderBy: [{ checkedInAt: 'asc' }, { id: 'asc' }] });
  const lateCharge = Boolean(charge.reservationId) && stayRef?.status === 'CHECKED_OUT';
  if (!stayRef || (stayRef.status !== 'CHECKED_IN' && !lateCharge)) {
    throw new ConflictError(
      charge.reservationId ? 'Konaklama içeride değil; harcama folyoya elle işlenmeli.' : 'Odada konaklayan misafir yok; harcama folyoya elle işlenmeli.',
      'NO_STAY',
    );
  }
  return writeWithEvents(async (tx, stage) => {
    await lockReservations(tx, hotelId, [stayRef.id]);
    const stay = await readStayForPosting(tx, hotelId, stayRef.id);
    if (stay.status !== 'CHECKED_IN' && !(lateCharge && stay.status === 'CHECKED_OUT')) {
      throw new ConflictError('Konaklamanın durumu bu sırada değişti; harcama folyoya elle işlenmeli.', 'NO_STAY');
    }
    // Çıkmış misafire yeni folyo açılmaz: geç kalem yalnızca misafirin açık folyosuna (açık kalan acente penceresi sayılmaz).
    if (stay.status === 'CHECKED_OUT' && (await tx.folio.count({ where: { hotelId, reservationId: stay.id, status: 'OPEN', payerAgencyId: null } })) === 0) {
      throw new ConflictError(
        'Misafir çıkış yaptı ve folyosu kapalı; folyoyu yeniden açıp harcamayı elle işleyin ya da kayıp yazın.',
        'FOLIO_CLOSED',
      );
    }
    const { items } = await postSpecs(tx, stage, { hotelId, specs: specsFor(stay.id), stays: new Map([[stay.id, stay]]), taxes });
    if (items.length && ALREADY_CONSUMED[source]) {
      await alertBlockedCharge(tx, stage, { hotelId, reservationId: stay.id, what: ALREADY_CONSUMED[source], amount: linesTotal(items) });
    }
    return { reservationId: stay.id, items: items.length, total: linesTotal(items), late: stay.status === 'CHECKED_OUT' };
  });
}
