import { currentActor, toMoneyString } from '@hotelos/core';
import {
  HOUSE_ACCOUNT_PICK_LIMIT,
  houseAccountCode,
  houseAccountDeactivateError,
  houseAccountPostError,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockFolios, lockHouseAccounts } from '../../lib/locks.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { containsText, searchTokens } from '../../lib/search.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { createAccountFolio, liveRoutedStays } from '../folios/owner.js';
import { closeFolioLocked, getAccountFolios } from '../folios/service.js';

/**
 * Müşteri hesapları (paket B): otelde oda tutmayan müşterinin ve grubun ortak hesabı.
 *
 * Hesap yalnızca sahiptir; harcama, ödeme, bölme, kapatma ve fatura folyonundur (`folios/`). Hesap açılınca ilk
 * folyosu da açılır. Folyo kapanıp faturalanınca sonraki harcama yeni folyoda başlar (`ensureAccountFolio`).
 */

const money = (value) => toMoneyString(value === null || value === undefined ? '0' : String(value));

const ACCOUNT_SELECT = Object.freeze({
  id: true,
  code: true,
  kind: true,
  name: true,
  phone: true,
  email: true,
  note: true,
  isActive: true,
  routeTypes: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  guest: { select: { id: true, firstName: true, lastName: true } },
  ledgerAccount: { select: { id: true, code: true, name: true } },
  group: { select: { id: true, code: true, name: true } },
});

/** @param {any} row */
const accountDto = (row) => ({
  id: row.id,
  code: row.code,
  kind: row.kind,
  name: row.name,
  phone: row.phone,
  email: row.email,
  note: row.note,
  isActive: row.isActive,
  routeTypes: row.routeTypes,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  guest: row.guest ? { id: row.guest.id, name: `${row.guest.firstName} ${row.guest.lastName}`.trim() } : null,
  ledgerAccount: row.ledgerAccount,
  group: row.group,
});

/** Yeni hesaba sıradaki numara (hesap açma otel başına sıraya girer). @param {any} tx @param {string} hotelId */
export async function nextAccountNumber(tx, hotelId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`house-account:${hotelId}`}, 0))`;
  // Silinmiş kayıt da sayılır: numara bir daha kullanılmaz.
  const [row] = await tx.$queryRaw`SELECT COALESCE(MAX("number"), 0)::int AS "last" FROM "HouseAccount" WHERE "hotelId" = ${hotelId}`;
  return { number: row.last + 1, code: houseAccountCode(row.last + 1) };
}

/** Hesapların açık folyo sayısı ve bakiyesi. @param {any} client @param {string} hotelId @param {string[]} accountIds */
export async function accountBalances(client, hotelId, accountIds) {
  if (accountIds.length === 0) return new Map();
  const rows = await client.folio.groupBy({
    by: ['houseAccountId'],
    where: { hotelId, houseAccountId: { in: accountIds }, status: 'OPEN' },
    _count: { _all: true },
    _sum: { balance: true },
  });
  return new Map(rows.map((row) => [row.houseAccountId, { openFolios: row._count._all, balance: money(row._sum.balance) }]));
}

const NO_BALANCE = Object.freeze({ openFolios: 0, balance: '0.00' });

/** @param {string | undefined} search */
const searchFilter = (search) =>
  searchTokens(search ?? '').map((token) => ({
    OR: [{ name: containsText(token) }, { code: containsText(token) }, { phone: containsText(token) }, { email: containsText(token) }],
  }));

/** @param {string} hotelId @param {any} query `houseAccountListQuerySchema` */
export async function listAccounts(hotelId, query) {
  const where = {
    hotelId,
    isActive: query.view === 'PASSIVE' ? false : query.view === 'ACTIVE' ? true : undefined,
    ...(query.view === 'OPEN' ? { folios: { some: { status: 'OPEN', NOT: { balance: 0 } } } } : {}),
    ...(query.kind ? { kind: query.kind } : {}),
    AND: searchFilter(query.search),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.houseAccount.findMany({ where, select: ACCOUNT_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...toSkipTake(query) }),
    prisma.houseAccount.count({ where }),
  ]);
  const balances = await accountBalances(prisma, hotelId, rows.map((row) => row.id));
  return buildPage(rows.map((row) => ({ ...accountDto(row), ...(balances.get(row.id) ?? NO_BALANCE) })), total, query);
}

/**
 * "Hesaba yaz" araması (restoran): kullanımdaki hesaplar. Garson bakiyeyi ve iletişim bilgisini görmez.
 * @param {string} hotelId @param {{ search: string }} query
 */
export async function pickAccounts(hotelId, { search }) {
  const rows = await prisma.houseAccount.findMany({
    where: { hotelId, isActive: true, AND: searchFilter(search) },
    select: { id: true, code: true, name: true, kind: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: HOUSE_ACCOUNT_PICK_LIMIT,
  });
  return { accounts: rows };
}

/** @param {any} client @param {string} hotelId @param {string} accountId */
async function readAccount(client, hotelId, accountId) {
  const row = await client.houseAccount.findFirst({ where: { id: accountId, hotelId }, select: ACCOUNT_SELECT });
  if (!row) throw new NotFoundError('Müşteri hesabı bulunamadı');
  return row;
}

/**
 * Hesap, folyoları ve (grup hesabında) kaç odanın buraya bağlı olduğu.
 * @param {string} hotelId @param {string} accountId @param {{ folio?: string | null }} [query] adresle gelinen folyo
 */
export async function getAccount(hotelId, accountId, { folio = null } = {}) {
  const row = await readAccount(prisma, hotelId, accountId);
  const folios = await getAccountFolios(hotelId, accountId, folio);
  const activeRoutes = await liveRoutedStays(prisma, hotelId, folios.folios.filter((entry) => entry.status === 'OPEN').map((entry) => entry.id));
  return { account: accountDto(row), activeRoutes, ...folios };
}

/** Bağlanacak misafir ve cari bu otelin olmalı, cari kullanımda olmalı. @param {any} tx @param {string} hotelId @param {{ guestId?: string | null, ledgerAccountId?: string | null }} input */
async function assertLinks(tx, hotelId, { guestId, ledgerAccountId }) {
  if (guestId && !(await tx.guest.findFirst({ where: { id: guestId, hotelId }, select: { id: true } }))) {
    throw new ValidationError('Misafir kartı bulunamadı', { field: 'guestId' });
  }
  if (ledgerAccountId && !(await tx.ledgerAccount.findFirst({ where: { id: ledgerAccountId, hotelId, isActive: true }, select: { id: true } }))) {
    throw new ValidationError('Seçilen cari bulunamadı ya da kullanımda değil', { field: 'ledgerAccountId' });
  }
}

const accountAudit = ({ kind, name, phone, email, note, guestId, ledgerAccountId, isActive }) => ({ kind, name, phone, email, note, guestId, ledgerAccountId, isActive });

/**
 * Hesap açar (ilk folyosuyla). İstek kimliği hesabın kimliğidir: ikinci gönderim yeni hesap açmaz.
 * @param {string} hotelId @param {any} input `createHouseAccountSchema`
 */
export async function createAccount(hotelId, input) {
  const { requestId, ...rest } = input;
  try {
    await writeWithEvents(async (tx, stage) => {
      const { number, code } = await nextAccountNumber(tx, hotelId);
      if (await tx.houseAccount.findFirst({ where: { id: requestId, hotelId }, select: { id: true } })) return;
      await assertLinks(tx, hotelId, rest);
      const data = { kind: rest.kind, name: rest.name, phone: rest.phone ?? null, email: rest.email ?? null, note: rest.note ?? null, guestId: rest.guestId ?? null, ledgerAccountId: rest.ledgerAccountId ?? null };
      await tx.houseAccount.create({ data: { id: requestId, hotelId, number, code, ...data, createdBy: currentActor() }, select: { id: true } });
      await recordAudit(tx, { hotelId, entity: 'HouseAccount', entityId: requestId, action: 'CREATE', after: { code, ...accountAudit({ ...data, isActive: true }) } });
      await lockHouseAccounts(tx, hotelId, [requestId]);
      await createAccountFolio(tx, stage, { hotelId, accountId: requestId });
      await stage('folio.account.changed', { hotelId, accountId: requestId });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getAccount(hotelId, requestId);
}

/**
 * Hesabı düzenler, kullanıma kapatır ya da açar. Grup hesabının adı ve türü gruptan gelir, değişmez.
 * Kapatılan hesabın boş açık folyoları da kapanır.
 *
 * @param {string} hotelId @param {string} accountId @param {any} input `updateHouseAccountSchema`
 */
export async function updateAccount(hotelId, accountId, input) {
  try {
    await writeWithEvents(async (tx, stage) => {
      if (!(await lockHouseAccounts(tx, hotelId, [accountId])).has(accountId)) throw new NotFoundError('Müşteri hesabı bulunamadı');
      const before = await tx.houseAccount.findFirst({ where: { id: accountId, hotelId } });
      await assertLinks(tx, hotelId, {
        guestId: input.guestId === before.guestId ? null : input.guestId,
        ledgerAccountId: input.ledgerAccountId === before.ledgerAccountId ? null : input.ledgerAccountId,
      });
      const group = before.kind === 'GROUP';
      const isActive = input.isActive ?? before.isActive;
      const data = {
        kind: group ? before.kind : input.kind ?? before.kind,
        name: group ? before.name : input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        note: input.note ?? null,
        guestId: input.guestId ?? null,
        ledgerAccountId: input.ledgerAccountId ?? null,
        isActive,
      };
      const open = await tx.folio.findMany({ where: { hotelId, houseAccountId: accountId, status: 'OPEN' }, select: { id: true, balance: true } });
      const openIds = open.map((folio) => folio.id);
      await lockFolios(tx, hotelId, openIds);
      if (before.isActive && !isActive) {
        const fresh = await tx.folio.findMany({ where: { id: { in: openIds }, status: 'OPEN' }, select: { balance: true } });
        const blocked = houseAccountDeactivateError(before, {
          openBalance: fresh.some((folio) => !folio.balance.isZero()),
          activeRoutes: await liveRoutedStays(tx, hotelId, openIds),
        });
        if (blocked) throw new ConflictError(blocked, 'ACCOUNT_IN_USE');
        for (const folioId of openIds) await closeFolioLocked(tx, stage, { hotelId, folioId, actorLabel: currentActor() });
      } else if (data.guestId !== before.guestId && openIds.length) {
        await tx.folio.updateMany({ where: { id: { in: openIds }, hotelId }, data: { guestId: data.guestId } });
      }
      await updateWithVersionCheck(tx, 'houseAccount', { id: accountId, hotelId }, input.expectedUpdatedAt, data, 'Müşteri hesabı bulunamadı');
      await recordAudit(tx, { hotelId, entity: 'HouseAccount', entityId: accountId, action: 'UPDATE', before: accountAudit(before), after: accountAudit(data) });
      await stage('folio.account.changed', { hotelId, accountId });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getAccount(hotelId, accountId);
}

/**
 * Hesaba yeni folyo (önceki dönemi kapanmış hesapta ya da harcamaları ayırmak için).
 * @param {string} hotelId @param {string} accountId @param {{ payerName: string | null }} input
 * @returns {Promise<{ folioId: string }>}
 */
export async function openAccountFolio(hotelId, accountId, { payerName }) {
  const created = await writeWithEvents(async (tx, stage) => {
    if (!(await lockHouseAccounts(tx, hotelId, [accountId])).has(accountId)) throw new NotFoundError('Müşteri hesabı bulunamadı');
    const account = await tx.houseAccount.findFirst({ where: { id: accountId, hotelId }, select: { isActive: true } });
    const blocked = houseAccountPostError(account);
    if (blocked) throw new ConflictError(blocked, 'ACCOUNT_PASSIVE');
    const folio = await createAccountFolio(tx, stage, { hotelId, accountId, payerName });
    await recordAudit(tx, { hotelId, entity: 'Folio', entityId: folio.id, action: 'CREATE', after: { window: folio.window, payerName, houseAccountId: accountId } });
    return folio;
  });
  return { folioId: created.id };
}
