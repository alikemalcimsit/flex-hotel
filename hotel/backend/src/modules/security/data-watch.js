import { BULK_READ_GUESTS, BULK_READ_GUESTS_OFF_HOURS, BULK_READ_WINDOW_MINUTES, PERMISSIONS, isOffHours } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { getHotelSettings } from '../settings/service.js';
import { EXPORT_ROUTES } from './export-routes.js';

/**
 * Toplu veri takibi (modül 71): dosya indirmeleri ve kısa sürede çok sayıda misafir kartı açılması.
 *
 * - Her indirme `security.data.exported` olayıdır; mesai dışındaysa kullanıcı yöneticisinin ziline de düşer.
 * - Misafir listesinin dosya çıktısı yoktur; liste sayfa sayfa, kart kart çekilir. Bu yüzden kişinin son bir saatte gördüğü
 *   FARKLI kartlar sayılır (liste, arama, tek kart): açık duran listenin kendini yenilemesi sayıyı artırmaz.
 *
 * Sayaç süreç içidir: birden çok süreçte her biri kendi payını sayar, eşik en fazla süreç sayısı kadar gecikir. Uyarı yazılamazsa
 * kişinin işi durmaz; hata günlüğe düşer.
 */

const GUEST_ROUTES = new Set(['/guests', '/guests/search', '/guests/:id']);
const WINDOW_MS = BULK_READ_WINDOW_MINUTES * 60_000;
/** Aynı anda izlenen kişi sınırı; dolunca en eski pencere düşer. */
const MAX_WATCHED = 2_000;
const SECURITY_LINK = '/ayarlar/guvenlik-olaylari';

/** @type {Map<string, { startedAt: number, guests: Set<string>, reported: boolean }>} */
const windows = new Map();

function windowOf(key, now) {
  const current = windows.get(key);
  if (current && now - current.startedAt < WINDOW_MS) return current;
  const fresh = { startedAt: now, guests: new Set(), reported: false };
  windows.delete(key);
  windows.set(key, fresh);
  while (windows.size > MAX_WATCHED) windows.delete(windows.keys().next().value);
  return fresh;
}

async function personName(userId, email) {
  const user = await prisma.user.findFirst({ where: { id: userId }, select: { name: true } });
  return user?.name ?? email;
}

const offHoursAt = async (hotelId, now) => isOffHours(now, (await getHotelSettings(hotelId)).timezone);

const EXPORT_LABELS = Object.freeze({
  PAYROLL: 'bordro',
  EMPLOYEE_DOCUMENT: 'personel belgesi',
  ACCOUNTING: 'muhasebe aktarımı',
  LEDGER_BOOKS: 'e-defter',
  AGENCY_BONUS: 'acente primi',
  COUPONS: 'kupon listesi',
});

/** @param {{ hotelId: string, userId: string, email: string }} auth @param {string} kind */
export async function recordExport({ hotelId, userId, email }, kind, now = new Date()) {
  const offHours = await offHoursAt(hotelId, now);
  const name = offHours ? await personName(userId, email) : null;
  await writeWithEvents(async (tx, stage) => {
    await stage('security.data.exported', { hotelId, userId, kind, offHours });
    if (!offHours) return;
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'SECURITY',
      severity: 'WARNING',
      title: `${name} mesai dışında dosya indirdi (${EXPORT_LABELS[kind]})`,
      body: 'Beklediğiniz bir iş değilse kişiyle konuşun; gerekirse oturumlarını kapatın.',
      link: SECURITY_LINK,
      permission: PERMISSIONS.USERS_MANAGE,
      entityType: 'User',
      entityId: userId,
      dedupeKey: `security-export:${userId}`,
    });
  });
}

/** Yanıttaki misafir kartlarının kimlikleri: sayfalı liste, arama sonucu ya da tek kart. @param {any} data @returns {string[]} */
function guestIdsOf(data) {
  const cards = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [data];
  return cards.map((card) => card?.id).filter((id) => typeof id === 'string');
}

/** @param {{ hotelId: string, userId: string, email: string }} auth @param {string[]} guestIds bu yanıttaki kartlar */
export async function countGuestReads({ hotelId, userId, email }, guestIds, now = new Date()) {
  const window = windowOf(`${hotelId}:${userId}`, now.getTime());
  if (window.reported) return;
  for (const id of guestIds) window.guests.add(id);
  const guests = window.guests.size;
  if (guests < BULK_READ_GUESTS_OFF_HOURS) return;
  const offHours = await offHoursAt(hotelId, now);
  if ((!offHours && guests < BULK_READ_GUESTS) || window.reported) return;
  // Pencere başına tek uyarı; kimlikler bundan sonra tutulmaz.
  window.reported = true;
  window.guests.clear();
  const name = await personName(userId, email);
  await writeWithEvents(async (tx, stage) => {
    await stage('security.data.bulk_read', { hotelId, userId, guests, windowMinutes: BULK_READ_WINDOW_MINUTES, offHours });
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'SECURITY',
      severity: 'CRITICAL',
      title: `${name} bir saat içinde ${guests} misafir kartı açtı${offHours ? ' (mesai dışı)' : ''}`,
      body: 'Misafir listesi toplu halde alınıyor olabilir. Beklediğiniz bir iş değilse kişinin oturumlarını kapatın.',
      link: SECURITY_LINK,
      permission: PERMISSIONS.USERS_MANAGE,
      entityType: 'User',
      entityId: userId,
      dedupeKey: `security-bulk-read:${userId}`,
    });
  });
}

/** `buildApp` içinde bir kez, hiçbir rotadan önce. @param {import('fastify').FastifyInstance} app */
export function registerDataWatch(app) {
  app.addHook('onSend', async (request, reply, payload) => {
    const kind = request.auth && !request.auth.support && reply.statusCode === 200 ? EXPORT_ROUTES.get(request.routeOptions?.url ?? '') : undefined;
    if (!kind) return payload;
    try {
      await recordExport(request.auth, kind);
    } catch (error) {
      request.log.error({ err: error }, 'Dosya indirme güvenlik kaydına yazılamadı');
    }
    return payload;
  });

  app.addHook('preSerialization', async (request, _reply, payload) => {
    if (!request.auth || request.auth.support || request.method !== 'GET' || !GUEST_ROUTES.has(request.routeOptions?.url ?? '')) return payload;
    try {
      await countGuestReads(request.auth, guestIdsOf(/** @type {any} */ (payload)?.data));
    } catch (error) {
      request.log.error({ err: error }, 'Toplu misafir okuma kaydı yazılamadı');
    }
    return payload;
  });
}

/** Testler için. */
export const clearDataWatch = () => windows.clear();
