import { currentActor } from '@hotelos/core';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, rethrowPrismaError } from '../../lib/errors.js';
import { lockFolios, lockHouseAccounts, lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { ensurePartnerAccount } from '../accounting/shared.js';
import { LIVE_STAY_STATUSES, ensureAccountFolio } from '../folios/owner.js';
import { accountBalances, nextAccountNumber } from './service.js';

/**
 * Grubun ana hesabı (paket B): seçilen harcama türleri (varsayılan: oda ücreti) gruptaki bütün odalardan
 * tek hesaba düşer; misafirler çıkışta yalnız kendi harcamalarını öder.
 *
 * Bağ, odaların yönlendirmesidir (`FolioRoute`): harcama işlenirken doğru folyoyu kendisi bulur, sonradan
 * taşıma gerekmez. Daha önce işlenmiş kalemler oldukları folyoda kalır (personel isterse aktarır).
 */

/** Grup dosyasında gösterilen hesap özeti. @param {string} hotelId @param {string} groupId */
export async function groupAccountSummary(hotelId, groupId) {
  const account = await prisma.houseAccount.findFirst({
    where: { hotelId, groupId },
    select: { id: true, code: true, name: true, routeTypes: true, isActive: true },
  });
  if (!account) return null;
  const balance = (await accountBalances(prisma, hotelId, [account.id])).get(account.id);
  return { ...account, balance: balance?.balance ?? '0.00', openFolios: balance?.openFolios ?? 0 };
}

/**
 * Odaların yönlendirmesini grubun hesabına bağlar; listeden çıkan türlerin bağı kalkar.
 * Çağıran rezervasyonları ve hesabı kilitlemiş olmalı.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} stage
 * @param {{ hotelId: string, accountId: string, reservationIds: string[], routeTypes: string[] }} input
 */
async function routeStays(tx, stage, { hotelId, accountId, reservationIds, routeTypes }) {
  if (reservationIds.length === 0) return;
  const actor = currentActor();
  const where = { hotelId, reservationId: { in: reservationIds } };
  await tx.folioRoute.deleteMany({ where: { ...where, type: { notIn: /** @type {any} */ (routeTypes) }, folio: { houseAccountId: accountId } } });
  if (routeTypes.length) {
    const folio = await ensureAccountFolio(tx, stage, { hotelId, accountId });
    await lockFolios(tx, hotelId, [folio.id]);
    await tx.folioRoute.updateMany({ where: { ...where, type: { in: /** @type {any} */ (routeTypes) } }, data: { folioId: folio.id, createdBy: actor } });
    await tx.folioRoute.createMany({
      data: reservationIds.flatMap((reservationId) => routeTypes.map((type) => ({ hotelId, reservationId, type: /** @type {any} */ (type), folioId: folio.id, createdBy: actor }))),
      skipDuplicates: true,
    });
  }
  for (const reservationId of reservationIds) await stage('folio.routes.changed', { hotelId, reservationId });
}

/**
 * Grubun hesabını açar ya da yönlendirdiği türleri değiştirir (transaction içinde; odalar kilitli).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} stage
 * @param {{ hotelId: string, groupId: string, routeTypes: string[], reservationIds: string[] }} input
 * @returns {Promise<string>} hesap
 */
export async function setGroupAccountInTx(tx, stage, { hotelId, groupId, routeTypes, reservationIds }) {
  const { number, code } = await nextAccountNumber(tx, hotelId);
  let account = await tx.houseAccount.findFirst({ where: { hotelId, groupId }, select: { id: true, routeTypes: true, isActive: true } });
  if (!account) {
    const group = await tx.reservationGroup.findFirst({ where: { id: groupId, hotelId }, select: { name: true } });
    if (!group) throw new NotFoundError('Grup bulunamadı');
    // Bütün odalar aynı acenteninse hesabın carisi de odur: fatura ve "Acente / cari" ödemesi oraya gider.
    const agencies = await tx.reservation.findMany({ where: { hotelId, groupId }, distinct: ['agencyId'], select: { agencyId: true } });
    const agencyId = agencies.length === 1 ? agencies[0].agencyId : null;
    const ledgerAccountId = agencyId ? (await ensurePartnerAccount(tx, hotelId, { agencyId })).id : null;
    account = await tx.houseAccount.create({
      data: { hotelId, number, code, kind: 'GROUP', name: group.name, groupId, routeTypes: /** @type {any} */ (routeTypes), ledgerAccountId, createdBy: currentActor() },
      select: { id: true, routeTypes: true, isActive: true },
    });
    await recordAudit(tx, { hotelId, entity: 'HouseAccount', entityId: account.id, action: 'CREATE', after: { code, kind: 'GROUP', name: group.name, groupId, routeTypes, ledgerAccountId } });
  } else {
    if (!account.isActive) throw new ConflictError('Grubun ana hesabı kullanıma kapatılmış; önce hesabı yeniden açın.', 'ACCOUNT_PASSIVE');
    await tx.houseAccount.update({ where: { id: account.id }, data: { routeTypes: /** @type {any} */ (routeTypes) } });
    await recordAudit(tx, { hotelId, entity: 'HouseAccount', entityId: account.id, action: 'UPDATE', before: { routeTypes: account.routeTypes }, after: { routeTypes } });
  }
  await lockHouseAccounts(tx, hotelId, [account.id]);
  await routeStays(tx, stage, { hotelId, accountId: account.id, reservationIds, routeTypes });
  // Odası henüz olmayan (ya da hepsi çıkmış) grupta da hesabın folyosu hazır dursun.
  if (routeTypes.length) await ensureAccountFolio(tx, stage, { hotelId, accountId: account.id });
  await stage('folio.account.changed', { hotelId, accountId: account.id });
  return account.id;
}

/**
 * Gruba sonradan giren (eklenen, iptali geri alınan) odaları grubun hesabına bağlar. Hesabı yoksa iş yok.
 * Çağıran rezervasyonları kilitlemiş (ya da yeni açmış) olmalı.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} stage
 * @param {{ hotelId: string, groupId: string | null, reservationIds: string[] }} input
 */
export async function enrollGroupStays(tx, stage, { hotelId, groupId, reservationIds }) {
  if (!groupId) return;
  const account = await tx.houseAccount.findFirst({ where: { hotelId, groupId, isActive: true }, select: { id: true, routeTypes: true } });
  if (!account?.routeTypes.length) return;
  await lockHouseAccounts(tx, hotelId, [account.id]);
  await routeStays(tx, stage, { hotelId, accountId: account.id, reservationIds, routeTypes: account.routeTypes });
}

/**
 * Personel: grubun ana hesabını açar, türlerini değiştirir ya da odaların bağını kaldırır (`routeTypes: []`).
 * @param {string} hotelId @param {string} groupId @param {{ routeTypes: string[] }} input
 */
export async function setGroupAccount(hotelId, groupId, { routeTypes }) {
  try {
    await writeWithEvents(async (tx, stage) => {
      const stays = await tx.reservation.findMany({ where: { hotelId, groupId, status: { in: [...LIVE_STAY_STATUSES] } }, select: { id: true } });
      const ids = stays.map((stay) => stay.id);
      await lockReservations(tx, hotelId, ids);
      await setGroupAccountInTx(tx, stage, { hotelId, groupId, routeTypes, reservationIds: ids });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return groupAccountSummary(hotelId, groupId);
}
