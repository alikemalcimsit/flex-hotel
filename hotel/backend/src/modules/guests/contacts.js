import { currentActor } from '@hotelos/core';
import { internationalPhone } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ValidationError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { normalizeEmail, phoneMatchKey } from '../messaging/rules.js';
import { storablePhone } from '../reservations/guests.js';
import { getHotelSettings } from '../settings/service.js';

/**
 * Misafirin adresleri, ek telefon / e-postaları ve kontak kişi bilgisi (107, paket C).
 *
 * Bölüm bütün hâlinde kaydedilir (kart sürümüyle): listenin sırası önceliktir, gönderilmeyen satır silinir. Adresin
 * kimliği korunur, çünkü fatura taslağında adres kimliğiyle seçilir. Denetim izinde değerler değil kaç kayıt olduğu
 * durur; kişisel veri günlükte çoğalmaz.
 */

const ADDRESS_FIELDS = Object.freeze(['kind', 'companyName', 'taxOffice', 'taxNumber', 'street', 'district', 'city', 'postalCode', 'country']);

/** @param {any} row */
export const toAddressDto = (row) => ({ id: row.id, ...Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, row[field] ?? null])) });

/** @param {any} row */
export const toContactDto = (row) => ({ value: row.value, label: row.label });

/** Saklanan biçim ve arama anahtarı. @param {'PHONE' | 'EMAIL'} kind @param {string} value @param {string} countryCode */
function stored(kind, value, countryCode) {
  if (kind === 'EMAIL') {
    const email = normalizeEmail(value) ?? value.toLowerCase();
    return { value: email, matchKey: email };
  }
  return { value: storablePhone(value, countryCode), matchKey: phoneMatchKey(internationalPhone(value, countryCode) ?? value) };
}

/**
 * Ek iletişim satırları; asıl numarayla ya da kendi içinde tekrar eden satır reddedilir.
 * @param {'PHONE' | 'EMAIL'} kind @param {string} field @param {string | null} primary
 * @param {Array<{ value: string, label?: string | null }>} rows @param {string} countryCode
 */
function contactRows(kind, field, primary, rows, countryCode) {
  const seen = new Set(primary ? [primary] : []);
  return rows.map((row, position) => {
    const entry = stored(kind, row.value, countryCode);
    if (seen.has(entry.value)) throw new ValidationError(kind === 'PHONE' ? 'Bu numara listede zaten var' : 'Bu e-posta listede zaten var', { field: `${field}.${position}.value` });
    seen.add(entry.value);
    return { kind, position, label: row.label ?? null, ...entry };
  });
}

/**
 * @param {string} hotelId @param {string} guestId
 * @param {import('zod').infer<typeof import('@hotelos/hotel-contracts').guestContactsUpdateSchema>} input
 */
export async function updateGuestContacts(hotelId, guestId, input) {
  const { phoneCountryCode } = await getHotelSettings(hotelId);
  const actor = currentActor();
  const phone = input.phone ? stored('PHONE', input.phone, phoneCountryCode).value : null;
  const email = input.email ? stored('EMAIL', input.email, phoneCountryCode).value : null;
  const contacts = [...contactRows('PHONE', 'phones', phone, input.phones, phoneCountryCode), ...contactRows('EMAIL', 'emails', email, input.emails, phoneCountryCode)];
  const person = { isContactPerson: input.isContactPerson, company: input.company ?? null, jobTitle: input.jobTitle ?? null };

  await writeWithEvents(async (tx, stage) => {
    // Önce sürüm: başkası bu arada kaydettiyse listelere dokunulmaz.
    await updateWithVersionCheck(tx, 'guest', { id: guestId, hotelId, deletedAt: null }, input.expectedUpdatedAt, { phone, email, ...person }, 'Misafir kartı bulunamadı');
    const known = new Set((await tx.guestAddress.findMany({ where: { hotelId, guestId }, select: { id: true } })).map((row) => row.id));
    const keep = input.addresses.map((row) => row.id).filter((id) => id && known.has(id));
    if (new Set(keep).size !== keep.length) throw new ValidationError('Aynı adres iki kez gönderildi', { field: 'addresses' });
    await tx.guestAddress.deleteMany({ where: { hotelId, guestId, id: { notIn: keep } } });
    const added = [];
    for (const [position, row] of input.addresses.entries()) {
      const data = { position, ...Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, row[field] ?? null])) };
      if (row.id && known.has(row.id)) await tx.guestAddress.update({ where: { id: row.id }, data });
      else added.push({ hotelId, guestId, createdBy: actor, ...data });
    }
    if (added.length) await tx.guestAddress.createMany({ data: added });
    await tx.guestContact.deleteMany({ where: { hotelId, guestId } });
    if (contacts.length) await tx.guestContact.createMany({ data: contacts.map((row) => ({ hotelId, guestId, createdBy: actor, ...row })) });
    await recordAudit(tx, {
      hotelId,
      entity: 'Guest',
      entityId: guestId,
      action: 'UPDATE',
      after: { phone, email, extraPhones: input.phones.length, extraEmails: input.emails.length, addresses: input.addresses.length, ...person },
    });
    await stage('guest.card.updated', { hotelId, guestId });
  });
}

/**
 * Birleştirmede (`mergeGuests`) kaynağın adresleri ve ek iletişimi hedefinkilerin ardına geçer. Birleşen kartta asıl
 * olmayan telefon / e-posta kaybolmaz, ek olarak kalır.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} hotelId
 * @param {{ source: any, target: any, merged: any }} cards `merged`: hedefin birleşmiş hâli
 */
export async function mergeGuestContacts(tx, hotelId, { source, target, merged }) {
  const { phoneCountryCode } = await getHotelSettings(hotelId);
  const last = await tx.guestAddress.aggregate({ where: { hotelId, guestId: target.id }, _max: { position: true } });
  await tx.guestAddress.updateMany({ where: { hotelId, guestId: source.id }, data: { guestId: target.id, position: { increment: (last._max.position ?? -1) + 1 } } });

  const rows = await tx.guestContact.findMany({ where: { hotelId, guestId: { in: [source.id, target.id] } }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
  const ordered = [...rows.filter((row) => row.guestId === target.id), ...rows.filter((row) => row.guestId === source.id)];
  const actor = currentActor();
  const data = ['PHONE', 'EMAIL'].flatMap((kind) => {
    const field = kind === 'PHONE' ? 'phone' : 'email';
    const primary = merged[field] ? stored(kind, merged[field], phoneCountryCode).value : null;
    const primaries = [target[field], source[field]].filter(Boolean).map((value) => ({ ...stored(kind, value, phoneCountryCode), label: null }));
    const seen = new Set(primary ? [primary] : []);
    return [...primaries, ...ordered.filter((row) => row.kind === kind)]
      .filter((row) => !seen.has(row.value) && seen.add(row.value))
      .map((row, position) => ({ hotelId, guestId: target.id, kind, position, value: row.value, matchKey: row.matchKey, label: row.label, createdBy: row.createdBy ?? actor }));
  });
  await tx.guestContact.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  if (data.length) await tx.guestContact.createMany({ data });
}
