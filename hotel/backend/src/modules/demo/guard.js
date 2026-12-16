import { pathHasPrefix } from '@hotelos/hotel-contracts';
import { cache } from '../../lib/cache.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../db.js';

/**
 * Demo otelinin korumaları (modül 105).
 *
 * 1. **Süre:** `demoExpiresAt` geçtiyse otelin bütün personel istekleri 403 `DEMO_EXPIRED` (giriş de aynı hatayı verir).
 * 2. **Dış bağlantılar yalnız TEST:** gerçek servise bağlanmayı sağlayan ayar uçlarına yazma 403 `DEMO_RESTRICTED`
 *    (yeni otel zaten TEST adaptörüyle başlar; bu uçlar kapalı olduğu için gerçek hesap girilemez).
 */

const STATE_TTL_MS = 30_000;

/** Yazma (POST / PUT / PATCH / DELETE) istekleri reddedilen yol önekleri. */
export const DEMO_RESTRICTED_PREFIXES = Object.freeze([
  '/kbs/settings',
  '/payment-gateway/settings',
  '/invoices/settings',
  '/edefter/settings',
  '/ledger/settings',
  '/channel-manager',
  '/channel-ical',
  '/imports',
  '/messaging-channels',
  '/notifications/channels',
  '/devices',
  '/integrations',
  '/ai/settings',
  '/chain',
]);

/**
 * Demo kotaları: oda ve kullanıcı sayısı. Tesis oda aralığına göre en çok 60 odayla başlar; kullanıcı sınırsız oda ya da hesap
 * açarak depoyu şişirmesin.
 */
export const DEMO_QUOTAS = Object.freeze({ rooms: 80, users: 10 });

/** @param {string} method @param {string} pattern ROTA KALIBI (`request.routeOptions.url`) @returns {'rooms' | 'users' | null} bu istek bir kotaya konu mu (yalnız oluşturma) */
export function demoQuotaKind(method, pattern) {
  if (method !== 'POST') return null;
  const path = normalizePattern(pattern);
  if (Object.hasOwn(ROOM_CREATING_ROUTES, path)) return 'rooms';
  if (path === '/users') return 'users';
  return null;
}

const normalizePattern = (pattern) => String(pattern).split('?')[0].replace(/\/+$/, '');

/**
 * Çekirdek oda açan uçlar → istekte açılacak oda sayısını veren gövde alanı (`null`: tek oda). Yurt yatağı ve marina bağlama
 * yeri de çekirdek odadır; kota bunları da sayar.
 */
const ROOM_CREATING_ROUTES = Object.freeze({
  '/rooms': null,
  '/dormitory/rooms': 'bedCount',
  '/dormitory/rooms/:id/beds': 'count',
  '/marina/berths': null,
  '/marina/berths/bulk': 'count',
});

/**
 * İstek kaç kota birimi tüketir (toplu açılışta gövdedeki adet; okunamazsa 1 — şema zaten reddeder).
 * @param {string} pattern ROTA KALIBI @param {unknown} body
 */
export function demoQuotaDemand(pattern, body) {
  const field = ROOM_CREATING_ROUTES[normalizePattern(pattern)];
  if (!field) return 1;
  const value = Number(/** @type {any} */ (body)?.[field]);
  return Number.isInteger(value) && value > 1 ? value : 1;
}

export class DemoQuotaError extends AppError {
  /** @param {'rooms' | 'users'} kind */
  constructor(kind) {
    super(kind === 'rooms' ? `Demoda en fazla ${DEMO_QUOTAS.rooms} oda olabilir.` : `Demoda en fazla ${DEMO_QUOTAS.users} kullanıcı olabilir.`, { statusCode: 403, code: 'DEMO_QUOTA' });
  }
}

const key = (hotelId) => `demo:state:${hotelId}`;

/** @param {string} hotelId @param {Date} [now] @returns {Promise<{ isDemo: boolean, expired: boolean }>} */
export async function demoStateOf(hotelId, now = new Date()) {
  const row = await cache.getOrSet(
    key(hotelId),
    () => prisma.hotel.findFirst({ where: { id: hotelId }, select: { isDemo: true, demoExpiresAt: true } }),
    STATE_TTL_MS,
  );
  const isDemo = Boolean(row?.isDemo);
  return { isDemo, expired: isDemo && Boolean(row?.demoExpiresAt) && row.demoExpiresAt.getTime() <= now.getTime() };
}

/** Süre / kısıt değişince önbelleği temizler. @param {string} hotelId */
export function invalidateDemoState(hotelId) {
  cache.invalidatePrefix(key(hotelId));
}

/**
 * @param {string} method
 * @param {string} pattern ROTA KALIBI (`request.routeOptions.url`, ör. `/kbs/settings`). Ham `request.url` KULLANILMAZ:
 *   Fastify yolu yönlendirmeden önce çözer (`/%6Bbs/settings` → `/kbs/settings`); ham yolla eşleşen kısıt yüzde kodlamayla aşılırdı.
 */
export function isRestrictedDemoRequest(method, pattern) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  return DEMO_RESTRICTED_PREFIXES.some((prefix) => pathHasPrefix(pattern, prefix));
}

export class DemoExpiredError extends AppError {
  constructor() {
    super('Demo süreniz doldu. Devam etmek için FlexAI ekibiyle görüşün.', { statusCode: 403, code: 'DEMO_EXPIRED' });
  }
}

export class DemoRestrictedError extends AppError {
  constructor() {
    super('Demo hesabında dış sistem bağlantıları kapalıdır (yalnız test ortamı).', { statusCode: 403, code: 'DEMO_RESTRICTED' });
  }
}

/**
 * Kimliği doğrulanmış istekler için genel kanca. `preValidation`'dır (gövde doğrulamasından önce): kısıtlı bir uca bozuk gövdeyle
 * gelen istek 400 değil 403 alır. Kimlik `onRequest`'te çözülmüştür; bu bir yetki kapısı değil, otel durumuna bağlı ek kontroldür.
 * @param {import('fastify').FastifyInstance} app
 */
export function registerDemoGuard(app) {
  app.addHook('preValidation', async (request) => {
    const hotelId = request.auth?.hotelId;
    if (!hotelId) return;
    let state;
    try {
      state = await demoStateOf(hotelId);
    } catch (error) {
      // Durum okunamadı (veritabanı erişilemiyor): istek zaten kendi veri erişiminde aynı hatayı alır; demo kısıtı için ayrı bir
      // 500 üretmeyiz. Günlüğe düşer.
      request.log.warn({ err: error, hotelId }, 'Demo durumu okunamadı');
      return;
    }
    if (!state.isDemo) return;
    if (state.expired) throw new DemoExpiredError();
    const pattern = request.routeOptions?.url ?? '';
    if (isRestrictedDemoRequest(request.method, pattern)) throw new DemoRestrictedError();
    const quota = demoQuotaKind(request.method, pattern);
    if (!quota) return;
    const used = quota === 'rooms' ? await prisma.room.count({ where: { hotelId, deletedAt: null } }) : await prisma.user.count({ where: { hotelId, deletedAt: null } });
    const demand = quota === 'rooms' ? demoQuotaDemand(pattern, request.body) : 1;
    if (used + demand > DEMO_QUOTAS[quota]) throw new DemoQuotaError(quota);
  });
}
