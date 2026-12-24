import { randomUUID } from 'node:crypto';
import {
  PERMISSIONS,
  SUPPORT_ACCESS_HOURS,
  SUPPORT_REQUEST_TTL_HOURS,
  moduleName,
  supportAccessState,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { encodeCursor, olderThan, parseCursor } from '../../lib/cursor.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { forgetSupportAccess } from '../../lib/support-session.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';

/**
 * Süreli destek erişimi (modül 71): istek → otelin onayı → 2 saat → biter.
 *
 * - İsteği FlexAI ekibi platform panelinden, sebep yazarak açar. Aynı kişinin aynı otelde tek açık kaydı olur (kısmi benzersiz
 *   index); süresi dolmuş kayıt yeni istekte kapatılır.
 * - Süre onay anında başlar. Süre dolması için iş yok: durum bitiş anından okunur (`supportAccessState`).
 * - Her geçiş koşullu tek güncellemedir: iki yönetici aynı anda karar verirse yalnız biri geçer, öteki 409 alır.
 * - Platform tarafının işleri `PlatformAudit`'e, otelin kararları otelin denetim kaydına yazılır.
 */

const HOUR_MS = 60 * 60 * 1000;
const SECURITY_LINK = '/ayarlar/guvenlik';

const ACCESS_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  supportName: true,
  reason: true,
  status: true,
  requestedAt: true,
  requestExpiresAt: true,
  decidedBy: true,
  decidedAt: true,
  expiresAt: true,
  endedBy: true,
  closedAt: true,
});

const iso = (date) => date?.toISOString() ?? null;

function accessDto(row, now = new Date()) {
  return {
    id: row.id,
    supportName: row.supportName,
    reason: row.reason,
    state: supportAccessState(row, now),
    requestedAt: iso(row.requestedAt),
    requestExpiresAt: iso(row.requestExpiresAt),
    decidedBy: row.decidedBy,
    decidedAt: iso(row.decidedAt),
    expiresAt: iso(row.expiresAt),
    endedBy: row.endedBy,
    closedAt: iso(row.closedAt),
  };
}

/** Süresi dolmamış açık kayıt: bekleyen istek ya da süren erişim. */
const openWhere = (now) => ({
  closedAt: null,
  OR: [
    { status: 'REQUESTED', requestExpiresAt: { gt: now } },
    { status: 'APPROVED', expiresAt: { gt: now } },
  ],
});

const dedupeKeyOf = (accessId) => `support-access:${accessId}`;

/* ─────────────── Otel tarafı ─────────────── */

/** Panelin üst şeridi ve kart: bekleyen istekler ve süren erişimler. @param {string} hotelId */
export async function listOpenAccess(hotelId, now = new Date()) {
  const rows = await prisma.supportAccess.findMany({ where: { hotelId, ...openWhere(now) }, orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }], select: ACCESS_SELECT });
  return { items: rows.map((row) => accessDto(row, now)) };
}

/**
 * Bütün erişimler, en yeni önce. Kaç kez bakıldığı da verilir.
 * @param {string} hotelId @param {{ cursor?: string, limit: number }} query
 */
export async function listAccess(hotelId, { cursor: raw, limit }, now = new Date()) {
  const cursor = parseCursor(raw);
  const rows = await prisma.supportAccess.findMany({
    where: { hotelId, ...(cursor ? olderThan('requestedAt', cursor) : {}) },
    orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    select: { ...ACCESS_SELECT, _count: { select: { log: true } } },
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({ ...accessDto(row, now), views: row._count.log })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.requestedAt, id: last.id }) : null,
  };
}

/**
 * Destek nelere baktı: modül başına özet ve tek tek istekler.
 * @param {string} hotelId @param {string} accessId @param {{ cursor?: string, limit: number }} query
 */
export async function getAccessLog(hotelId, accessId, { cursor: raw, limit }) {
  const cursor = parseCursor(raw);
  const access = await prisma.supportAccess.findFirst({ where: { id: accessId, hotelId }, select: ACCESS_SELECT });
  if (!access) throw new NotFoundError('Destek erişimi bulunamadı');
  const [groups, rows] = await Promise.all([
    prisma.supportAccessLog.groupBy({ by: ['module', 'blocked'], where: { accessId }, _count: { _all: true }, _max: { at: true } }),
    prisma.supportAccessLog.findMany({
      where: { accessId, ...(cursor ? olderThan('at', cursor) : {}) },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    }),
  ]);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const labelOf = (key) => (key ? moduleName(key) : null);
  return {
    access: accessDto(access),
    modules: groups
      .map((group) => ({ module: group.module, moduleName: labelOf(group.module), blocked: group.blocked, count: group._count._all, lastAt: iso(group._max.at) }))
      .sort((a, b) => Number(a.blocked) - Number(b.blocked) || b.count - a.count),
    items: page.map((row) => ({ id: row.id, at: iso(row.at), method: row.method, path: row.path, module: row.module, moduleName: labelOf(row.module), blocked: row.blocked })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.at, id: last.id }) : null,
  };
}

/** Koşullu geçiş; koşul tutmazsa kaydın yokluğunu ve başka karara varılmış olmasını ayırır. */
async function transition(tx, { accessId, hotelId, where, data, lostMessage }) {
  const { count } = await tx.supportAccess.updateMany({ where: { id: accessId, ...(hotelId ? { hotelId } : {}), closedAt: null, ...where }, data });
  const row = await tx.supportAccess.findFirst({ where: { id: accessId, ...(hotelId ? { hotelId } : {}) }, select: ACCESS_SELECT });
  if (!row) throw new NotFoundError('Destek erişimi bulunamadı');
  if (count === 0) throw new ConflictError(lostMessage, 'SUPPORT_ACCESS_CHANGED');
  return row;
}

const PENDING_LOST = 'Bu istek artık beklemiyor: süresi dolmuş, geri çekilmiş ya da başkası karar vermiş olabilir';
const ACTIVE_LOST = 'Bu erişim zaten kapanmış';

/** Yönetici onaylar: 2 saat o anda başlar. @param {string} hotelId @param {string} accessId @param {{ email: string }} actor */
export async function approveAccess(hotelId, accessId, actor, now = new Date()) {
  const expiresAt = new Date(now.getTime() + SUPPORT_ACCESS_HOURS * HOUR_MS);
  const row = await writeWithEvents(async (tx, stage, afterCommit) => {
    const updated = await transition(tx, {
      accessId,
      hotelId,
      where: { status: 'REQUESTED', requestExpiresAt: { gt: now } },
      data: { status: 'APPROVED', decidedBy: actor.email, decidedAt: now, expiresAt },
      lostMessage: PENDING_LOST,
    });
    await recordAudit(tx, { hotelId, entity: 'SupportAccess', entityId: accessId, action: 'UPDATE', before: { status: 'REQUESTED' }, after: { status: 'APPROVED', supportName: updated.supportName, expiresAt: iso(expiresAt) } });
    await stage('security.access.granted', { hotelId, accessId, supportName: updated.supportName, expiresAt: expiresAt.toISOString() });
    afterCommit(() => forgetSupportAccess(accessId));
    return updated;
  });
  return accessDto(row, now);
}

/** @param {string} hotelId @param {string} accessId @param {{ email: string }} actor */
export async function denyAccess(hotelId, accessId, actor, now = new Date()) {
  const row = await writeWithEvents(async (tx, stage) => {
    const updated = await transition(tx, {
      accessId,
      hotelId,
      where: { status: 'REQUESTED' },
      data: { status: 'DENIED', decidedBy: actor.email, decidedAt: now, closedAt: now },
      lostMessage: PENDING_LOST,
    });
    await recordAudit(tx, { hotelId, entity: 'SupportAccess', entityId: accessId, action: 'UPDATE', before: { status: 'REQUESTED' }, after: { status: 'DENIED', supportName: updated.supportName } });
    await stage('security.access.closed', { hotelId, accessId, supportName: updated.supportName, outcome: 'DENIED', by: 'HOTEL' });
    return updated;
  });
  return accessDto(row, now);
}

/** Otel erişimi istediği an keser; destek bir sonraki istekte dışarıda kalır. */
export async function endAccessByHotel(hotelId, accessId, actor, now = new Date()) {
  const row = await writeWithEvents(async (tx, stage, afterCommit) => {
    const updated = await transition(tx, { accessId, hotelId, where: { status: 'APPROVED', expiresAt: { gt: now } }, data: { status: 'ENDED', endedBy: actor.email, closedAt: now }, lostMessage: ACTIVE_LOST });
    await recordAudit(tx, { hotelId, entity: 'SupportAccess', entityId: accessId, action: 'UPDATE', before: { status: 'APPROVED' }, after: { status: 'ENDED', supportName: updated.supportName } });
    await stage('security.access.closed', { hotelId, accessId, supportName: updated.supportName, outcome: 'ENDED', by: 'HOTEL' });
    afterCommit(() => forgetSupportAccess(accessId));
    return updated;
  });
  return accessDto(row, now);
}

/* ─────────────── Platform tarafı ─────────────── */

/**
 * Otelin son erişimleri; platform ekranında kişinin kendi kaydı `mine` ile işaretlenir.
 * @param {string} hotelId @param {{ id: string }} platformUser
 */
export async function listPlatformAccess(hotelId, platformUser, { cursor: raw, limit }, now = new Date()) {
  const cursor = parseCursor(raw);
  const rows = await prisma.supportAccess.findMany({
    where: { hotelId, ...(cursor ? olderThan('requestedAt', cursor) : {}) },
    orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    select: { ...ACCESS_SELECT, platformUserId: true },
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({ ...accessDto(row, now), mine: row.platformUserId === platformUser.id })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.requestedAt, id: last.id }) : null,
  };
}

/** @param {string} hotelId @param {{ id: string, email: string, name: string }} platformUser @param {{ reason: string }} input */
export async function requestAccess(hotelId, platformUser, { reason }, now = new Date()) {
  const row = await writeWithEvents(async (tx, stage) => {
    const hotel = await tx.hotel.findFirst({ where: { id: hotelId }, select: { id: true } });
    if (!hotel) throw new NotFoundError('Otel bulunamadı');
    // Süresi dolmuş eski kayıt açık görünmesin: yeni isteğe yer açılır, durumu değişmez (bitiş anından okunur).
    await tx.supportAccess.updateMany({
      where: { hotelId, platformUserId: platformUser.id, closedAt: null, OR: [{ status: 'REQUESTED', requestExpiresAt: { lte: now } }, { status: 'APPROVED', expiresAt: { lte: now } }] },
      data: { closedAt: now },
    });
    let created;
    try {
      created = await tx.supportAccess.create({
        data: {
          id: randomUUID(),
          hotelId,
          platformUserId: platformUser.id,
          supportName: platformUser.name || platformUser.email,
          reason,
          requestedAt: now,
          requestExpiresAt: new Date(now.getTime() + SUPPORT_REQUEST_TTL_HOURS * HOUR_MS),
        },
        select: ACCESS_SELECT,
      });
    } catch (error) {
      if (error?.code === 'P2002') throw new ConflictError('Bu otelde zaten açık bir isteğiniz ya da erişiminiz var', 'SUPPORT_ACCESS_OPEN');
      throw error;
    }
    await tx.platformAudit.create({ data: { who: platformUser.email, action: 'support.requested', hotelId, after: { accessId: created.id, reason } } });
    await stage('security.access.requested', { hotelId, accessId: created.id, supportName: created.supportName });
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'SECURITY',
      severity: 'WARNING',
      title: `FlexAI destek ekibi panelinizi görmek istiyor (${created.supportName})`,
      body: reason,
      link: SECURITY_LINK,
      permission: PERMISSIONS.USERS_MANAGE,
      entityType: 'SupportAccess',
      entityId: created.id,
      dedupeKey: dedupeKeyOf(created.id),
    });
    return created;
  });
  return { ...accessDto(row, now), mine: true };
}

/** Ekip isteğini geri çeker ya da işi bitince erişimi kapatır. @param {string} accessId @param {{ id: string, email: string }} platformUser */
export async function closeOwnAccess(accessId, platformUser, now = new Date()) {
  const row = await writeWithEvents(async (tx, stage, afterCommit) => {
    const current = await tx.supportAccess.findFirst({ where: { id: accessId, platformUserId: platformUser.id }, select: { status: true, hotelId: true } });
    if (!current) throw new NotFoundError('Destek erişimi bulunamadı');
    const outcome = current.status === 'REQUESTED' ? 'CANCELLED' : 'ENDED';
    const { hotelId } = current;
    const updated = await transition(tx, {
      accessId,
      hotelId,
      where: { status: current.status, platformUserId: platformUser.id },
      data: { status: outcome, endedBy: platformUser.email, closedAt: now },
      lostMessage: ACTIVE_LOST,
    });
    await tx.platformAudit.create({ data: { who: platformUser.email, action: outcome === 'ENDED' ? 'support.ended' : 'support.cancelled', hotelId, after: { accessId } } });
    await stage('security.access.closed', { hotelId, accessId, supportName: updated.supportName, outcome, by: 'SUPPORT' });
    afterCommit(() => forgetSupportAccess(accessId));
    return updated;
  });
  return { ...accessDto(row, now), mine: true };
}

/**
 * Onaylanmış erişimle panele girer: token'ın taşıyacağı bilgiler. Her giriş platform denetimine yazılır.
 * @param {string} accessId @param {{ id: string, email: string }} platformUser
 */
export async function openAccessSession(accessId, platformUser, now = new Date()) {
  const row = await prisma.supportAccess.findFirst({ where: { id: accessId, platformUserId: platformUser.id }, select: ACCESS_SELECT });
  if (!row) throw new NotFoundError('Destek erişimi bulunamadı');
  if (row.closedAt || supportAccessState(row, now) !== 'ACTIVE') throw new ConflictError('Otel bu erişimi onaylamadı ya da süresi doldu', 'SUPPORT_ACCESS_CLOSED');
  await prisma.platformAudit.create({ data: { who: platformUser.email, action: 'support.opened', hotelId: row.hotelId, after: { accessId } } });
  return { accessId, hotelId: row.hotelId, reason: row.reason, expiresAt: row.expiresAt };
}
