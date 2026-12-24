import {
  CORE_MODULE_KEYS,
  LICENSE_CACHE_TTL_SECONDS,
  MODULE_CATALOG_VERSION,
  MODULE_KEYS,
  MODULE_NOT_LICENSED_CODE,
  effectiveModules,
  licenseState,
  moduleName,
} from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';
import { cache } from '../../lib/cache.js';
import { AppError } from '../../lib/errors.js';

/**
 * Lisans servisi (modül 72): bir otelin hangi modülleri kullanabildiği.
 *
 * ### Kural (üretim güvenliği)
 *
 * **Abonelik satırı olmayan otel HER modülü görür (legacy).** Bu bilinçli: canlıdaki oteller migration ile `FULL` pakete
 * bağlandı, ama sonradan açılan oteller (zincir sihirbazı, demo betikleri, testler) abonelik açılana kadar kısıtlanmaz.
 * Kısıt yalnız abonelik satırı olan otelde başlar; kısıtlamak için platform abonelik yazar. Modül 105 (kurulum sihirbazı)
 * kurulumda abonelik açacak.
 *
 * ### Anahtar `FULL`
 *
 * Anahtarı `FULL` olan paket katalogdaki HER modülü içerir — bugün olanları değil, ileride eklenecekleri de. Yeni modül
 * eklendiğinde tam paketli oteller kendiliğinden alır; migration'daki modül listesi yalnız ekranda gösterim içindir.
 *
 * ### Önbellek
 *
 * Otel başına etkin modüller `LICENSE_CACHE_TTL_SECONDS` saniye önbellekte durur; `license.changed` olayı (abonelik / paket
 * yazımı) o oteli hemen temizler (bkz. `subscribers.js`).
 */

export const FULL_PACKAGE_KEY = 'FULL';

const CACHE_PREFIX = 'license:';
const cacheKey = (hotelId) => `${CACHE_PREFIX}${hotelId}`;

/** Lisans kapısının reddi (403). */
export class ModuleNotLicensedError extends AppError {
  /** @param {string} moduleKey */
  constructor(moduleKey) {
    super(`Bu özellik paketinizde yok: ${moduleName(moduleKey)}`, {
      statusCode: 403,
      code: MODULE_NOT_LICENSED_CODE,
      details: { module: moduleKey },
    });
  }
}

/**
 * Paketin verdiği modüller. `FULL` katalogdaki hepsidir.
 * @param {{ key: string, modules: string[] } | null | undefined} pkg
 */
export function packageModulesOf(pkg) {
  if (!pkg) return [];
  return pkg.key === FULL_PACKAGE_KEY ? [...MODULE_KEYS] : pkg.modules;
}

/**
 * Abonelik (ve paketi) → lisans görünümü. Saf: veritabanına dokunmaz.
 *
 * @param {null | { status: string, trialEndsAt: Date | null, validFrom: Date, validTo: Date | null, extraModules: string[], removedModules: string[], package: { key: string, name: string, modules: string[] } | null }} subscription
 * @param {Date} [now]
 */
export function buildLicense(subscription, now = new Date()) {
  const state = licenseState(subscription, now);
  if (!subscription) {
    return {
      legacy: true, state: state.state, full: true, modules: [...MODULE_KEYS], package: null,
      endsAt: null, daysLeft: null, status: null, trialEndsAt: null, validFrom: null, validTo: null,
    };
  }
  const modules = state.full
    ? effectiveModules({
        packageModules: packageModulesOf(subscription.package),
        extraModules: subscription.extraModules,
        removedModules: subscription.removedModules,
      })
    : [...CORE_MODULE_KEYS];
  const iso = (value) => (value ? new Date(value).toISOString() : null);
  return {
    legacy: false,
    state: state.state,
    full: state.full,
    modules,
    package: subscription.package ? { key: subscription.package.key, name: subscription.package.name } : null,
    endsAt: state.endsAt,
    daysLeft: state.daysLeft,
    status: subscription.status,
    trialEndsAt: iso(subscription.trialEndsAt),
    validFrom: iso(subscription.validFrom),
    validTo: iso(subscription.validTo),
  };
}

/** @param {string} hotelId */
async function loadLicense(hotelId) {
  const subscription = await prismaUnfiltered.hotelSubscription.findFirst({
    where: { hotelId },
    include: { package: { select: { key: true, name: true, modules: true } } },
  });
  return buildLicense(subscription);
}

/**
 * Otelin lisansı (önbellekli). Kapı, aktör ve dinleyiciler `hasModule`'u kullanır; ekranlar `/license/me`.
 * @param {string} hotelId
 * @returns {Promise<ReturnType<typeof buildLicense>>}
 */
export function getLicense(hotelId) {
  return cache.getOrSet(cacheKey(hotelId), () => loadLicense(hotelId), LICENSE_CACHE_TTL_SECONDS * 1000);
}

/** Oturum yanıtındaki kısa lisans özeti (ayrıntı `GET /license/me`). @param {Awaited<ReturnType<typeof getLicense>>} license */
export function licenseSummary({ legacy, state, package: pkg, endsAt, daysLeft }) {
  return { legacy, state, packageName: pkg?.name ?? null, endsAt, daysLeft };
}

/**
 * @param {string} hotelId
 * @returns {Promise<string[]>}
 */
export async function getEffectiveModules(hotelId) {
  return (await getLicense(hotelId)).modules;
}

/**
 * Otel bu modülü kullanabilir mi? Bilinmeyen anahtar `false` (yazım hatası sessizce açık bırakmasın).
 * @param {string} hotelId
 * @param {string} moduleKey
 */
export async function hasModule(hotelId, moduleKey) {
  return (await getLicense(hotelId)).modules.includes(moduleKey);
}

/** @param {string} hotelId */
export function invalidateLicense(hotelId) {
  cache.invalidatePrefix(cacheKey(hotelId));
}

/** Testler için: bütün lisans önbelleği. */
export function clearLicenseCache() {
  cache.invalidatePrefix(CACHE_PREFIX);
}

/** Kapı arızasında erişimi KESMEMEK için hata yutulur (log'lanır): lisans okunamıyorsa otel çalışmaya devam eder. */
let failOpenLogger = { warn: () => {} };

/** @param {{ warn: Function }} logger */
export function setLicenseLogger(logger) {
  failOpenLogger = logger;
}

/**
 * `hasModule` ama okuma hatasında `true` (fail-open) — kapı, aktör ve dinleyici bunu kullanır.
 * @param {string} hotelId
 * @param {string} moduleKey
 */
export async function hasModuleOrOpen(hotelId, moduleKey) {
  try {
    return await hasModule(hotelId, moduleKey);
  } catch (error) {
    failOpenLogger.warn({ err: error, hotelId, moduleKey }, 'Lisans okunamadı; erişim açık bırakıldı');
    return true;
  }
}

/**
 * Süreç içi dinleyici / zamanlanmış iş yardımcısı: otelde modül yoksa `true` (atla).
 *
 * @example
 *   if (await skipUnlicensed(payload.hotelId, 'kbs')) return;
 *
 * @param {string | null | undefined} hotelId
 * @param {string} moduleKey
 */
export async function skipUnlicensed(hotelId, moduleKey) {
  if (!hotelId) return false;
  return !(await hasModuleOrOpen(hotelId, moduleKey));
}

/**
 * Zamanlanmış işler için: otel listesinden modülü olmayanları ayıklar.
 * @template H
 * @param {H[]} hotels
 * @param {string} moduleKey
 * @param {(hotel: H) => string} [idOf] satırdan otel kimliği (varsayılan `hotel.id`)
 * @returns {Promise<H[]>}
 */
export async function licensedHotels(hotels, moduleKey, idOf = (hotel) => hotel.id) {
  const checks = await Promise.all(hotels.map((hotel) => hasModuleOrOpen(idOf(hotel), moduleKey)));
  return hotels.filter((_, index) => checks[index]);
}

/**
 * Katalog görünümü (hotel `/license/catalog` ve `/platform/catalog`).
 * @param {readonly any[]} catalog
 */
export function catalogView(catalog, licensedKeys = null) {
  return {
    version: MODULE_CATALOG_VERSION,
    modules: catalog.map((module) => ({
      key: module.key,
      number: module.number,
      includes: [...module.includes],
      name: module.name,
      nameEn: module.nameEn,
      description: module.description,
      core: module.core,
      dependsOn: [...module.dependsOn],
      vertical: module.vertical,
      ...(licensedKeys ? { licensed: licensedKeys.includes(module.key) } : {}),
    })),
  };
}

/**
 * `FULL` paketin var olmasını sağlar (idempotent). Yeni otel yaratan yollar (zincir sihirbazı, demo betikleri) kullanır;
 * canlıda migration zaten oluşturdu.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prismaUnfiltered} client
 * @returns {Promise<{ id: string }>}
 */
export async function ensureFullPackage(client = prismaUnfiltered) {
  return client.licensePackage.upsert({
    where: { key: FULL_PACKAGE_KEY },
    update: {},
    create: {
      key: FULL_PACKAGE_KEY,
      name: 'Tam paket',
      description: 'Katalogdaki bütün modüller.',
      modules: MODULE_KEYS.filter((key) => !CORE_MODULE_KEYS.includes(key)),
    },
    select: { id: true },
  });
}

/**
 * Yeni otele abonelik açar (yoksa). Varsayılan: etkin, süresiz, `FULL` — üretim davranışı değişmesin. Zincir sihirbazı
 * kaynak otelin paketini verir (`source`), deneme / dönem bilgisini KOPYALAMAZ.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prismaUnfiltered} client
 * @param {string} hotelId
 * @param {{ packageId?: string | null, extraModules?: string[], removedModules?: string[], updatedBy?: string }} [options]
 */
export async function ensureSubscription(client, hotelId, { packageId, extraModules = [], removedModules = [], updatedBy = 'system' } = {}) {
  const existing = await client.hotelSubscription.findFirst({ where: { hotelId }, select: { id: true } });
  if (existing) return existing;
  const pkgId = packageId === undefined ? (await ensureFullPackage(client)).id : packageId;
  return client.hotelSubscription.create({
    data: { hotelId, packageId: pkgId, extraModules, removedModules, status: 'ACTIVE', updatedBy },
    select: { id: true },
  });
}

/**
 * Kaynak otelin abonelik şablonu (paket + ek / çıkarılan modüller); aboneliği yoksa `{}` (varsayılan FULL).
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prismaUnfiltered} client
 * @param {string} sourceHotelId
 */
export async function subscriptionTemplateOf(client, sourceHotelId) {
  const source = await client.hotelSubscription.findFirst({
    where: { hotelId: sourceHotelId },
    select: { packageId: true, extraModules: true, removedModules: true },
  });
  return source ? { packageId: source.packageId, extraModules: source.extraModules, removedModules: source.removedModules } : {};
}
