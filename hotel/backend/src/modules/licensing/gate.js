import { getModule, isLicenseExempt, routeOwner } from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';
import { cache } from '../../lib/cache.js';
import { webchatChannelByKey } from '../channels/service.js';
import { hasModuleOrOpen, ModuleNotLicensedError } from './service.js';

/**
 * Lisans kapısı (modül 72): isteğin ucu → sahibi modül (katalogdan) → otelin lisansı.
 *
 * Her istekte bir kez çalışır (`app.js`'te kimlik hook'undan sonra eklenir). Personel uçlarında otel token'dan, misafir
 * (herkese açık) uçlarda bağlantıdan / otel kodundan çözülür. Çözülemeyen istek geçer (ucun kendi doğrulaması 401 / 404
 * verir). Muaf: kimlik, sağlık, lisansın kendisi, platform (`LICENSE_EXEMPT_PREFIXES`) ve anahtar / gizli bilgiyle gelen
 * dış uçlar (`ungatedPrefixes`: köprü, webhook, açık API) — onların işi aktör / dinleyici kapısıyla kapanır.
 * Kataloğa sahibi yazılmamış uç kapıdan sessizce geçer; `coverage.test.js` bunun olmamasını zorunlu kılar.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOTEL_CODE_TTL_MS = 60_000;

/** `<kimlik>.<imza>` biçimli belirteçten kimlik; biçim tutmuyorsa `null`. */
function tokenId(token) {
  if (typeof token !== 'string') return null;
  const id = token.split('.')[0];
  return UUID_PATTERN.test(id) ? id : null;
}

/** @param {unknown} code */
async function hotelIdByCode(code) {
  if (typeof code !== 'string' || code.length > 40) return null;
  const upper = code.toUpperCase();
  return cache.getOrSet(
    `license:hotel-code:${upper}`,
    async () => (await prismaUnfiltered.hotel.findFirst({ where: { code: upper }, select: { id: true } }))?.id ?? null,
    HOTEL_CODE_TTL_MS,
  );
}

/** @param {string | null} id @param {(id: string) => Promise<{ hotelId: string } | null>} find */
async function viaId(id, find) {
  if (!id) return null;
  return (await find(id))?.hotelId ?? null;
}

/**
 * Herkese açık önek → oteli çözen işlev. Önek katalogdaki `publicPrefixes` değeridir.
 * @type {Record<string, (params: Record<string, string>) => Promise<string | null>>}
 */
const PUBLIC_RESOLVERS = {
  '/public/menu': (params) => hotelIdByCode(params.hotelCode),
  '/public/online-order': async (params) =>
    params.token
      ? viaId(tokenId(params.token), (id) => prismaUnfiltered.onlineOrder.findFirst({ where: { id }, select: { hotelId: true } }))
      : hotelIdByCode(params.hotelCode),
  '/public/room-service': (params) =>
    viaId(tokenId(params.token), (id) => prismaUnfiltered.roomServiceLink.findFirst({ where: { id }, select: { hotelId: true } })),
  '/public/portal': (params) =>
    viaId(tokenId(params.token), (id) => prismaUnfiltered.guestPortalLink.findFirst({ where: { id }, select: { hotelId: true } })),
  '/public/portal/:token/spa': (params) =>
    viaId(tokenId(params.token), (id) => prismaUnfiltered.guestPortalLink.findFirst({ where: { id }, select: { hotelId: true } })),
  '/public/survey': (params) =>
    viaId(tokenId(params.token), (id) => prismaUnfiltered.surveyInvitation.findFirst({ where: { id }, select: { hotelId: true } })),
  '/public/pay': async (params) =>
    typeof params.code === 'string' && params.code.length <= 80
      ? ((await prismaUnfiltered.paymentLink.findFirst({ where: { code: params.code }, select: { hotelId: true } }))?.hotelId ?? null)
      : null,
  '/public/booking': async (params) => (await webchatChannelByKey(params.key))?.hotelId ?? null,
};

/** @param {string} prefix */
export function hasPublicResolver(prefix) {
  return prefix in PUBLIC_RESOLVERS;
}

/**
 * @param {import('fastify').FastifyRequest} request
 * @param {{ kind: string, prefix: string }} owner
 */
async function hotelFor(request, owner) {
  if (owner.kind === 'staff') return request.auth?.hotelId ?? null;
  const resolve = PUBLIC_RESOLVERS[owner.prefix];
  return resolve ? resolve(/** @type {Record<string, string>} */ (request.params ?? {})) : null;
}

/**
 * Kapıyı kurar; `buildApp` içinde bir kez, kimlik hook'undan SONRA çağrılır.
 * @param {import('fastify').FastifyInstance} app
 */
export function registerLicenseGate(app) {
  app.addHook('onRequest', async (request) => {
    const pattern = request.routeOptions?.url;
    if (!pattern || isLicenseExempt(pattern)) return;
    const owner = routeOwner(pattern);
    if (!owner || owner.kind === 'ungated' || getModule(owner.module)?.core) return;
    const hotelId = await hotelFor(request, owner);
    if (!hotelId) return;
    if (!(await hasModuleOrOpen(hotelId, owner.module))) throw new ModuleNotLicensedError(owner.module);
  });
}
