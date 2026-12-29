import { setTimeout as sleep } from 'node:timers/promises';
import { PUSH_DEFAULTS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { AppError, NotFoundError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { secretKeyConfigured } from '../../lib/secret-box.js';
import { getHotelSettings } from '../settings/service.js';
import { pushSigner } from './keys.js';
import { MISSING_ATTEMPTS, PUSH_TTL_MS, isDeviceGone } from './rules.js';
import { isPushEndpoint, sendPush } from './web-push.js';

/**
 * Kişinin telefon bildirimleri (modül 73): bu cihazın kaydı ve tercihler. Kayıt oturuma bağlıdır; oturum kapanınca (çıkış,
 * şifre değişikliği, yöneticinin kapatması) silinir (`lib/sessions.js`).
 */

/** Deneme bildiriminde "cihaz yok" cevabından sonra beklenen süre: kişi ekranın başında. */
const TEST_RETRY_MS = 1500;
/** Prisma: benzersiz alan çakışması. */
const UNIQUE_VIOLATION = 'P2002';

export const PREFERENCE_SELECT = Object.freeze({
  mutedKinds: true, pushLevel: true, pushQuietFrom: true, pushQuietTo: true, pushUrgentInQuiet: true, pushHideDetails: true,
});

/** Kayıt satırından tercihler; kişi hiç kaydetmediyse varsayılanlar. @param {any} row */
export const preferencesOf = (row) => ({
  level: row?.pushLevel ?? PUSH_DEFAULTS.level,
  quietFrom: row?.pushQuietFrom ?? null,
  quietTo: row?.pushQuietTo ?? null,
  urgentInQuiet: row?.pushUrgentInQuiet ?? PUSH_DEFAULTS.urgentInQuiet,
  hideDetails: row?.pushHideDetails ?? PUSH_DEFAULTS.hideDetails,
});

/** @param {{ sessionId: string | null }} auth */
function requireSession({ sessionId }) {
  if (!sessionId) throw new UnauthorizedError('Oturum süresi doldu, tekrar giriş yapın');
  return sessionId;
}

/**
 * @param {{ userId: string, sessionId: string | null }} auth
 * @param {string} hotelId
 */
export async function getPushState(auth, hotelId) {
  const isAvailable = secretKeyConfigured();
  const [device, state, signer, { timezone }] = await Promise.all([
    auth.sessionId ? prisma.pushSubscription.findUnique({ where: { sessionId: auth.sessionId }, select: { endpoint: true } }) : null,
    prisma.staffAlertState.findUnique({ where: { userId: auth.userId }, select: PREFERENCE_SELECT }),
    isAvailable ? pushSigner() : null,
    getHotelSettings(hotelId),
  ]);
  return {
    available: isAvailable,
    publicKey: signer?.publicKey ?? null,
    // Uygulama kendi adresiyle karşılaştırır: tarayıcı adresi yenilediyse yeniden kaydeder.
    endpoint: device?.endpoint ?? null,
    preferences: preferencesOf(state),
    timezone,
  };
}

/**
 * Bu cihazı kaydeder. Cihazın adresi başka bir oturumdaysa (aynı telefonda başka biri girmiş) eski kayıt silinir: önceki kişinin
 * uyarıları bu telefona gelmez.
 *
 * @param {{ userId: string, sessionId: string | null }} auth
 * @param {{ endpoint: string, keys: { p256dh: string, auth: string } }} input
 */
export async function subscribeDevice(auth, { endpoint, keys }) {
  const sessionId = requireSession(auth);
  if (!secretKeyConfigured()) {
    throw new AppError('Bu sunucuda anlık bildirim kurulu değil. Sistem yöneticinize haber verin.', { statusCode: 409, code: 'PUSH_UNAVAILABLE' });
  }
  if (!isPushEndpoint(endpoint)) throw new ValidationError('Bu tarayıcının bildirim servisi desteklenmiyor', { field: 'endpoint' });

  const data = { userId: auth.userId, sessionId, endpoint, p256dh: keys.p256dh, auth: keys.auth };
  // Uygulama her açılışta kaydını tazeler; değişen yoksa bekleyen gönderimler bozulmaz.
  if (await prisma.pushSubscription.findFirst({ where: data, select: { id: true } })) return { subscribed: true };
  const replace = () =>
    prisma.$transaction([prisma.pushSubscription.deleteMany({ where: { OR: [{ endpoint }, { sessionId }] } }), prisma.pushSubscription.create({ data, select: { id: true } })]);
  try {
    await replace();
  } catch (error) {
    // İki sekme aynı anda kaydettiyse ikincisi baştan yazar.
    if (/** @type {{ code?: string }} */ (error).code !== UNIQUE_VIOLATION) throw error;
    await replace();
  }
  return { subscribed: true };
}

/** @param {{ sessionId: string | null }} auth */
export async function unsubscribeDevice(auth) {
  await prisma.pushSubscription.deleteMany({ where: { sessionId: requireSession(auth) } });
  return { subscribed: false };
}

/**
 * @param {{ userId: string }} auth
 * @param {string} hotelId
 * @param {{ level: any, quietFrom: string | null, quietTo: string | null, urgentInQuiet: boolean, hideDetails: boolean }} input
 */
export async function savePushPreferences({ userId }, hotelId, input) {
  const data = {
    pushLevel: input.level, pushQuietFrom: input.quietFrom, pushQuietTo: input.quietTo, pushUrgentInQuiet: input.urgentInQuiet, pushHideDetails: input.hideDetails,
  };
  const row = await prisma.staffAlertState.upsert({ where: { userId }, create: { userId, hotelId, ...data }, update: data, select: PREFERENCE_SELECT });
  return preferencesOf(row);
}

const TEST_TEXT = Object.freeze({
  tr: { title: 'Bildirimler çalışıyor', body: 'Otelden gelen uyarılar bu telefona böyle düşecek.' },
  en: { title: 'Notifications are working', body: 'Alerts from the hotel will arrive on this phone like this.' },
});

/** Kişi kendi telefonuna deneme bildirimi yollar. @param {{ userId: string, sessionId: string | null }} auth */
export async function sendTestPush(auth) {
  const device = await prisma.pushSubscription.findUnique({
    where: { sessionId: requireSession(auth) },
    select: { id: true, endpoint: true, p256dh: true, auth: true, user: { select: { locale: true } } },
  });
  if (!device) throw new NotFoundError('Bu cihazda bildirimler açık değil');
  const locale = device.user.locale === 'en' ? 'en' : 'tr';
  const payload = { ...TEST_TEXT[locale], kind: null, hotelName: null, locale, urgent: false, tag: 'deneme', url: '/mobil/ayarlar' };
  const signer = await pushSigner();
  let outcome = '';
  let attempts = 0;
  do {
    if (attempts > 0) await sleep(TEST_RETRY_MS);
    attempts += 1;
    ({ outcome } = await sendPush(device, payload, signer, { ttlSeconds: PUSH_TTL_MS / 1000, urgent: true }));
  } while (outcome === 'MISSING' && attempts < MISSING_ATTEMPTS);
  if (outcome === 'SENT') return { sent: true };
  if (isDeviceGone(outcome, attempts)) {
    await prisma.pushSubscription.deleteMany({ where: { id: device.id } });
    throw new AppError('Bu telefonun bildirim izni düşmüş. Bildirimleri yeniden açın.', { statusCode: 409, code: 'PUSH_GONE' });
  }
  throw new AppError('Bildirim servisine şu an ulaşılamıyor. Biraz sonra yeniden deneyin.', { statusCode: 409, code: 'PUSH_FAILED' });
}
