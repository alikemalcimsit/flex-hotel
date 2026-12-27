import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { createStayFolio } from './windows.js';

/**
 * Oda ücretini acentenin ödediği konaklama ("Acente / cari", paket A).
 *
 * Misafir girişte iki pencere alır: kendi folyosu (ekstralar, erken giriş ve geç çıkış ücreti) ve acentenin folyosu
 * (oda geceleri; `Folio.payerAgencyId`, oda ücreti oraya yönlendirilir). Resepsiyon çıkışta misafirden yalnız kendi
 * folyosunu ister; acente folyosunun bakiyesi çıkışta kendiliğinden acentenin cari hesabına geçer.
 *
 * Acente penceresi gece ücretinin yazılacağı anda da açılabilir (giriş işi gecikmişse gece misafirin folyosuna
 * düşmesin). Personel oda ücretini kendisi başka folyoya yönlendirdiyse (grup ana hesabı, şirket) ona dokunulmaz.
 */

/** Acentenin ödediği ama henüz acente penceresi olmayan konaklama (oda ücreti başka yere de yönlendirilmemiş). */
const WITHOUT_AGENCY_FOLIO = Object.freeze({
  plannedPayment: 'AGENCY',
  agencyId: { not: null },
  folios: { none: { payerAgencyId: { not: null }, status: 'OPEN', deletedAt: null } },
  folioRoutes: { none: { type: 'ROOM' } },
});

/**
 * Oda gecesi acente penceresine düşecek ama pencere henüz açılmamış mı? (Çıkış önizlemesi yazmadan bilir.)
 * @param {import('@prisma/client').Prisma.TransactionClient} client @param {string} hotelId @param {string} reservationId
 */
export async function awaitsAgencyFolio(client, hotelId, reservationId) {
  return (await client.reservation.count({ where: { id: reservationId, hotelId, ...WITHOUT_AGENCY_FOLIO } })) > 0;
}

/**
 * Eksik acente pencerelerini açar ve oda ücretini oraya yönlendirir. Çağıran rezervasyonları kilitlemiş olmalı.
 * Misafirin kendi folyosu yoksa önce o açılır (ilk pencere her zaman misafirindir).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, reservationIds: string[], announce?: boolean }} input
 * @returns {Promise<number>} açılan acente penceresi
 */
export async function ensureAgencyFolios(tx, stage, { hotelId, reservationIds, announce = true }) {
  const stays = await tx.reservation.findMany({
    where: { hotelId, id: { in: reservationIds }, ...WITHOUT_AGENCY_FOLIO },
    select: { id: true, guestId: true, currency: true, agency: { select: { id: true, name: true } } },
  });
  if (stays.length === 0) return 0;
  const folios = await tx.folio.findMany({
    where: { hotelId, reservationId: { in: stays.map((stay) => stay.id) } },
    select: { reservationId: true, window: true, status: true },
  });
  for (const stay of stays) {
    const windows = folios.filter((folio) => folio.reservationId === stay.id);
    if (!windows.some((folio) => folio.status === 'OPEN')) {
      windows.push(await createStayFolio(tx, stage, { hotelId, stay, windows: windows.map((folio) => folio.window), announce }));
    }
    const folio = await createStayFolio(tx, stage, {
      hotelId,
      stay,
      windows: windows.map((entry) => entry.window),
      payerName: stay.agency.name,
      payerAgencyId: stay.agency.id,
      announce,
    });
    await tx.folioRoute.create({ data: { hotelId, reservationId: stay.id, type: 'ROOM', folioId: folio.id, createdBy: currentActor() } });
    await recordAudit(tx, {
      hotelId,
      entity: 'Folio',
      entityId: folio.id,
      action: 'CREATE',
      after: { window: folio.window, payerName: stay.agency.name, reason: 'Oda ücretini acente ödüyor' },
    });
  }
  return stays.length;
}

/**
 * Girişte, geri alınmış bir önceki girişten kalan **boş** acente penceresini bugünkü karara uydurur: acente değiştiyse
 * penceresi yeni acentenin olur; ödeme artık acentede değilse yönlendirme kalkar ve pencere kapatılmak üzere döner.
 * İçinde kalem ya da ödeme olan pencereye dokunulmaz (kararı personel verir).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ hotelId: string, reservationId: string }} input
 * @returns {Promise<string | null>} kapatılacak folyo
 */
export async function alignAgencyFolio(tx, { hotelId, reservationId }) {
  const folio = await tx.folio.findFirst({
    where: { hotelId, reservationId, status: 'OPEN', payerAgencyId: { not: null } },
    select: {
      id: true,
      payerAgencyId: true,
      reservation: { select: { plannedPayment: true, agency: { select: { id: true, name: true } } } },
      _count: { select: { items: true, payments: true } },
    },
  });
  if (!folio) return null;
  const agency = folio.reservation.plannedPayment === 'AGENCY' ? folio.reservation.agency : null;
  if (agency?.id === folio.payerAgencyId || folio._count.items + folio._count.payments > 0) return null;
  await tx.folio.update({ where: { id: folio.id }, data: { payerAgencyId: agency?.id ?? null, payerName: agency?.name ?? null } });
  if (agency) return null;
  await tx.folioRoute.deleteMany({ where: { hotelId, folioId: folio.id } });
  return folio.id;
}
