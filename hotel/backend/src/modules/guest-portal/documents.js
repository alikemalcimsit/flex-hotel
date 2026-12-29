import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { toIsoDay } from '@hotelos/core';
import {
  GUEST_PORTAL_DEFAULT_SETTINGS,
  ONLINE_CHECKIN_MAX_UPLOADS,
  ONLINE_CHECKIN_ORPHAN_PHOTO_HOURS,
  ONLINE_CHECKIN_PHOTO_ID_TYPE,
  ONLINE_CHECKIN_PHOTO_MAX_BYTES,
  ONLINE_CHECKIN_SIGNATURE_MAX_BYTES,
  ONLINE_CHECKIN_THUMB_MAX_BYTES,
  onlineCheckinWindow,
} from '@hotelos/hotel-contracts';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { openFile, removeFiles, saveFile } from '../../lib/file-storage.js';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import { sniffImageType } from '../lost-items/rules.js';
import { resolvePortalToken, touchPortalLink } from './links.js';
import { prisma } from './shared.js';

/**
 * Online check-in belgeleri (modül 53): pasaport fotoğrafları (isteğe bağlı; kimlik kartınınki alınmaz) ve imza.
 *
 * - Tarayıcı fotoğrafı küçültür (EXIF / konum bu sırada düşer), önizlemeyi üretir; sunucu türü dosyanın imzasından,
 *   boyutu sınırdan doğrular. Dosyalar sunucu diskinde (`lib/file-storage.js`), yalnız yetki denetleyen personel
 *   route'u okur. **Misafire geri gösterilmez**: bağlantı ele geçse de pasaport fotoğrafı sızmasın; misafir yalnız
 *   kaç fotoğraf yüklediğini görür.
 * - Yükleme gönderimden önce, kişi başına ayrı istekle; gönderim fotoğrafları kimlikleriyle kişilere bağlar.
 *   Bağlanmayan fotoğraf 48 saat sonra, bağlanan otelin saklama süresi sonunda silinir (dosya gider, satır
 *   "silindi" olarak kalır: kimin belgesi ne zaman silindi izi).
 */

/** Silme işinin bir turda ele aldığı en fazla belge (uzun işlem tutmamak için). */
const PURGE_BATCH = 200;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const EXTENSIONS = Object.freeze({ 'image/jpeg': 'jpg', 'image/webp': 'webp' });

/** @param {{ id: string, hotelId: string, contentType: string }} doc */
export function documentKeys(doc) {
  const extension = EXTENSIONS[doc.contentType];
  if (!extension) throw new Error(`Bilinmeyen fotoğraf türü: ${doc.contentType}`);
  const base = `online-checkin/${doc.hotelId}/${doc.id}`;
  return { full: `${base}.${extension}`, thumb: `${base}.thumb.${extension}` };
}

/**
 * İmzanın disk anahtarı; her gönderimde yeni (sürüm + rastgele ek: aynı anda iki sekmeden gelen gönderimler aynı dosyaya
 * yazmasın, kaybedenin temizliği kazananın imzasını silmesin). Yeni imza önce yazılır, kayıt başarılı olunca eskisi silinir.
 * @param {string} hotelId @param {string} onlineCheckinId @param {string | number} tag küçük harf / rakam
 */
export const signatureKey = (hotelId, onlineCheckinId, tag) => `online-checkin/${hotelId}/${onlineCheckinId}.${tag}.signature.png`;

/**
 * @param {string} text @param {string} label @param {number} maxBytes
 * @returns {Buffer}
 */
function decode(text, label, maxBytes) {
  if (!BASE64.test(text)) throw new ValidationError(`${label} okunamadı (bozuk veri)`, { field: 'image' });
  const buffer = Buffer.from(text, 'base64');
  if (buffer.length === 0) throw new ValidationError(`${label} boş`, { field: 'image' });
  if (buffer.length > maxBytes) throw new ValidationError(`${label} çok büyük`, { field: 'image' });
  return buffer;
}

/**
 * Fotoğrafı ve önizlemesini çözüp doğrular.
 * @param {{ contentType: string, image: string, thumbnail: string }} input
 */
export function decodeDocumentPhoto(input) {
  const image = decode(input.image, 'Fotoğraf', ONLINE_CHECKIN_PHOTO_MAX_BYTES);
  const thumbnail = decode(input.thumbnail, 'Önizleme', ONLINE_CHECKIN_THUMB_MAX_BYTES);
  for (const buffer of [image, thumbnail]) {
    if (sniffImageType(buffer) !== input.contentType) throw new ValidationError('Fotoğraf JPEG ya da WebP değil ya da türü bildirilenle uyuşmuyor', { field: 'image' });
  }
  return { image, thumbnail, contentType: input.contentType };
}

/**
 * İmza: PNG (imzasından doğrulanır).
 * @param {{ image: string }} input
 */
export function decodeSignature(input) {
  const buffer = decode(input.image, 'İmza', ONLINE_CHECKIN_SIGNATURE_MAX_BYTES);
  const png = buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!png) throw new ValidationError('İmza okunamadı', { field: 'signature' });
  return buffer;
}

/**
 * Misafir pasaport fotoğrafı yükler (online check-in açıkken; rezervasyon başına üst sınır). Dosya önce yazılır, sonra
 * satır; satır yazılamazsa dosyalar silinir.
 *
 * @param {string} token @param {{ contentType: string, image: string, thumbnail: string }} input
 * @returns {Promise<{ id: string }>}
 */
export async function uploadDocumentPhoto(token, input) {
  const { link, reservation, settings, today } = await resolvePortalToken(prisma, token);
  const submission = await prisma.onlineCheckin.findUnique({ where: { reservationId: reservation.id }, select: { status: true } });
  const window = onlineCheckinWindow(
    { status: reservation.status, checkIn: toIsoDay(reservation.checkIn), checkOut: toIsoDay(reservation.checkOut) },
    { today, openDays: settings.checkinOpenDays, submission, enabled: settings.enabled },
  );
  if (!window.open) throw new ConflictError('Online check-in şu an açık değil.', `CHECKIN_${window.reason}`);
  if (!settings.askPassportPhoto) throw new ConflictError('Otel pasaport fotoğrafı almıyor.', 'PHOTO_NOT_ASKED');
  const decoded = decodeDocumentPhoto(input);

  const id = randomUUID();
  const keys = documentKeys({ id, hotelId: link.hotelId, contentType: decoded.contentType });
  await saveFile(keys.full, decoded.image);
  await saveFile(keys.thumb, decoded.thumbnail);
  try {
    await writeWithEvents(async (tx) => {
      const count = await tx.onlineCheckinDocument.count({ where: { reservationId: reservation.id } });
      if (count >= ONLINE_CHECKIN_MAX_UPLOADS) throw new ConflictError('Bu rezervasyona çok fazla fotoğraf yüklendi; lütfen resepsiyonla görüşün.', 'UPLOAD_LIMIT');
      await tx.onlineCheckinDocument.create({
        data: { id, hotelId: link.hotelId, reservationId: reservation.id, contentType: decoded.contentType, sizeBytes: decoded.image.length, thumbBytes: decoded.thumbnail.length },
      });
    });
  } catch (error) {
    await removeFiles([keys.full, keys.thumb]);
    throw error;
  }
  await touchPortalLink(link);
  return { id };
}

/* ══════════════════ Personel ══════════════════ */

/**
 * Belge fotoğrafının akışı (personel; online check-in'in belgesi olmalı, silinmemiş).
 * @param {string} hotelId @param {string} onlineCheckinId @param {string} documentId @param {{ thumb?: boolean }} [options]
 */
export async function openDocument(hotelId, onlineCheckinId, documentId, { thumb = false } = {}) {
  const doc = await prisma.onlineCheckinDocument.findFirst({ where: { id: documentId, hotelId, onlineCheckinId }, select: { id: true, hotelId: true, contentType: true, purgedAt: true } });
  if (!doc) throw new NotFoundError('Belge bulunamadı');
  if (doc.purgedAt) throw new ConflictError('Belge saklama süresi dolduğu için silindi.', 'DOCUMENT_PURGED');
  const keys = documentKeys(doc);
  const file = await openFile(thumb ? keys.thumb : keys.full);
  if (!file) throw new NotFoundError('Belge dosyası bulunamadı');
  return { ...file, contentType: doc.contentType };
}

/** İmzanın akışı. @param {string} hotelId @param {string} onlineCheckinId */
export async function openSignature(hotelId, onlineCheckinId) {
  const row = await prisma.onlineCheckin.findFirst({ where: { id: onlineCheckinId, hotelId }, select: { signatureKey: true } });
  if (!row) throw new NotFoundError('Online check-in bulunamadı');
  const file = await openFile(row.signatureKey);
  if (!file) throw new NotFoundError('İmza dosyası bulunamadı');
  return { ...file, contentType: 'image/png' };
}

/* ══════════════════ Saklama süresi ══════════════════ */

/** Konaklaması biteli (gelmeyende giriş gününden beri) otelin saklama süresi geçmiş rezervasyon; ayarsız otelde varsayılan süre. */
const stayExpired = (now) => {
  const limit = Prisma.sql`${sqlTimestamp(now)} - make_interval(days => COALESCE(s."documentRetentionDays", ${GUEST_PORTAL_DEFAULT_SETTINGS.documentRetentionDays}::int))`;
  return Prisma.sql`((r."status" IN ('CHECKED_OUT', 'PENDING', 'CONFIRMED') AND r."checkOut" < ${limit}) OR (r."status" IN ('CANCELLED', 'NO_SHOW') AND r."checkIn" < ${limit}))`;
};
/** Fotoğrafın bağlı olduğu kişinin belge türü (0: rezervasyon sahibi, sonrası refakatçi sırası). */
const PHOTO_ID_TYPE = Prisma.sql`(CASE WHEN d."person" = 0 THEN c."guest"->>'idType' ELSE c."companions"->(d."person" - 1)->>'idType' END)`;

/**
 * Saklanmaması gerekeni siler (bir tur):
 * - gönderime bağlanmamış, yükleneli 48 saati geçmiş fotoğraf;
 * - pasaport dışındaki belgenin fotoğrafı (kural değişmeden önce yüklenmiş kimlik kartları), konaklama sürse de;
 * - konaklaması biteli otelin saklama süresi geçmiş kaydın fotoğrafları ve formdaki kimlik numarası ile doğum tarihi kopyası
 *   (giriş yapıldıysa misafir kartında; gelmeyende hiç gerekmez). Adlar, belge türü, uyruk ve imza kalır.
 * Önce satırlar "silindi" işaretlenir (işlem), sonra dosyalar silinir; dosya silinemezse yetim dosya log'a düşer.
 *
 * @param {Date} [now] @param {{ warn?: Function }} [logger]
 * @returns {Promise<{ purged: number, scrubbed: number }>}
 */
export async function purgeExpiredDocuments(now = new Date(), logger = console) {
  const orphanBefore = new Date(now.getTime() - ONLINE_CHECKIN_ORPHAN_PHOTO_HOURS * 3_600_000);
  const rows = /** @type {Array<{ id: string, hotelId: string, contentType: string }>} */ (
    await prisma.$queryRaw`
      SELECT d."id", d."hotelId", d."contentType"
      FROM "OnlineCheckinDocument" d
      JOIN "Reservation" r ON r."id" = d."reservationId"
      LEFT JOIN "OnlineCheckin" c ON c."id" = d."onlineCheckinId"
      LEFT JOIN "GuestPortalSettings" s ON s."hotelId" = d."hotelId"
      WHERE d."purgedAt" IS NULL AND (
        (d."onlineCheckinId" IS NULL AND d."createdAt" < ${sqlTimestamp(orphanBefore)})
        OR (d."onlineCheckinId" IS NOT NULL AND ${PHOTO_ID_TYPE} IS DISTINCT FROM ${ONLINE_CHECKIN_PHOTO_ID_TYPE})
        OR ${stayExpired(now)}
      )
      ORDER BY d."createdAt"
      LIMIT ${PURGE_BATCH}`
  );
  if (rows.length) await prisma.onlineCheckinDocument.updateMany({ where: { id: { in: rows.map((row) => row.id) }, purgedAt: null }, data: { purgedAt: now } });
  const scrubbed = await scrubExpiredForms(now);
  const failed = await removeFiles(rows.flatMap((row) => Object.values(documentKeys(row))));
  if (failed.length) logger.warn?.({ failed: failed.length }, 'Online check-in belgelerinin bir kısmı diskten silinemedi');
  return { purged: rows.length, scrubbed };
}

/** Süresi dolan formdaki kimlik numarası ve doğum tarihi kopyası; fotoğrafı duran form sonraki tura kalır. @param {Date} now @returns {Promise<number>} */
async function scrubExpiredForms(now) {
  const due = await prisma.$queryRaw`
    SELECT c."id" FROM "OnlineCheckin" c
    JOIN "Reservation" r ON r."id" = c."reservationId"
    LEFT JOIN "GuestPortalSettings" s ON s."hotelId" = c."hotelId"
    WHERE c."documentsPurgedAt" IS NULL AND ${stayExpired(now)}
      AND NOT EXISTS (SELECT 1 FROM "OnlineCheckinDocument" d WHERE d."onlineCheckinId" = c."id" AND d."purgedAt" IS NULL)
    ORDER BY c."arrivalDate", c."id"
    LIMIT ${PURGE_BATCH}`;
  if (!due.length) return 0;
  const scrub = (person) => (person ? { ...person, idNumber: null, birthDate: null } : person);
  await writeWithEvents(async (tx, stage) => {
    const forms = await tx.onlineCheckin.findMany({ where: { id: { in: due.map((row) => row.id) } }, select: { id: true, hotelId: true, reservationId: true, status: true, guest: true, companions: true } });
    for (const form of forms) {
      await tx.onlineCheckin.update({ where: { id: form.id }, data: { documentsPurgedAt: now, guest: scrub(form.guest), companions: (form.companions ?? []).map(scrub) } });
      await stage('online_checkin.changed', { hotelId: form.hotelId, onlineCheckinId: form.id, reservationId: form.reservationId, status: form.status, change: 'DOCUMENTS_PURGED' });
    }
  });
  return due.length;
}

/**
 * Yeniden gönderimde artık kullanılmayan (önceki gönderimin) fotoğraflarını hemen siler. Satırlar çağıranın işleminde
 * işaretlenir; dosyalar commit'ten sonra `removeFiles` ile.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} onlineCheckinId @param {string[]} keepIds @param {Date} now
 * @returns {Promise<string[]>} silinecek dosya anahtarları
 */
export async function detachReplacedDocuments(tx, onlineCheckinId, keepIds, now) {
  const stale = await tx.onlineCheckinDocument.findMany({ where: { onlineCheckinId, purgedAt: null, id: { notIn: keepIds } }, select: { id: true, hotelId: true, contentType: true } });
  if (!stale.length) return [];
  await tx.onlineCheckinDocument.updateMany({ where: { id: { in: stale.map((row) => row.id) } }, data: { purgedAt: now } });
  return stale.flatMap((row) => Object.values(documentKeys(row)));
}
