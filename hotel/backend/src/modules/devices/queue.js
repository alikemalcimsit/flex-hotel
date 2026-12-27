import { randomUUID } from 'node:crypto';
import { currentActor, toIsoDay } from '@hotelos/core';
import {
  DEVICE_ACTION_LABELS,
  DEVICE_WAKEUP_GRACE_MS,
  deviceProvider,
  deviceProviderSelectable,
  deviceSupports,
  utcToZonedWallTime,
  zonedWallTimeToUtc,
} from '@hotelos/hotel-contracts';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { lockWithSharers } from '../rooms/share.js';
import { deviceOptions, extensionOf, isRoommateKey, keyValidity, languageFor, stayDeviceState, STATE_ACTIONS } from './rules.js';
import { logDevice, prisma } from './shared.js';
import { signalQueued } from './signals.js';

/**
 * Donanım kuyruğu (modül 62): konaklama olaylarından ve personelden gelen kart / hat komutları.
 *
 * - **Giriş** → kilitte yeni kart (personelin seçtiği sayı ve kodlayıcı; 0 ise kart yok), santralde hat açılır.
 * - **Çıkış / giriş geri alma** → kartlar iptal, hat kapanır. Henüz cihaza gitmemiş açma komutu varsa iptal edilir (boşa kart
 *   kodlanıp hemen iptal edilmesin).
 * - **Oda değişikliği** (içerideyken) → cihaz taşımayı biliyorsa taşı, bilmiyorsa eski odayı kapat + yeni odayı aç.
 * - **Çıkış geri alma** → kart (misafire yeni kart verilir) ve hat yeniden açılır.
 * - **Oda paylaşımı** (paket C) → kart ve hat odanındır: ikinci misafire kopya kart verilir (yeni kart arkadaşınınkini
 *   geçersiz kılardı), hat ikinci kez açılmaz; biri çıkınca ya da ayrı odaya taşınınca arkadaşının kartı ve hattı kalır,
 *   odayı son çıkan kapatır.
 *
 * Girişi engellemez: komut sıraya girer, gönderim ayrı. Komut anahtarı olayın kimliğinden: aynı olay iki kez gelse de ikinci
 * komut açılmaz. Konaklama satırı kilitlenir (aynı konaklamanın olayları birbirinin durumunu okusun).
 */

const ACTOR = 'device-queue';

/**
 * Komut yazar (anahtar varsa yazmaz).
 * @param {any} tx @param {Function} stage
 * @param {{ hotelId: string, device: any, reservationId: string | null, action: string, payload: Record<string, unknown>, roomNumber?: string | null,
 *   previousRoomNumber?: string | null, key: string, requestedBy: string, nextAttemptAt?: Date, note?: string | null }} input
 */
export async function enqueueCommand(tx, stage, input) {
  const [row] = await tx.deviceCommand.createManyAndReturn({
    data: [
      {
        hotelId: input.hotelId,
        deviceId: input.device.id,
        reservationId: input.reservationId,
        action: input.action,
        status: 'PENDING',
        idempotencyKey: input.key,
        payload: input.payload,
        roomNumber: input.roomNumber ?? null,
        previousRoomNumber: input.previousRoomNumber ?? null,
        nextAttemptAt: input.nextAttemptAt ?? new Date(),
        requestedBy: input.requestedBy,
      },
    ],
    skipDuplicates: true,
  });
  if (!row) return null;
  const room = row.previousRoomNumber ? ` (oda ${row.previousRoomNumber} → ${row.roomNumber})` : row.roomNumber ? ` (oda ${row.roomNumber})` : '';
  await logDevice(tx, { hotelId: input.hotelId, deviceId: input.device.id, commandId: row.id, kind: 'COMMAND', toState: 'PENDING', message: `${DEVICE_ACTION_LABELS[row.action] ?? row.action}${room} sıraya alındı${input.note ? ` — ${input.note}` : ''}`, actor: input.requestedBy });
  await stage('device.command.changed', { hotelId: input.hotelId, commandId: row.id, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action, status: 'PENDING' });
  return row;
}

/** Cihaza gitmemiş komutu iptal eder. @param {any} tx @param {Function} stage @param {any} row @param {string} note @param {string} actor */
export async function cancelPendingCommand(tx, stage, row, note, actor) {
  const { count } = await tx.deviceCommand.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'CANCELLED', nextAttemptAt: null, completedAt: new Date(), errorMessage: note } });
  if (count === 0) return false;
  await logDevice(tx, { hotelId: row.hotelId, deviceId: row.deviceId, commandId: row.id, kind: 'COMMAND', fromState: 'PENDING', toState: 'CANCELLED', message: note, actor });
  await stage('device.command.changed', { hotelId: row.hotelId, commandId: row.id, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action, status: 'CANCELLED' });
  return true;
}

/* ═══════════════ Konaklama bağlamı ═══════════════ */

/** @param {any} tx @param {string} hotelId @param {string} reservationId */
async function loadStay(tx, hotelId, reservationId) {
  const stay = await tx.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: {
      id: true,
      hotelId: true,
      status: true,
      confirmationCode: true,
      checkIn: true,
      checkOut: true,
      room: { select: { number: true } },
      guest: { select: { firstName: true, lastName: true, nationality: true } },
      hotel: { select: { timezone: true, checkOutTime: true } },
    },
  });
  if (!stay) throw new NotFoundError('Rezervasyon bulunamadı');
  return stay;
}

/** Konaklamanın bu cihazdaki komutları (oluşma sırasıyla). @param {any} tx @param {string} hotelId @param {string} reservationId @param {string} deviceId */
const stayCommands = (tx, hotelId, reservationId, deviceId) => tx.deviceCommand.findMany({ where: { hotelId, reservationId, deviceId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

/** Otelin şu anki duvar saati. @param {any} stay @param {Date} [now] */
const nowWall = (stay, now = new Date()) => utcToZonedWallTime(now, stay.hotel.timezone);

const guestName = (stay) => `${stay.guest.firstName} ${stay.guest.lastName}`.trim();

/**
 * Kilit yükü. @param {any} stay @param {any} device
 * @param {{ roomNumber: string, keyCount?: number, encoderCode?: string | null, previousRoomNumber?: string | null }} input
 */
function lockPayload(stay, device, { roomNumber, keyCount, encoderCode, previousRoomNumber = null }) {
  const options = deviceOptions(device.options);
  return {
    roomNumber,
    ...(previousRoomNumber ? { previousRoomNumber } : {}),
    ...keyValidity({ nowWall: nowWall(stay), checkOutDay: toIsoDay(stay.checkOut), checkOutTime: stay.hotel.checkOutTime }),
    keyCount: keyCount ?? Math.max(1, options.defaultKeyCount),
    encoderCode: encoderCode ?? options.encoders[0]?.code ?? null,
    guestName: guestName(stay),
    reservationRef: stay.confirmationCode,
  };
}

/** Santral yükü. @param {any} stay @param {any} device @param {string} roomNumber @param {string | null} [previousRoomNumber] */
function pbxPayload(stay, device, roomNumber, previousRoomNumber = null) {
  const options = deviceOptions(device.options);
  return {
    extension: extensionOf(options, roomNumber),
    roomNumber,
    ...(previousRoomNumber ? { previousExtension: extensionOf(options, previousRoomNumber), previousRoomNumber } : {}),
    guestName: guestName(stay),
    language: languageFor(stay.guest.nationality),
    lineClass: device.config?.defaultLineClass ?? null,
    reservationRef: stay.confirmationCode,
    arrival: `${toIsoDay(stay.checkIn)}T00:00`,
    departure: `${toIsoDay(stay.checkOut)}T00:00`,
  };
}

/**
 * "Aç" komutu (kilitte yeni kart, santralde hat).
 * @param {{ tx: any, stage: Function, stay: any, device: any, key: string, roomNumber: string, keyCount?: number, encoderCode?: string | null, note?: string }} input
 */
function enqueueOpen({ tx, stage, stay, device, key, roomNumber, keyCount, encoderCode, note }) {
  const isLock = device.category === 'LOCK';
  return enqueueCommand(tx, stage, {
    hotelId: device.hotelId,
    device,
    reservationId: stay.id,
    action: STATE_ACTIONS[device.category].open,
    payload: isLock ? lockPayload(stay, device, { roomNumber, keyCount, encoderCode }) : pbxPayload(stay, device, roomNumber),
    roomNumber,
    key,
    requestedBy: ACTOR,
    note,
  });
}

/** "Kapat" komutu (kartları iptal, hattı kapat). @param {{ tx: any, stage: Function, stay: any, device: any, key: string, roomNumber: string, encoderCode?: string | null, note?: string }} input */
function enqueueClose({ tx, stage, stay, device, key, roomNumber, encoderCode = null, note }) {
  const isLock = device.category === 'LOCK';
  const options = deviceOptions(device.options);
  return enqueueCommand(tx, stage, {
    hotelId: device.hotelId,
    device,
    reservationId: stay.id,
    action: STATE_ACTIONS[device.category].close,
    payload: isLock
      ? { roomNumber, reservationRef: stay.confirmationCode, encoderCode: encoderCode ?? options.encoders[0]?.code ?? null }
      : { extension: extensionOf(options, roomNumber), roomNumber, reservationRef: stay.confirmationCode },
    roomNumber,
    key,
    requestedBy: ACTOR,
    note,
  });
}

/**
 * Ortak çerçeve: konaklamada kendiliğinden çalışan açık kilit / santral yoksa atlar; konaklamayı kilitler, durum beklenen
 * değilse (olay gecikmeli işlendi) atlar; yazılan komutları köprüye / bulut çalıştırıcısına haber verir.
 * @param {string} hotelId @param {string} reservationId @param {string} status
 * @param {(ctx: { tx: any, stage: Function, stay: any, device: any, commands: any[] }) => Promise<any[]>} work
 */
async function withStay(hotelId, reservationId, status, work) {
  const devices = (await prisma.device.findMany({ where: { hotelId, isEnabled: true, deletedAt: null, category: { in: ['LOCK', 'PBX'] } }, orderBy: { createdAt: 'asc' } })).filter(
    (device) => deviceOptions(device.options).autoOnStay && deviceProviderSelectable(device.provider),
  );
  if (devices.length === 0) return { posted: false, skipped: 'Açık kilit / santral tanımlı değil' };
  /** @type {any[]} */
  const created = [];
  const message = await writeWithEvents(async (tx, stage) => {
    // Oda arkadaşlarıyla birlikte: aynı anda giren iki misafirin ikisine birden "yeni kart" gitmesin.
    await lockWithSharers(tx, hotelId, reservationId);
    const stay = await loadStay(tx, hotelId, reservationId);
    if (stay.status !== status) return `Konaklama artık bu durumda değil (${stay.status})`;
    for (const device of devices) {
      const rows = await work({ tx, stage, stay, device, commands: await stayCommands(tx, hotelId, reservationId, device.id) });
      for (const row of rows) if (row) created.push({ row, device });
    }
    return `${stay.confirmationCode}: ${created.length} cihaz komutu`;
  });
  signalQueued(created.map(({ device }) => device));
  return { posted: created.length > 0, message };
}

/* ═══════════════ Oda paylaşımı ═══════════════ */

/** Odada girişi yapılmış başka misafir var mı? @param {any} tx @param {any} stay @param {string} roomNumber */
const usedByOthers = async (tx, stay, roomNumber) =>
  (await tx.reservation.count({ where: { hotelId: stay.hotelId, status: 'CHECKED_IN', id: { not: stay.id }, room: { number: roomNumber } } })) > 0;

/**
 * Oda bu cihazda açık mı (kimin adına açıldığına bakmadan)? Son "durum" komutu odayı açtıysa ve sonra başka odaya taşınmadıysa.
 * @param {any} client @param {any} device @param {string} roomNumber
 */
export async function roomIsOpen(client, device, roomNumber) {
  const actions = STATE_ACTIONS[device.category];
  const mine = { hotelId: device.hotelId, deviceId: device.id, status: { not: 'CANCELLED' } };
  const last = await client.deviceCommand.findFirst({ where: { ...mine, roomNumber, action: { in: Object.values(actions) } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { action: true, createdAt: true } });
  if (!last || last.action === actions.close) return false;
  return (await client.deviceCommand.count({ where: { ...mine, previousRoomNumber: roomNumber, action: actions.move, createdAt: { gt: last.createdAt } } })) === 0;
}

/** Odayı bu misafir için açar; arkadaşı içerideyse ve oda zaten açıksa kopya kart (hatta iş yok). @param {Parameters<typeof enqueueOpen>[0]} input */
async function openRoom(input) {
  const { tx, stage, stay, device, key, roomNumber, keyCount, encoderCode } = input;
  if (!(await usedByOthers(tx, stay, roomNumber)) || !(await roomIsOpen(tx, device, roomNumber))) return enqueueOpen(input);
  if (device.category !== 'LOCK') return null;
  return enqueueCommand(tx, stage, {
    hotelId: device.hotelId,
    device,
    reservationId: stay.id,
    action: 'DUPLICATE_KEY',
    payload: { ...lockPayload(stay, device, { roomNumber, keyCount, encoderCode }), roommate: true },
    roomNumber,
    key,
    requestedBy: ACTOR,
    note: 'Oda arkadaşına kopya kart: odadaki kartlar geçerli kalır',
  });
}

/** Misafirin (içerideyken) taşındığı önceki oda; hiç taşınmadıysa null. @param {any} tx @param {any} stay */
async function previousRoomOf(tx, stay) {
  const segment = await tx.roomStaySegment.findFirst({ where: { hotelId: stay.hotelId, reservationId: stay.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { room: { select: { number: true } } } });
  return segment?.room?.number ?? null;
}

/** @param {any} envelope */
const keyOf = (envelope, device, suffix) => `${envelope?.id ?? randomUUID()}:${device.id}:${suffix}`;

/* ═══════════════ Konaklama olayları ═══════════════ */

/**
 * Giriş: kart ve hat. `doorKeys` personelin seçimi (0 = kart verilmedi).
 * @param {{ hotelId: string, reservationId: string, doorKeys?: { count: number, encoderCode: string | null } | null }} payload @param {any} envelope
 */
export function onCheckedIn(payload, envelope) {
  return withStay(payload.hotelId, payload.reservationId, 'CHECKED_IN', async ({ tx, stage, stay, device, commands }) => {
    const roomNumber = stay.room?.number;
    if (!roomNumber) return [];
    const state = stayDeviceState(commands, device.category);
    if (state.activeRoom === roomNumber) return [];
    if (device.category === 'LOCK') {
      const count = payload.doorKeys ? payload.doorKeys.count : deviceOptions(device.options).defaultKeyCount;
      if (count <= 0) return [];
      return [await openRoom({ tx, stage, stay, device, key: keyOf(envelope, device, 'open'), roomNumber, keyCount: count, encoderCode: payload.doorKeys?.encoderCode ?? null })];
    }
    return [await openRoom({ tx, stage, stay, device, key: keyOf(envelope, device, 'open'), roomNumber })];
  });
}

/**
 * Kapanış (çıkış, giriş geri alma): gitmemiş açma iptal; gitmemiş taşıma iptal edilip eski oda kapatılır; aksi hâlde kapat.
 * Oda arkadaşı hâlâ içerideyse oda açık kalır; odayı son çıkan kapatır (kartı arkadaşının adına açılmış olsa da).
 * @param {{ tx: any, stage: Function, stay: any, device: any, commands: any[], envelope: any, note: string }} ctx
 */
async function closeStay({ tx, stage, stay, device, commands, envelope, note }) {
  const actions = STATE_ACTIONS[device.category];
  const { activeRoom, last } = stayDeviceState(commands, device.category);
  let roomNumber = activeRoom ?? stay.room?.number ?? null;
  if (!roomNumber) return [];
  let open = Boolean(activeRoom);
  const pending = open && last.status === 'PENDING';
  const roommateKey = isRoommateKey(last);
  const cancel = (reason) => cancelPendingCommand(tx, stage, last, `${note}; ${reason}`, ACTOR);

  if (await usedByOthers(tx, stay, roomNumber)) {
    if (pending && roommateKey) await cancel('cihaza gitmeden iptal edildi');
    return [];
  }
  if (pending && (last.action === actions.open || roommateKey)) open = !(await cancel('cihaza gitmeden iptal edildi'));
  else if (pending && last.action === actions.move && (await cancel('taşıma yapılmadan iptal edildi'))) roomNumber = last.previousRoomNumber ?? roomNumber;
  if (!open && !(await roomIsOpen(tx, device, roomNumber))) return [];
  return [await enqueueClose({ tx, stage, stay, device, key: keyOf(envelope, device, 'close'), roomNumber, encoderCode: last?.payload?.encoderCode ?? null, note })];
}

/** Çıkış. @param {{ hotelId: string, reservationId: string }} payload @param {any} envelope */
export function onCheckedOut(payload, envelope) {
  return withStay(payload.hotelId, payload.reservationId, 'CHECKED_OUT', (ctx) => closeStay({ ...ctx, envelope, note: 'Çıkış' }));
}

/** Giriş geri alındı (yanlış giriş). @param {{ hotelId: string, reservationId: string }} payload @param {any} envelope */
export function onCheckInReverted(payload, envelope) {
  return withStay(payload.hotelId, payload.reservationId, 'CONFIRMED', (ctx) => closeStay({ ...ctx, envelope, note: 'Giriş geri alındı' }));
}

/** Çıkış geri alındı: gitmemiş kapatma iptal; aksi hâlde yeniden aç (misafire yeni kart). @param {{ hotelId: string, reservationId: string }} payload @param {any} envelope */
export function onCheckOutReverted(payload, envelope) {
  return withStay(payload.hotelId, payload.reservationId, 'CHECKED_IN', async ({ tx, stage, stay, device, commands }) => {
    const actions = STATE_ACTIONS[device.category];
    const { activeRoom, last, lastOpen } = stayDeviceState(commands, device.category);
    const roomNumber = stay.room?.number;
    if (!roomNumber || !last) return [];
    // Oda arkadaşı (paket C) sonradan çıkıp odayı kapatmış olabilir: misafirin eski kartı artık geçmez.
    if (activeRoom && (await roomIsOpen(tx, device, activeRoom))) return [];
    if (last.status === 'PENDING' && last.action === actions.close && (await cancelPendingCommand(tx, stage, last, 'Çıkış geri alındı; cihaza gitmeden iptal edildi', ACTOR))) return [];
    const keyCount = typeof lastOpen?.payload?.keyCount === 'number' ? lastOpen.payload.keyCount : undefined;
    return [await openRoom({ tx, stage, stay, device, key: keyOf(envelope, device, 'reopen'), roomNumber, keyCount, encoderCode: lastOpen?.payload?.encoderCode ?? null, note: device.category === 'LOCK' ? 'Çıkış geri alındı: misafire yeni kart verin' : 'Çıkış geri alındı' })];
  });
}

/**
 * İçerideki konaklamanın odası değişti. Girişte oda verilmesi de bu olayı üretir: o anda komut yoktur → bir şey yapılmaz.
 * @param {{ hotelId: string, reservationId: string, roomNumber: string }} payload @param {any} envelope
 */
export function onRoomAssigned(payload, envelope) {
  return withStay(payload.hotelId, payload.reservationId, 'CHECKED_IN', async ({ tx, stage, stay, device, commands }) => {
    const actions = STATE_ACTIONS[device.category];
    const roomNumber = stay.room?.number;
    const { activeRoom, last, lastOpen } = stayDeviceState(commands, device.category);
    const oldRoom = activeRoom ?? (await previousRoomOf(tx, stay));
    if (!roomNumber || !oldRoom || oldRoom === roomNumber) return [];
    const keyCount = typeof lastOpen?.payload?.keyCount === 'number' ? lastOpen.payload.keyCount : undefined;
    const encoderCode = lastOpen?.payload?.encoderCode ?? null;
    const oldRoomUsed = await usedByOthers(tx, stay, oldRoom);
    if (!activeRoom || oldRoomUsed || isRoommateKey(last) || (await usedByOthers(tx, stay, roomNumber))) {
      return moveSharedRoom({ tx, stage, stay, device, envelope, activeRoom, last, oldRoom, oldRoomUsed, roomNumber, keyCount, encoderCode });
    }
    // Cihaza gitmemiş açma: iptal edip yeni oda için aç.
    if (last.status === 'PENDING' && last.action === actions.open && (await cancelPendingCommand(tx, stage, last, `Oda değişti (${activeRoom} → ${roomNumber}); cihaza gitmeden iptal edildi`, ACTOR))) {
      return [await enqueueOpen({ tx, stage, stay, device, key: keyOf(envelope, device, 'open'), roomNumber, keyCount, encoderCode, note: `Oda değişti (${activeRoom} → ${roomNumber})` })];
    }
    if (deviceSupports(device.provider, device.category === 'LOCK' ? 'moveKey' : 'moveLine')) {
      const isLock = device.category === 'LOCK';
      return [
        await enqueueCommand(tx, stage, {
          hotelId: device.hotelId,
          device,
          reservationId: stay.id,
          action: actions.move,
          payload: isLock ? lockPayload(stay, device, { roomNumber, keyCount, encoderCode, previousRoomNumber: activeRoom }) : pbxPayload(stay, device, roomNumber, activeRoom),
          roomNumber,
          previousRoomNumber: activeRoom,
          key: keyOf(envelope, device, 'move'),
          requestedBy: ACTOR,
        }),
      ];
    }
    // Taşıma yeteneği yok: eski odayı kapat, yeni odayı aç (kilitte misafire yeni kart verilir).
    return [
      await enqueueClose({ tx, stage, stay, device, key: keyOf(envelope, device, 'close'), roomNumber: activeRoom, encoderCode, note: `Oda değişti (${activeRoom} → ${roomNumber})` }),
      await enqueueOpen({ tx, stage, stay, device, key: keyOf(envelope, device, 'open'), roomNumber, keyCount, encoderCode, note: device.category === 'LOCK' ? `Oda değişti: misafire ${roomNumber} için yeni kart verin` : `Oda değişti (${activeRoom} → ${roomNumber})` }),
    ];
  });
}

/**
 * Oda paylaşan (ya da paylaşımdan ayrılan) misafir taşındı. "Taşı" komutu kullanılmaz: eski odada kalan arkadaşın kartını
 * geçersiz kılar. Eski odada kimse kalmadıysa kapatılır, yeni oda açılır (arkadaşı açtıysa kopya kart).
 * @param {any} ctx
 */
async function moveSharedRoom({ tx, stage, stay, device, envelope, activeRoom, last, oldRoom, oldRoomUsed, roomNumber, keyCount, encoderCode }) {
  const isLock = device.category === 'LOCK';
  const oldRoomOpen = await roomIsOpen(tx, device, oldRoom);
  // Bu misafir adına açılmış bir şey yoksa ve oda da kapalıysa (kart verilmemiş, cihaz sonradan eklenmiş) yapılacak iş yok.
  if (!activeRoom && !oldRoomOpen) return [];
  const note = `Oda değişti (${oldRoom} → ${roomNumber})`;
  let closeOld = oldRoomOpen && !oldRoomUsed;
  const pendingOpen = activeRoom && last.status === 'PENDING' && (isRoommateKey(last) || (last.action === STATE_ACTIONS[device.category].open && !oldRoomUsed));
  if (pendingOpen && (await cancelPendingCommand(tx, stage, last, `${note}; cihaza gitmeden iptal edildi`, ACTOR))) closeOld = !oldRoomUsed && (await roomIsOpen(tx, device, oldRoom));
  const rows = [];
  if (closeOld) rows.push(await enqueueClose({ tx, stage, stay, device, key: keyOf(envelope, device, 'close'), roomNumber: oldRoom, encoderCode, note }));
  // Kartı olmayan misafire kart açılmaz; oda telefonu ise odayla gelir.
  if (activeRoom || !isLock) {
    rows.push(await openRoom({ tx, stage, stay, device, key: keyOf(envelope, device, 'open'), roomNumber, keyCount, encoderCode, note: isLock ? `Oda değişti: misafire ${roomNumber} için yeni kart verin` : note }));
  }
  return rows;
}

/* ═══════════════ Personel işlemleri (içerideki misafir) ═══════════════ */

/**
 * İçerideki konaklama ve kategorinin açık cihazı; cihaz istenen yeteneği taşımalı.
 * @param {any} tx @param {string} hotelId @param {string} reservationId @param {'LOCK' | 'PBX'} category @param {string} capability
 */
async function inHouseTarget(tx, hotelId, reservationId, category, capability) {
  await tx.$executeRaw`SELECT "id" FROM "Reservation" WHERE "id" = ${reservationId} FOR UPDATE`;
  const stay = await loadStay(tx, hotelId, reservationId);
  if (stay.status !== 'CHECKED_IN' || !stay.room) throw new ConflictError('Misafir içeride değil; kart / hat işlemi yalnız içerideki konaklamada yapılır', 'NOT_IN_HOUSE');
  const device = await tx.device.findFirst({ where: { hotelId, category, isEnabled: true, deletedAt: null } });
  if (!device) throw new ConflictError(category === 'LOCK' ? 'Açık bir kilit sistemi tanımlı değil (Donanım → Cihazlar)' : 'Açık bir santral tanımlı değil (Donanım → Cihazlar)', 'NO_DEVICE');
  if (!deviceSupports(device.provider, capability)) throw new ConflictError(`${deviceProvider(device.provider)?.label ?? device.provider} bu işlemi desteklemiyor`, 'UNSUPPORTED');
  return { stay, device };
}

/**
 * Kart kopyala (eski kartlar geçerli kalır) ya da yeniden kodla (eski kartlar geçersiz).
 * @param {string} hotelId @param {string} reservationId @param {{ action: 'DUPLICATE_KEY' | 'ENCODE_KEY', keyCount: number, encoderCode: string | null }} input
 */
export async function requestKeys(hotelId, reservationId, input) {
  const actor = currentActor();
  const { row, device } = await writeWithEvents(async (tx, stage) => {
    const { stay, device: lock } = await inHouseTarget(tx, hotelId, reservationId, 'LOCK', input.action === 'ENCODE_KEY' ? 'encodeKey' : 'duplicateKey');
    const options = deviceOptions(lock.options);
    if (input.encoderCode && options.encoders.length > 0 && !options.encoders.some((encoder) => encoder.code === input.encoderCode)) {
      throw new ValidationError('Bu kodlayıcı cihazda tanımlı değil', { field: 'encoderCode' });
    }
    const created = await enqueueCommand(tx, stage, {
      hotelId,
      device: lock,
      reservationId,
      action: input.action,
      payload: lockPayload(stay, lock, { roomNumber: stay.room.number, keyCount: input.keyCount, encoderCode: input.encoderCode }),
      roomNumber: stay.room.number,
      key: `staff:${randomUUID()}`,
      requestedBy: actor,
      note: input.action === 'ENCODE_KEY' ? 'Yeniden kodlama: eski kartlar geçersiz olur' : 'Kopya kart',
    });
    return { row: created, device: lock };
  });
  signalQueued([device]);
  return row;
}

/**
 * Rahatsız etmeyin ya da uyandırma. Uyandırmayı cihaz zamanlamıyorsa komut uyandırma saatinde gönderilir; geç kalırsa çalıştırılmaz.
 * @param {string} hotelId @param {string} reservationId @param {{ action: 'SET_DND', enabled: boolean } | { action: 'WAKEUP_CALL', at: string }} input
 * @param {{ now?: Date }} [options]
 */
export async function phoneAction(hotelId, reservationId, input, { now = new Date() } = {}) {
  const actor = currentActor();
  const { row, device } = await writeWithEvents(async (tx, stage) => {
    const { stay, device: pbx } = await inHouseTarget(tx, hotelId, reservationId, 'PBX', input.action === 'SET_DND' ? 'setDnd' : 'wakeupCall');
    const options = deviceOptions(pbx.options);
    const roomNumber = stay.room.number;
    const base = { extension: extensionOf(options, roomNumber), roomNumber, reservationRef: stay.confirmationCode };
    let payload = { ...base, enabled: input.action === 'SET_DND' ? input.enabled : undefined };
    let nextAttemptAt = now;
    if (input.action === 'WAKEUP_CALL') {
      const at = zonedWallTimeToUtc(input.at, stay.hotel.timezone);
      if (!at || at.getTime() <= now.getTime()) throw new ValidationError('Uyandırma zamanı ileride olmalı', { field: 'at' });
      const notAfter = utcToZonedWallTime(new Date(at.getTime() + DEVICE_WAKEUP_GRACE_MS), stay.hotel.timezone);
      payload = { ...base, at: input.at, notAfter };
      if (!deviceProvider(pbx.provider)?.schedulesWakeup) nextAttemptAt = at;
    }
    const created = await enqueueCommand(tx, stage, { hotelId, device: pbx, reservationId, action: input.action, payload, roomNumber, key: `staff:${randomUUID()}`, requestedBy: actor, nextAttemptAt });
    return { row: created, device: pbx };
  });
  signalQueued([device]);
  return row;
}
