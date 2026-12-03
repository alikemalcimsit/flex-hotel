import {
  MODULE_CATALOG,
  MODULE_KEYS,
  CORE_MODULE_KEYS,
  validateLicenseModules,
} from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { buildLicense, catalogView, FULL_PACKAGE_KEY, packageModulesOf } from './service.js';
import { recordUsage, usageDto } from './usage.js';

/**
 * Platform tarafı iş kuralları (modül 72): paketler, otel abonelikleri, kullanım.
 *
 * Bütün yazmalar tek transaction'da `PlatformAudit` satırı + `license.changed` olayı bırakır. Bağımlılık kuralları
 * (`validateLicenseModules`) yazarken zorlanır: bağımlılığı eksik modül lisanslanamaz, başkasının bağımlılığı çıkarılamaz,
 * çekirdek çıkarılamaz.
 */

/** Platform alanı otel verisini bütün oteller üzerinden okur: soft-delete filtresi olmayan istemci. */
const db = prismaUnfiltered;

/** Bir paketin değişiminde bir seferde taranan abonelik üst sınırı (bir paket en çok bu kadar otelde olabilir). */
const MAX_PACKAGE_SUBSCRIBERS = 5_000;

/** Tam paketin gösterimdeki modül listesi: çekirdek olmayan her modül. */
const FULL_MODULES = Object.freeze(MODULE_KEYS.filter((key) => !CORE_MODULE_KEYS.includes(key)));

/** @param {{ id: string, key: string, name: string, description: string | null, modules: string[], isActive: boolean, isPublic: boolean, createdAt: Date, updatedAt: Date }} row */
export function packageDto(row, { hotelCount } = {}) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    modules: row.key === FULL_PACKAGE_KEY ? [...FULL_MODULES] : row.modules,
    allModules: row.key === FULL_PACKAGE_KEY,
    isActive: row.isActive,
    isPublic: row.isPublic,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(hotelCount === undefined ? {} : { hotelCount }),
  };
}

const iso = (value) => (value ? value.toISOString() : null);

/** @param {any} row abonelik + paket */
function subscriptionDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    hotelId: row.hotelId,
    packageId: row.packageId,
    package: row.package ? { id: row.package.id, key: row.package.key, name: row.package.name } : null,
    extraModules: row.extraModules,
    removedModules: row.removedModules,
    status: row.status,
    trialEndsAt: iso(row.trialEndsAt),
    validFrom: iso(row.validFrom),
    validTo: iso(row.validTo),
    notes: row.notes,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* ─────────────── Katalog ─────────────── */

export function platformCatalog() {
  return {
    ...catalogView(MODULE_CATALOG),
    coreModules: [...CORE_MODULE_KEYS],
    modules: catalogView(MODULE_CATALOG).modules.map((module) => ({
      ...module,
      ...pickCatalogExtras(module.key),
    })),
  };
}

/** Platform ekranı için ek bilgi: menü / izin / uç sayıları (paket tasarlarken "neyi açıyor" göstermek için). */
function pickCatalogExtras(key) {
  const module = MODULE_CATALOG.find((entry) => entry.key === key);
  return {
    permissionGroups: [...module.permissionGroups],
    actors: [...module.actors],
    routePrefixes: [...module.routePrefixes, ...module.publicPrefixes],
    navPaths: [...module.navPaths],
  };
}

/* ─────────────── Paketler ─────────────── */

/** @param {{ includeInactive?: boolean }} [options] */
export async function listPackages({ includeInactive = true } = {}) {
  const [rows, counts] = await Promise.all([
    db.licensePackage.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ key: 'asc' }] }),
    db.hotelSubscription.groupBy({ by: ['packageId'], _count: { _all: true } }),
  ]);
  const countOf = (id) => counts.find((row) => row.packageId === id)?._count._all ?? 0;
  return rows.map((row) => packageDto(row, { hotelCount: countOf(row.id) }));
}

/** @param {string} packageId */
export async function getPackage(packageId) {
  const row = await db.licensePackage.findFirst({ where: { id: packageId } });
  if (!row) throw new NotFoundError('Paket bulunamadı');
  const hotelCount = await db.hotelSubscription.count({ where: { packageId } });
  return packageDto(row, { hotelCount });
}

/** Paketin kendi modül kümesi geçerli mi? */
function assertPackageModules(modules) {
  const problems = validateLicenseModules({ packageModules: modules });
  if (problems.length > 0) {
    throw new ValidationError(problems[0].message, { field: 'modules', problems });
  }
}

/**
 * @param {any} input `licensePackageInputSchema`
 * @param {{ who: string }} actor
 */
export async function createPackage(input, { who }) {
  if (input.key === FULL_PACKAGE_KEY) throw new ConflictError('FULL anahtarı sistem paketine ayrılmıştır', 'PACKAGE_KEY_RESERVED');
  assertPackageModules(input.modules);
  return writeWithEvents(async (tx) => {
    const clash = await tx.licensePackage.findFirst({ where: { key: input.key }, select: { id: true } });
    if (clash) throw new ConflictError(`Bu anahtarla paket var: ${input.key}`, 'PACKAGE_KEY_TAKEN');
    const row = await tx.licensePackage.create({
      data: {
        key: input.key,
        name: input.name,
        description: input.description ?? null,
        modules: input.modules,
        isActive: input.isActive,
        isPublic: input.isPublic,
      },
    });
    const dto = packageDto(row, { hotelCount: 0 });
    await tx.platformAudit.create({ data: { who, action: 'package.created', after: dto } });
    return dto;
  });
}

/**
 * Paketi günceller. Modül kümesi değişirse bu paketli her otelin yeni etkin kümesi geçerli kalmalı (ör. bir paketten
 * `stock` çıkarılırken `purchasing` ek modülü olan otel varsa reddedilir); geçerliyse her otele `license.changed` gider.
 * `FULL` paketin modülleri değiştirilemez (her zaman katalogun tamamı).
 *
 * @param {string} packageId
 * @param {any} input `licensePackageUpdateSchema`
 * @param {{ who: string }} actor
 */
export async function updatePackage(packageId, input, { who }) {
  assertPackageModules(input.modules);
  return writeWithEvents(async (tx, stage) => {
    const current = await tx.licensePackage.findFirst({ where: { id: packageId } });
    if (!current) throw new NotFoundError('Paket bulunamadı');
    const isFull = current.key === FULL_PACKAGE_KEY;
    const modules = isFull ? current.modules : input.modules;
    const modulesChanged = !isFull && [...modules].sort().join(',') !== [...current.modules].sort().join(',');

    /** @type {Array<{ hotelId: string }>} */
    let subscribers = [];
    if (modulesChanged) {
      const rows = await tx.hotelSubscription.findMany({
        where: { packageId },
        take: MAX_PACKAGE_SUBSCRIBERS,
        select: { hotelId: true, extraModules: true, removedModules: true },
      });
      for (const row of rows) {
        const problems = validateLicenseModules({ packageModules: modules, extraModules: row.extraModules, removedModules: row.removedModules });
        if (problems.length > 0) {
          throw new ValidationError(`Bu değişiklik bir otelin lisansını bozuyor: ${problems[0].message}`, { field: 'modules', problems, hotelId: row.hotelId });
        }
      }
      subscribers = rows;
    }

    const updated = await tx.licensePackage.update({
      where: { id: packageId },
      data: {
        name: input.name,
        description: input.description ?? null,
        modules,
        isActive: isFull ? true : input.isActive,
        isPublic: input.isPublic,
      },
    });
    const before = packageDto(current);
    const after = packageDto(updated);
    await tx.platformAudit.create({ data: { who, action: 'package.updated', before, after } });
    for (const { hotelId } of subscribers) await stage('license.changed', { hotelId, reason: 'PACKAGE_CHANGED' });
    return { ...after, affectedHotels: subscribers.length };
  });
}

/* ─────────────── Otel abonelikleri ─────────────── */

const DAY_END = 'T23:59:59.999Z';
const DAY_START = 'T00:00:00.000Z';

/** Yalnız gün verildiyse bitiş gün sonu, başlangıç gün başı. @param {string | null | undefined} value @param {'start' | 'end'} edge */
export function parseLicenseDate(value, edge) {
  if (!value) return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}${edge === 'end' ? DAY_END : DAY_START}` : value;
  return new Date(text);
}

/** @param {string} hotelId */
async function loadHotelSubscription(hotelId) {
  const hotel = await db.hotel.findFirst({ where: { id: hotelId }, select: { id: true, name: true, code: true, vertical: true, groupId: true, deletedAt: true } });
  if (!hotel) throw new NotFoundError('Otel bulunamadı');
  const subscription = await db.hotelSubscription.findFirst({ where: { hotelId }, include: { package: true } });
  return { hotel, subscription };
}

/**
 * Otelin lisansı: abonelik, hesaplanan durum, etkin modüller.
 * @param {string} hotelId
 */
export async function getHotelSubscription(hotelId) {
  const { hotel, subscription } = await loadHotelSubscription(hotelId);
  return hotelSubscriptionView(hotel, subscription);
}

function hotelSubscriptionView(hotel, subscription) {
  const license = buildLicense(subscription);
  return {
    hotel: { id: hotel.id, name: hotel.name, code: hotel.code, vertical: hotel.vertical, groupId: hotel.groupId },
    subscription: subscriptionDto(subscription),
    license,
    effectiveModules: license.modules,
  };
}

/**
 * Aboneliği yazar (tam değiştirme; yoksa açar). Bağımlılıklar doğrulanır; `license.changed` yayınlanır; askıya alma /
 * iptal edilen otelin ayar yöneticisine zil uyarısı gider.
 *
 * @param {string} hotelId
 * @param {any} input `subscriptionInputSchema`
 * @param {{ who: string }} actor
 */
export async function saveHotelSubscription(hotelId, input, { who }) {
  return writeWithEvents(async (tx, stage) => {
    const hotel = await tx.hotel.findFirst({ where: { id: hotelId }, select: { id: true, name: true, code: true, vertical: true, groupId: true } });
    if (!hotel) throw new NotFoundError('Otel bulunamadı');
    const current = await tx.hotelSubscription.findFirst({ where: { hotelId }, include: { package: true } });

    let pkg = null;
    if (input.packageId) {
      pkg = await tx.licensePackage.findFirst({ where: { id: input.packageId } });
      if (!pkg) throw new ValidationError('Paket bulunamadı', { field: 'packageId' });
      if (!pkg.isActive && current?.packageId !== pkg.id) throw new ValidationError('Bu paket artık satışta değil', { field: 'packageId' });
    }
    const problems = validateLicenseModules({ packageModules: packageModulesOf(pkg), extraModules: input.extraModules, removedModules: input.removedModules });
    if (problems.length > 0) {
      throw new ValidationError(problems[0].message, { field: problems[0].code === 'CORE_REMOVAL' ? 'removedModules' : 'extraModules', problems });
    }

    const data = {
      packageId: pkg?.id ?? null,
      extraModules: input.extraModules,
      removedModules: input.removedModules,
      status: input.status,
      trialEndsAt: parseLicenseDate(input.trialEndsAt, 'end'),
      validFrom: parseLicenseDate(input.validFrom, 'start') ?? current?.validFrom ?? new Date(),
      validTo: parseLicenseDate(input.validTo, 'end'),
      notes: input.notes ?? null,
      updatedBy: who,
    };
    if (data.validTo && data.validTo <= data.validFrom) throw new ValidationError('Bitiş tarihi başlangıçtan sonra olmalı', { field: 'validTo' });

    const saved = current
      ? await tx.hotelSubscription.update({ where: { id: current.id }, data, include: { package: true } })
      : await tx.hotelSubscription.create({ data: { hotelId, ...data }, include: { package: true } });

    const before = current ? { subscription: subscriptionDto(current), effectiveModules: buildLicense(current).modules } : null;
    const view = hotelSubscriptionView(hotel, saved);
    await tx.platformAudit.create({
      data: { who, action: 'subscription.saved', hotelId, before: before ?? undefined, after: { subscription: view.subscription, effectiveModules: view.effectiveModules } },
    });

    const blocked = input.status === 'SUSPENDED' || input.status === 'CANCELLED';
    await stage('license.changed', { hotelId, reason: blocked ? 'SUSPENDED' : 'SUBSCRIPTION_CHANGED' });
    if (blocked && current?.status !== input.status) {
      await raiseStaffAlert(tx, stage, {
        hotelId,
        kind: 'LICENSE',
        severity: 'CRITICAL',
        title: input.status === 'SUSPENDED' ? 'Aboneliğiniz askıya alındı' : 'Aboneliğiniz iptal edildi',
        body: 'Yalnız temel modüller (ayarlar, rezervasyon, ön büro, folyo) kullanılabilir. Paket ekranından ayrıntıya bakın.',
        link: '/ayarlar/paketim',
        permission: PERMISSIONS.SETTINGS_MANAGE,
        entityType: 'HotelSubscription',
        entityId: saved.id,
        dedupeKey: `license:${input.status.toLowerCase()}:${saved.id}:${saved.updatedAt.getTime()}`,
      });
    }
    return view;
  });
}

/* ─────────────── Otel listesi ─────────────── */

/**
 * @param {{ search?: string, status?: string, cursor?: string, limit: number }} query
 */
export async function listPlatformHotels({ search, status, cursor, limit }) {
  const position = decodeCursor(cursor);
  if (cursor && !position) throw new ValidationError('Geçersiz imleç', { field: 'cursor' });

  const filters = [{ deletedAt: null }];
  if (search) filters.push({ OR: [{ name: { contains: search, mode: 'insensitive' } }, { code: { contains: search, mode: 'insensitive' } }] });
  if (status === 'LEGACY') filters.push({ subscription: { is: null } });
  else if (status) filters.push({ subscription: { is: { status } } });
  if (position) filters.push({ OR: [{ createdAt: { gt: position.at } }, { createdAt: position.at, id: { gt: position.id } }] });

  const rows = await db.hotel.findMany({
    where: { AND: filters },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    select: { id: true, name: true, code: true, vertical: true, groupId: true, createdAt: true, subscription: { include: { package: true } } },
  });
  const page = rows.slice(0, limit);
  const usageRows = await db.hotelUsage.findMany({
    where: { hotelId: { in: page.map((row) => row.id) } },
    orderBy: [{ month: 'desc' }],
  });
  const latestUsage = new Map();
  for (const row of usageRows) if (!latestUsage.has(row.hotelId)) latestUsage.set(row.hotelId, row);

  const items = page.map((row) => {
    const view = hotelSubscriptionView(row, row.subscription);
    return { ...view, usage: latestUsage.has(row.id) ? usageDto(latestUsage.get(row.id)) : null };
  });
  const last = page.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
  };
}

/* ─────────────── Kullanım ─────────────── */

/**
 * Otelin aylık kullanım geçmişi ve (varsa) paketin son ay için gösterim teklifi.
 * @param {string} hotelId @param {number} months
 */
export async function getHotelUsage(hotelId, months) {
  await loadHotelSubscription(hotelId);
  const rows = await db.hotelUsage.findMany({ where: { hotelId }, orderBy: [{ month: 'desc' }], take: months });
  const items = rows.map(usageDto);
  return { items };
}

/**
 * Bulunan ayın kullanımını hemen yeniden hesaplar.
 * @param {string} hotelId @param {{ who: string }} actor
 */
export async function recomputeHotelUsage(hotelId, { who }) {
  await loadHotelSubscription(hotelId);
  const row = await recordUsage(hotelId);
  await db.platformAudit.create({ data: { who, action: 'usage.recomputed', hotelId, after: usageDto(row) } });
  return getHotelUsage(hotelId, 6);
}
