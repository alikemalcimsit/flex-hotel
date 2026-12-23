import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { runWithContext } from '@hotelos/core';
import { DEMO_MAX_EXTEND_DAYS, demoPhase } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { clearAttempts, loginThrottleKey } from '../../lib/login-throttle.js';
import { closeSessions } from '../../lib/sessions.js';
import { writeWithEvents } from '../../lib/write.js';
import { createHotelFromTemplate } from '../chain/hotels.js';
import { createLead } from '../sales/service.js';
import { invalidateDemoState } from './guard.js';
import { sendPlatformMail } from './mailer.js';
import { verificationMail, verifyUrl } from './service.js';

/**
 * Satış ekibinin demo işlemleri (modül 105; platform kimliğiyle): liste, süre uzatma, kapatma, kalıcı otele çevirme,
 * satış kaydına çevirme, doğrulama bağlantısını yeniden üretme. Yazma işlemleri çağıran platform kullanıcısıyla izlenir.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (value) => (value ? value.toISOString() : null);

/** Platform denetim izi: satış ekibinin her yazma işlemi kim, ne, hangi otel olarak kalır. */
const audit = (client, who, action, request, after = null) => client.platformAudit.create({ data: { who, action, hotelId: request.hotelId ?? null, after: { demoRequestId: request.id, ...after } } });

/** @param {Record<string, any>} row @param {Date} now */
function toDto(row, now) {
  const { phase, daysLeft } = demoPhase(row, now);
  return {
    id: row.id,
    status: row.status,
    phase,
    daysLeft,
    name: row.name,
    email: row.email,
    phone: row.phone,
    hotelName: row.hotelName,
    templateKey: row.templateKey,
    roomsBand: row.roomsBand,
    source: row.source,
    hotelId: row.hotelId,
    convertedHotelId: row.convertedHotelId,
    leadId: row.leadId,
    mailStatus: row.mailStatus,
    extendedDays: row.extendedDays,
    createdAt: iso(row.createdAt),
    provisionedAt: iso(row.provisionedAt),
    expiresAt: iso(row.expiresAt),
  };
}

/**
 * @param {{ status?: string, search?: string, limit: number }} query
 */
export async function listDemoRequests({ status, search, limit }, now = new Date()) {
  const where = {
    ...(status ? { status } : {}),
    ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }, { hotelName: { contains: search, mode: 'insensitive' } }] } : {}),
  };
  const rows = await prisma.demoRequest.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
  return { items: rows.map((row) => toDto(row, now)) };
}

async function requireRequest(id) {
  const row = await prisma.demoRequest.findFirst({ where: { id } });
  if (!row) throw new NotFoundError('Demo talebi bulunamadı');
  return row;
}

/**
 * Süreyi uzatır (bitmişse yeniden açar). Hatırlatma sayacı sıfırlanır.
 * @param {string} id @param {number} days @param {string} who
 */
export async function extendDemo(id, days, who, now = new Date()) {
  const request = await requireRequest(id);
  if (!['PROVISIONED', 'EXPIRED'].includes(request.status) || !request.hotelId) throw new ConflictError('Bu demo uzatılamaz', 'DEMO_NOT_EXTENDABLE');
  const base = request.expiresAt && request.expiresAt > now ? request.expiresAt : now;
  const expiresAt = new Date(base.getTime() + Math.min(days, DEMO_MAX_EXTEND_DAYS) * DAY_MS);
  await writeWithEvents(async (tx) => {
    await tx.hotel.update({ where: { id: request.hotelId }, data: { demoExpiresAt: expiresAt } });
    await tx.demoRequest.update({ where: { id }, data: { status: 'PROVISIONED', expiresAt, lastNoticeDays: null, extendedDays: { increment: days } } });
    await recordAudit(tx, { hotelId: request.hotelId, entity: 'DemoRequest', entityId: id, action: 'UPDATE', after: { extendedBy: who, days, expiresAt: expiresAt.toISOString() } });
    await audit(tx, who, 'demo.extended', request, { days, expiresAt: expiresAt.toISOString() });
  });
  invalidateDemoState(request.hotelId);
  return toDto(await requireRequest(id), now);
}

/** Demoyu kapatır (giriş hemen kapanır; veri 30 gün sonra temizlik kuralına girmez — süre bitişi şimdi sayılır). */
export async function closeDemo(id, who, now = new Date()) {
  const request = await requireRequest(id);
  if (['CONVERTED', 'CLOSED', 'PURGED'].includes(request.status)) throw new ConflictError('Bu demo zaten kapalı', 'DEMO_ALREADY_CLOSED');
  await writeWithEvents(async (tx) => {
    if (request.hotelId) await tx.hotel.update({ where: { id: request.hotelId }, data: { demoExpiresAt: now } });
    await tx.demoRequest.update({ where: { id }, data: { status: 'CLOSED', expiresAt: now, verifyTokenHash: null } });
    if (request.hotelId) await recordAudit(tx, { hotelId: request.hotelId, entity: 'DemoRequest', entityId: id, action: 'UPDATE', after: { closedBy: who } });
    await audit(tx, who, 'demo.closed', request);
  });
  if (request.hotelId) invalidateDemoState(request.hotelId);
  return toDto(await requireRequest(id), now);
}

/**
 * Kalıcıya çevirir: demo verisini (rezervasyon, misafir…) taşımaz; ayarları (genel, oda tipi, vergi, sezon, rol matrisi) ve
 * odaları KOPYALAYARAK yeni, demo olmayan bir otel kurar; yöneticiyi oraya taşır; demo kapanır. Abonelik: verilen paket
 * (yoksa demodaki modül listesi, etkin ve süresiz).
 *
 * @param {string} id
 * @param {{ code: string, packageId: string | null }} input
 * @param {string} who
 */
export async function convertDemo(id, { code, packageId }, who, now = new Date()) {
  const request = await requireRequest(id);
  if (!['PROVISIONED', 'EXPIRED'].includes(request.status) || !request.hotelId) throw new ConflictError('Bu demo kalıcıya çevrilemez', 'DEMO_NOT_CONVERTIBLE');
  if (packageId && !(await prisma.licensePackage.findFirst({ where: { id: packageId }, select: { id: true } }))) throw new NotFoundError('Paket bulunamadı');

  const converted = await writeWithEvents(async (tx, stage) => {
    // Eşzamanlı iki "çevir" farklı kodlarla iki otel kurmasın: durum geçişi koşullu ve transaction içinde (ikincisi 0 satır günceller).
    const claim = await tx.demoRequest.updateMany({ where: { id, status: { in: ['PROVISIONED', 'EXPIRED'] } }, data: { status: 'CONVERTED' } });
    if (claim.count !== 1) throw new ConflictError('Bu demo kalıcıya çevrilemez', 'DEMO_NOT_CONVERTIBLE');
    const source = await tx.hotel.findFirst({ where: { id: request.hotelId } });
    if (!source) throw new NotFoundError('Demo oteli bulunamadı');
    const identity = { name: request.hotelName, code, timezone: source.timezone, currency: source.currency, address: source.address, phone: source.phone, email: source.email };
    const { hotel } = await createHotelFromTemplate(tx, { identity, source, copy: ['GENERAL', 'ROOM_TYPES', 'TAXES', 'SEASONS', 'ROLE_MATRIX'], groupId: null });
    await tx.hotel.update({ where: { id: hotel.id }, data: { vertical: source.vertical, checkInTime: source.checkInTime, checkOutTime: source.checkOutTime } });

    const [oldTypes, newTypes, rooms, dormRooms, piers] = await Promise.all([
      tx.roomType.findMany({ where: { hotelId: source.id, deletedAt: null }, select: { id: true, code: true } }),
      tx.roomType.findMany({ where: { hotelId: hotel.id }, select: { id: true, code: true } }),
      tx.room.findMany({ where: { hotelId: source.id, deletedAt: null }, select: { id: true, number: true, floor: true, roomTypeId: true, dormRoomId: true, bedLabel: true } }),
      tx.dormRoom.findMany({ where: { hotelId: source.id, deletedAt: null }, select: { id: true, number: true, floor: true, block: true, gender: true, notes: true } }),
      tx.marinaPier.findMany({ where: { hotelId: source.id, deletedAt: null }, select: { id: true, code: true, name: true, notes: true } }),
    ]);
    const newIdByCode = new Map(newTypes.map((type) => [type.code, type.id]));
    const codeByOldId = new Map(oldTypes.map((type) => [type.id, type.code]));

    // Yurt odaları ve iskeleler de taşınır: yatak / bağlama yeri çekirdek odaya bağlıdır; düz oda kopyası yatak ve iskele
    // planında görünmez ama ön büroda satılabilir sayılırdı.
    const newDormIds = new Map();
    for (const room of dormRooms) {
      const created = await tx.dormRoom.create({ data: { hotelId: hotel.id, number: room.number, floor: room.floor, block: room.block, gender: room.gender, notes: room.notes, createdBy: who }, select: { id: true } });
      newDormIds.set(room.id, created.id);
    }
    const newPierIds = new Map();
    for (const pier of piers) {
      const created = await tx.marinaPier.create({ data: { hotelId: hotel.id, code: pier.code, name: pier.name, notes: pier.notes, createdBy: who }, select: { id: true } });
      newPierIds.set(pier.id, created.id);
    }
    const copiedRooms = await tx.room.createManyAndReturn({
      data: rooms.map((room) => ({
        hotelId: hotel.id,
        number: room.number,
        floor: room.floor,
        roomTypeId: newIdByCode.get(codeByOldId.get(room.roomTypeId)),
        dormRoomId: room.dormRoomId ? (newDormIds.get(room.dormRoomId) ?? null) : null,
        bedLabel: room.dormRoomId && newDormIds.has(room.dormRoomId) ? room.bedLabel : null,
      })),
      select: { id: true, number: true },
    });
    if (piers.length > 0) {
      const newRoomIdByNumber = new Map(copiedRooms.map((room) => [room.number, room.id]));
      const numberByOldRoomId = new Map(rooms.map((room) => [room.id, room.number]));
      const berths = await tx.marinaBerth.findMany({ where: { hotelId: source.id, deletedAt: null, pierId: { in: [...newPierIds.keys()] } } });
      await tx.marinaBerth.createMany({
        data: berths
          .filter((berth) => newRoomIdByNumber.has(numberByOldRoomId.get(berth.roomId)))
          .map((berth) => ({
            roomId: newRoomIdByNumber.get(numberByOldRoomId.get(berth.roomId)),
            hotelId: hotel.id,
            pierId: newPierIds.get(berth.pierId),
            number: berth.number,
            sortKey: berth.sortKey,
            maxLength: berth.maxLength,
            maxBeam: berth.maxBeam,
            maxDraft: berth.maxDraft,
            powerAmps: berth.powerAmps,
            hasWater: berth.hasWater,
            electricMeterNo: berth.electricMeterNo,
            waterMeterNo: berth.waterMeterNo,
            notes: berth.notes,
          })),
      });
    }

    if (packageId) {
      await tx.hotelSubscription.update({ where: { hotelId: hotel.id }, data: { packageId, extraModules: [], removedModules: [], status: 'ACTIVE', trialEndsAt: null, validTo: null, updatedBy: who } });
    }
    await tx.user.updateMany({ where: { hotelId: source.id, isActive: true }, data: { hotelId: hotel.id } });
    await tx.hotel.update({ where: { id: source.id }, data: { demoExpiresAt: now } });
    await tx.demoRequest.update({ where: { id }, data: { convertedHotelId: hotel.id, expiresAt: now } });
    await recordAudit(tx, { hotelId: hotel.id, entity: 'Hotel', entityId: hotel.id, action: 'CREATE', after: { convertedFromDemo: id, by: who, rooms: rooms.length, dormRooms: dormRooms.length, piers: piers.length } });
    await stage('demo.converted', { hotelId: source.id, demoRequestId: id, convertedHotelId: hotel.id });
    await audit(tx, who, 'demo.converted', request, { convertedHotelId: hotel.id, code, packageId });
    return hotel;
  }, { timeout: 30_000 });
  invalidateDemoState(request.hotelId);
  return { ...toDto(await requireRequest(id), now), convertedHotelCode: converted.code };
}

/**
 * Satış kaydına (36'nın CRM'i) çevirir: kayıt `DEMO_SALES_HOTEL_ID` ile gösterilen otelin satış panosuna düşer.
 * @param {string} id @param {string} who
 */
export async function demoToLead(id, who) {
  const salesHotelId = process.env.DEMO_SALES_HOTEL_ID;
  if (!salesHotelId) throw new ConflictError('Satış oteli ayarlanmamış (DEMO_SALES_HOTEL_ID)', 'SALES_HOTEL_NOT_SET');
  const request = await requireRequest(id);
  if (request.leadId) throw new ConflictError('Bu talep zaten satış kaydına çevrildi', 'LEAD_EXISTS');
  if (request.status === 'PURGED') throw new ConflictError('Kişisel veri temizlendi', 'DEMO_PURGED');
  // Çift kayıt olmasın: önce kaydı "açılıyor" diye koşullu işaretle, sonra oluştur (başarısızsa geri al).
  const claim = await prisma.demoRequest.updateMany({ where: { id, leadId: null }, data: { leadId: 'PENDING' } });
  if (claim.count !== 1) throw new ConflictError('Bu talep zaten satış kaydına çevrildi', 'LEAD_EXISTS');
  let lead;
  try {
    lead = await runWithContext({ actor: `platform · ${who}` }, () =>
    createLead(salesHotelId, { name: request.name, company: request.hotelName, phone: request.phone, email: request.email, source: 'WEB', notes: `Demo talebi (${request.templateKey}, ${request.roomsBand} oda). Kaynak: ${request.source ?? 'site'}.` }),
    );
  } catch (error) {
    await prisma.demoRequest.updateMany({ where: { id, leadId: 'PENDING' }, data: { leadId: null } });
    throw error;
  }
  await prisma.demoRequest.update({ where: { id }, data: { leadId: lead.id } });
  await audit(prisma, who, 'demo.lead_created', request, { leadId: lead.id, salesHotelId });
  return toDto(await requireRequest(id));
}

/**
 * Doğrulama bağlantısını yeniden üretir (posta gitmediyse satış ekibi bağlantıyı elle iletir). Bağlantı yalnız bu yanıtta
 * görünür; veritabanında özeti durur.
 * @param {string} id
 */
export async function reissueVerification(id, who, logger = null, now = new Date()) {
  const request = await requireRequest(id);
  if (request.status !== 'PENDING_VERIFICATION') throw new ConflictError('Talep zaten doğrulandı ya da kapandı', 'DEMO_NOT_PENDING');
  const token = randomBytes(32).toString('base64url');
  await prisma.demoRequest.update({ where: { id }, data: { verifyTokenHash: createHash('sha256').update(token).digest('hex'), verifyExpiresAt: new Date(now.getTime() + 24 * 3_600_000) } });
  const mailStatus = await sendPlatformMail(verificationMail(request, token), logger);
  await prisma.demoRequest.update({ where: { id }, data: { mailStatus } });
  await audit(prisma, who, 'demo.verification_reissued', request, { mailStatus });
  return { verifyUrl: verifyUrl(token), mailStatus };
}

/**
 * Demo yöneticisinin parolasını sıfırlar (giriş bilgisi yanıtı kaybolduysa / e-posta gitmediyse). Yeni parola yalnız bu
 * yanıtta görünür; veritabanında özeti durur.
 * @param {string} id @param {string} who
 */
export async function resetDemoPassword(id, who) {
  const request = await requireRequest(id);
  if (!['PROVISIONED', 'EXPIRED'].includes(request.status) || !request.hotelId) throw new ConflictError('Bu demonun parolası sıfırlanamaz', 'DEMO_NOT_ACTIVE');
  const user = await prisma.user.findFirst({ where: { hotelId: request.hotelId, role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' } });
  if (!user) throw new NotFoundError('Demo yöneticisi bulunamadı');
  const password = randomBytes(12).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 10);
  // Yeni şifre tek başına yetsin: açık oturumlar kapanır, kurulmuş iki adımlı giriş ve deneme kilidi kalkar.
  await writeWithEvents(async (tx, stage, afterCommit) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date() } });
    await closeSessions(tx, stage, afterCommit, { userId: user.id, hotelId: user.hotelId, reason: 'PASSWORD_CHANGED', by: who });
    await tx.userTwoFactor.deleteMany({ where: { userId: user.id } });
    await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
  });
  await clearAttempts(loginThrottleKey(user.email));
  await audit(prisma, who, 'demo.password_reset', request);
  return { email: user.email, password };
}
