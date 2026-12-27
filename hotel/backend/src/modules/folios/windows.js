import { currentActor } from '@hotelos/core';
import { nextWindow } from './rules.js';

/**
 * Konaklamaya yeni folyo (sıradaki pencere). Çağıran rezervasyonu kilitlemiş olmalı.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, stay: { id: string, guestId: string, currency: string }, windows: number[], payerName?: string | null, payerAgencyId?: string | null, announce?: boolean }} input
 *   `payerAgencyId`: acentenin penceresi (`agency.js`)
 */
export async function createStayFolio(tx, stage, { hotelId, stay, windows, payerName = null, payerAgencyId = null, announce = true }) {
  const created = await tx.folio.create({
    data: {
      hotelId,
      reservationId: stay.id,
      guestId: stay.guestId,
      window: nextWindow(windows),
      payerName,
      payerAgencyId,
      currency: stay.currency,
      openedBy: currentActor(),
    },
    select: { id: true, reservationId: true, window: true, status: true, currency: true, payerName: true, payerAgencyId: true },
  });
  if (announce) await stage('folio.opened', { hotelId, folioId: created.id, reservationId: stay.id, window: created.window });
  return created;
}
