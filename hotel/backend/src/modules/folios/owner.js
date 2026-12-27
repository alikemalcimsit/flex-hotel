import { currentActor } from '@hotelos/core';
import { folioPath, houseAccountLabel, houseAccountPostError } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockHouseAccounts, lockReservations } from '../../lib/locks.js';
import { guestFullName } from '../reservations/guests.js';
import { getHotelSettings } from '../settings/service.js';
import { nextWindow } from './rules.js';

/**
 * Folyonun sahibi (paket B): konaklama ya da müşteri hesabı.
 *
 * Folyonun kuralları (kalem, ödeme, bölme, kapatma, fatura) ikisinde de aynı; değişen yalnızca sahibin
 * adı, ekranı ve yeni pencerenin nasıl açıldığıdır. O farkların hepsi bu dosyadadır; başka modül
 * `folio.reservation`'ı doğrudan okuyup adı kendisi kurmaz.
 */

export const FOLIO_OWNER_SELECT = Object.freeze({
  reservationId: true,
  houseAccountId: true,
  reservation: {
    select: {
      id: true,
      confirmationCode: true,
      status: true,
      room: { select: { number: true } },
      guest: { select: { firstName: true, lastName: true } },
    },
  },
  houseAccount: { select: { id: true, code: true, name: true, kind: true, isActive: true, ledgerAccountId: true } },
});

/** Bitmemiş konaklama: harcaması hâlâ yönlendirildiği folyoya düşer. */
export const LIVE_STAY_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

/**
 * Sahibin adı: `label` onay ekranı ve kayıt için ("ABC123 · oda 204 · Ayşe Kaya" / "H-0007 · ABC Ltd."),
 * `short` zil ve özet için ("204 · Ayşe Kaya").
 *
 * @param {{ reservation?: any, houseAccount?: any }} folio
 * @returns {{ kind: 'STAY' | 'ACCOUNT', title: string, code: string, name: string, roomNumber: string | null, label: string, short: string }}
 */
export function folioOwner(folio) {
  if (folio.houseAccount) {
    const { code, name } = folio.houseAccount;
    const label = houseAccountLabel(folio.houseAccount);
    return { kind: 'ACCOUNT', title: 'Müşteri hesabı', code, name, roomNumber: null, label, short: label };
  }
  const stay = folio.reservation;
  const name = guestFullName(stay.guest);
  const room = stay.room?.number ?? null;
  return {
    kind: 'STAY',
    title: 'Konaklama',
    code: stay.confirmationCode,
    name,
    roomNumber: room,
    label: `${stay.confirmationCode} · oda ${room ?? '—'} · ${name}`,
    short: `${room ?? '—'} · ${name}`,
  };
}

/** Müşteri hesabının ekranda görünen özeti. @param {any} account */
export const accountRef = (account) => (account ? { id: account.id, code: account.code, name: account.name, kind: account.kind, isActive: account.isActive } : null);

/** Olay gövdesindeki sahip. @param {{ reservationId?: string | null, houseAccountId?: string | null }} folio */
export const folioOwnerIds = (folio) => ({ reservationId: folio.reservationId ?? null, houseAccountId: folio.houseAccountId ?? null });

export { folioPath };

/** Kullanıma kapatılmış hesaba harcama yazılmaz. @param {{ houseAccount?: { isActive: boolean } | null }} folio */
export function assertAccountPostable(folio) {
  const reason = folio.houseAccount ? houseAccountPostError(folio.houseAccount) : null;
  if (reason) throw new ConflictError(reason, 'ACCOUNT_PASSIVE');
}

/** Folyonun sahibi (kilitlenecek satır). @param {string} hotelId @param {string} folioId */
export async function folioOwnerOf(hotelId, folioId) {
  const seed = await prisma.folio.findFirst({ where: { id: folioId, hotelId }, select: { reservationId: true, houseAccountId: true } });
  if (!seed) throw new NotFoundError('Folyo bulunamadı');
  return seed;
}

/**
 * Folyonun sahibini kilitler (yeni pencere açacak ya da pencere kapatacak her işlem önce bunu alır).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} hotelId
 * @param {{ reservationId?: string | null, houseAccountId?: string | null }} folio
 */
export async function lockFolioOwner(tx, hotelId, folio) {
  if (folio.houseAccountId) await lockHouseAccounts(tx, hotelId, [folio.houseAccountId]);
  else await lockReservations(tx, hotelId, [folio.reservationId]);
}

const ACCOUNT_FOLIO_SELECT = Object.freeze({ id: true, reservationId: true, houseAccountId: true, window: true, status: true, currency: true, payerName: true });

/**
 * Müşteri hesabına yeni folyo (sıradaki numara; hesapta pencere sınırı yok, her fatura dönemi bir folyodur).
 * Çağıran hesabı kilitlemiş olmalı.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ hotelId: string, accountId: string, payerName?: string | null }} input
 */
export async function createAccountFolio(tx, stage, { hotelId, accountId, payerName = null }) {
  const [account, last, hotel] = await Promise.all([
    tx.houseAccount.findFirst({ where: { id: accountId, hotelId }, select: { guestId: true } }),
    tx.folio.aggregate({ where: { hotelId, houseAccountId: accountId }, _max: { window: true } }),
    getHotelSettings(hotelId),
  ]);
  const created = await tx.folio.create({
    data: {
      hotelId,
      houseAccountId: accountId,
      // Hesap bir misafir kartına bağlıysa harcaması kartın geçmişinde, fatura bilgisi karttan gelir.
      guestId: account.guestId,
      window: nextWindow(last._max.window ? [last._max.window] : []),
      payerName,
      currency: hotel.currency,
      openedBy: currentActor(),
    },
    select: ACCOUNT_FOLIO_SELECT,
  });
  await stage('folio.opened', { hotelId, folioId: created.id, ...folioOwnerIds(created), window: created.window });
  return created;
}

/**
 * Hesabın harcama düşecek folyosu: ilk açık folyo, yoksa yenisi (önceki dönem kapanıp faturalanmıştır).
 * Çağıran hesabı kilitlemiş olmalı.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ hotelId: string, accountId: string }} input
 */
export async function ensureAccountFolio(tx, stage, { hotelId, accountId }) {
  const account = await tx.houseAccount.findFirst({ where: { id: accountId, hotelId }, select: { id: true, isActive: true } });
  if (!account) throw new NotFoundError('Müşteri hesabı bulunamadı');
  assertAccountPostable({ houseAccount: account });
  const open = await tx.folio.findFirst({
    where: { hotelId, houseAccountId: accountId, status: 'OPEN' },
    orderBy: { window: 'asc' },
    select: ACCOUNT_FOLIO_SELECT,
  });
  return open ?? createAccountFolio(tx, stage, { hotelId, accountId });
}

/**
 * Harcaması bu folyolara düşen, bitmemiş konaklama sayısı (grup ana hesabı odalar çıkmadan kapanmasın).
 * @param {import('@prisma/client').Prisma.TransactionClient | any} client @param {string} hotelId @param {string[]} folioIds
 */
export async function liveRoutedStays(client, hotelId, folioIds) {
  if (folioIds.length === 0) return 0;
  const rows = await client.folioRoute.findMany({
    where: { hotelId, folioId: { in: folioIds }, reservation: { status: { in: [...LIVE_STAY_STATUSES] } } },
    distinct: ['reservationId'],
    select: { reservationId: true },
  });
  return rows.length;
}
