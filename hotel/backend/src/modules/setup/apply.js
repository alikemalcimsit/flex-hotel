import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SETUP_STEP_SCHEMAS, setupModuleProblems, setupRoomsProblem, setupTemplate } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, ForbiddenError, ValidationError } from '../../lib/errors.js';
import { getEffectiveModules } from '../licensing/service.js';
import { isValidTimeZone } from '../settings/rules.js';

/**
 * Kurulum taslağını otele uygular (modül 105). Tek transaction'da çağrılır; çağıran yazma kilidini ve oturum geçişini
 * yönetir. Kurulum yalnız BOŞ otelde (oda tipi ve oda yok) yapılır — dolu otelin ayarlarını ezmesin.
 */

const AT = (day) => new Date(`${day}T00:00:00.000Z`);
const BCRYPT_ROUNDS = 10;
const newPassword = () => randomBytes(12).toString('base64url');

/** Taslakta olması zorunlu adımlar. Sezon ve modül adımları atlanabilir. */
const REQUIRED_STEPS = Object.freeze(['TYPE', 'HOTEL', 'ROOMS']);

/**
 * Kayıtlı adım girdilerini şemalarından yeniden geçirir (taslak veritabanında durur; uygularken güvenme).
 * @param {Record<string, unknown>} draft
 */
export function parseDraft(draft) {
  const parsed = {};
  for (const [step, schema] of Object.entries(SETUP_STEP_SCHEMAS)) {
    if (draft[step] === undefined) continue;
    const result = schema.safeParse(draft[step]);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new ValidationError(`Kurulum taslağı geçersiz (${step}): ${issue.message}`, { step, issues: result.error.issues });
    }
    parsed[step] = result.data;
  }
  const missing = REQUIRED_STEPS.filter((step) => parsed[step] === undefined);
  if (missing.length > 0) throw new ValidationError(`Kurulum için eksik adımlar: ${missing.join(', ')}`, { missing });
  return parsed;
}

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export async function isHotelEmpty(tx, hotelId) {
  const [types, rooms] = await Promise.all([
    tx.roomType.count({ where: { hotelId, deletedAt: null } }),
    tx.room.count({ where: { hotelId, deletedAt: null } }),
  ]);
  return types === 0 && rooms === 0;
}

/**
 * Seçilen modüller bu tesis türüyle kurulabilir mi; kiracı kendi kurulumunda lisansının dışına çıkamaz.
 * @returns {Promise<string[]>} seçilen modüller
 */
async function resolveModules({ hotelId, vertical, template, parsed, grantModules }) {
  const selected = parsed.MODULES?.modules ?? (grantModules ? [...template.suggestedModules] : []);
  const problems = setupModuleProblems(vertical, selected);
  if (problems.length > 0) throw new ValidationError(problems[0].message, { problems });
  if (!grantModules && selected.length > 0) {
    const licensed = new Set(await getEffectiveModules(hotelId));
    const outside = selected.filter((key) => !licensed.has(key));
    if (outside.length > 0) {
      throw new ForbiddenError(`Lisansınızda olmayan modül seçildi: ${outside.join(', ')}`);
    }
  }
  return selected;
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<unknown>} stage
 * @param {{ hotel: { id: string, settings: unknown }, session: { id: string, draft: unknown }, actorEmail: string, grantModules?: boolean, canManageUsers?: boolean }} input
 * @returns {Promise<{ roomTypes: number, rooms: number, seasons: number, users: number, modules: string[], credentials: { name: string, email: string, role: string, password: string }[] }>}
 *   `credentials` üretilen parolaları taşır: yalnız yanıta konur, denetim izine / olaya YAZILMAZ.
 */
export async function applySetupDraft(tx, stage, { hotel, session, actorEmail, grantModules = false, canManageUsers = false }) {
  const hotelId = hotel.id;
  if (!(await isHotelEmpty(tx, hotelId))) throw new ConflictError('Bu otelde oda tipi ya da oda var; sihirbaz yalnız boş otelde kurar', 'HOTEL_NOT_EMPTY');

  const parsed = parseDraft(/** @type {Record<string, unknown>} */ (session.draft ?? {}));
  const template = setupTemplate(parsed.TYPE.templateKey);
  // Tür sonradan değiştiyse taslaktaki odalar yeni türe uymayabilir.
  const roomsProblem = setupRoomsProblem(template.vertical, parsed.ROOMS.rooms);
  if (roomsProblem) throw new ValidationError(roomsProblem, { step: 'ROOMS' });
  const identity = parsed.HOTEL;
  if (!isValidTimeZone(identity.timezone)) throw new ValidationError('Geçersiz saat dilimi', { field: 'timezone' });
  const modules = await resolveModules({ hotelId, vertical: template.vertical, template, parsed, grantModules });
  const people = parsed.USERS?.users ?? [];
  if (people.length > 0 && !canManageUsers) throw new ForbiddenError('Kullanıcı açmak için kullanıcı yönetme izni gerekir');
  if (people.length > 0) {
    const taken = await tx.user.findMany({ where: { email: { in: people.map((person) => person.email) } }, select: { email: true } });
    // Adresler listelenmez: başka otellerin kullanıcı e-postalarını deneme-yanılmayla öğrenmek için bir kapı olmasın.
    if (taken.length > 0) throw new ConflictError('Bazı e-posta adresleri başka bir hesapta kullanılıyor; farklı adresler girin', 'EMAIL_IN_USE');
  }

  await tx.hotel.update({
    where: { id: hotelId },
    data: {
      name: identity.name,
      address: identity.address,
      phone: identity.phone,
      email: identity.email,
      timezone: identity.timezone,
      currency: identity.currency,
      checkInTime: identity.checkInTime,
      checkOutTime: identity.checkOutTime,
      vertical: template.vertical,
      settings: { ...(hotel.settings && typeof hotel.settings === 'object' ? hotel.settings : {}), setup: { templateKey: template.key, modules, sessionId: session.id } },
    },
  });

  const types = await tx.roomType.createManyAndReturn({
    data: parsed.ROOMS.roomTypes.map((type) => ({ hotelId, code: type.code, name: type.name, capacityAdults: type.capacityAdults, capacityChildren: type.capacityChildren, basePrice: type.basePrice, description: type.description || null })),
    select: { id: true, code: true, name: true },
  });
  const typeIdByCode = new Map(types.map((type) => [type.code, type.id]));
  const rooms = await tx.room.createManyAndReturn({
    data: parsed.ROOMS.rooms.map((room) => ({ hotelId, number: room.number, floor: room.floor, roomTypeId: typeIdByCode.get(room.roomTypeCode) })),
    select: { id: true, number: true, roomTypeId: true },
  });

  const taxes = await tx.tax.createManyAndReturn({
    data: template.taxes.map((tax) => ({ hotelId, name: tax.name, rate: tax.rate, isIncluded: tax.isIncluded, appliesTo: [...tax.appliesTo] })),
    select: { id: true, name: true },
  });
  const seasons = parsed.SEASONS
    ? await tx.season.createManyAndReturn({
        data: parsed.SEASONS.rows.map((row) => ({ hotelId, name: row.name, startDate: AT(row.startDate), endDate: AT(row.endDate), multiplier: row.multiplier })),
        select: { id: true, name: true },
      })
    : [];

  const credentials = [];
  for (const person of people) {
    const password = newPassword();
    await tx.user.create({ data: { hotelId, email: person.email, name: person.name, role: person.role, passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) } });
    credentials.push({ name: person.name, email: person.email, role: person.role, password });
  }

  if (grantModules && modules.length > 0) {
    const existing = await tx.hotelSubscription.findFirst({ where: { hotelId }, select: { id: true, extraModules: true } });
    if (existing) {
      await tx.hotelSubscription.update({ where: { id: existing.id }, data: { extraModules: [...new Set([...existing.extraModules, ...modules])], updatedBy: actorEmail } });
    } else {
      await tx.hotelSubscription.create({ data: { hotelId, packageId: null, extraModules: modules, status: 'ACTIVE', updatedBy: actorEmail } });
    }
  }

  await recordAudit(tx, {
    hotelId,
    entity: 'Hotel',
    entityId: hotelId,
    action: 'UPDATE',
    after: { setup: { templateKey: template.key, roomTypes: types.length, rooms: rooms.length, seasons: seasons.length, users: people.map((person) => ({ email: person.email, role: person.role })), modules } },
  });

  await stage('settings.hotel.updated', { hotelId, changedFields: ['name', 'timezone', 'currency', 'checkInTime', 'checkOutTime', 'vertical'] });
  for (const type of types) await stage('settings.roomType.created', { hotelId, id: type.id, label: type.name });
  for (const tax of taxes) await stage('settings.tax.created', { hotelId, id: tax.id, label: tax.name });
  for (const season of seasons) await stage('settings.season.created', { hotelId, id: season.id, label: season.name });
  // Oda başına olay yağdırmak yerine ilki: müsaitlik önbelleği ve canlı ekranlar tür bazında tazelenir.
  if (rooms[0]) await stage('inventory.room.created', { hotelId, id: rooms[0].id, label: rooms[0].number, roomTypeId: rooms[0].roomTypeId });
  if (grantModules && modules.length > 0) await stage('license.changed', { hotelId, reason: 'SUBSCRIPTION_CHANGED' });
  await stage('setup.completed', { hotelId, sessionId: session.id, templateKey: template.key, roomTypes: types.length, rooms: rooms.length, seasons: seasons.length, modulesGranted: grantModules && modules.length > 0 });

  return { roomTypes: types.length, rooms: rooms.length, seasons: seasons.length, users: credentials.length, modules, credentials };
}
