import { currentActor } from '@hotelos/core';
import { DORM_SCAN_DEBOUNCE_SECONDS, isLateEntry, nextAccessDirection, zonedWallTimeToUtc } from '@hotelos/hotel-contracts';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertDormitory, fullName, loadDormSettings, prisma, stageDormChange } from './shared.js';

/**
 * Giriş-çıkış (modül 65). Kart okuyucu (kapı ekranında USB okuyucu — klavye gibi yazar — ya da turnike açık API'den)
 * veya personelin elle kaydı. Her okutma kayda geçer; reddedilen (kart tanımsız, yurtta yerleşik kaydı yok) dahil.
 *
 * - Yön verilmezse öğrencinin son durumuna göre (içerideyse çıkış).
 * - Yalnız yerleşmiş (rezervasyonu `CHECKED_IN`) kaydı olan öğrenci geçer: kayıt başlamamışsa / bittiyse kart çalışmaz.
 * - Aynı öğrenci `DORM_SCAN_DEBOUNCE_SECONDS` içinde aynı yönde yeniden okutulursa yeni kayıt açılmaz (çift okutma).
 * - Giriş saati sınırından sonraki giriş "geç" işaretlenir; o an süren izni olan dönüşü geç sayılmaz.
 * - Öğrenci satırı kilitli yazılır: aynı anda iki okutma yönü karıştıramaz.
 */

/**
 * @param {string} hotelId
 * @param {{ cardUid?: string | null, studentId?: string | null, direction?: string | null, gate?: string | null, note?: string | null }} input
 * @param {{ method: 'CARD' | 'MANUAL' | 'API', actor?: string, now?: Date }} options
 */
export async function scanAccess(hotelId, input, { method, actor = currentActor(), now = new Date() }) {
  const hotel = await assertDormitory(hotelId);
  const settings = await loadDormSettings(prisma, hotelId);
  const lookup = input.cardUid ? { cardUid: input.cardUid } : { id: input.studentId };
  const found = await prisma.dormStudent.findFirst({ where: { hotelId, ...lookup }, select: { id: true } });

  const outcome = await writeWithEvents(async (tx, stage) => {
    const base = { hotelId, method, cardUid: input.cardUid ?? null, gate: input.gate ?? null, note: input.note ?? null, at: now, recordedBy: actor };
    if (!found) {
      if (!input.cardUid) throw new ValidationError('Öğrenci bulunamadı', { field: 'studentId' });
      const log = await tx.dormAccessLog.create({ data: { ...base, result: 'DENIED', denyReason: 'UNKNOWN_CARD' } });
      await stageDormChange(stage, hotelId, 'ACCESS', log.id);
      return { log, student: null, duplicate: false };
    }
    const [student] = await tx.$queryRaw`SELECT id FROM "DormStudent" WHERE id = ${found.id} AND "hotelId" = ${hotelId} FOR UPDATE`;
    if (!student) throw new ValidationError('Öğrenci bulunamadı', { field: 'studentId' });
    const row = await tx.dormStudent.findFirst({
      where: { id: found.id, hotelId },
      select: {
        id: true,
        presence: true,
        guest: { select: { firstName: true, lastName: true } },
        enrollments: {
          where: { reservation: { status: 'CHECKED_IN' } },
          take: 1,
          select: { reservation: { select: { room: { select: { number: true } } } } },
        },
      },
    });
    const stay = row.enrollments[0] ?? null;
    const summary = { id: row.id, name: fullName(row.guest), bed: stay?.reservation.room?.number ?? null };
    if (!stay) {
      const log = await tx.dormAccessLog.create({ data: { ...base, studentId: row.id, result: 'DENIED', denyReason: 'NO_ACTIVE_STAY' } });
      await stageDormChange(stage, hotelId, 'ACCESS', log.id);
      return { log, student: summary, duplicate: false };
    }
    const direction = input.direction ?? nextAccessDirection(row.presence);
    const recent = await tx.dormAccessLog.findFirst({
      where: { studentId: row.id, result: 'ALLOWED', at: { gte: new Date(now.getTime() - DORM_SCAN_DEBOUNCE_SECONDS * 1000) } },
      orderBy: [{ at: 'desc' }],
    });
    // Çift okutma: az önce geçti. Yön verilmediyse ikinci okutma yönü çevirirdi (girdi → çıktı); turnike yön verdiyse
    // yalnız aynı yön tekrar sayılır (girip hemen çıkmak geçerli iki geçiştir).
    if (recent && (!input.direction || recent.direction === direction)) {
      return { log: recent, student: summary, duplicate: true };
    }
    let late = false;
    if (direction === 'IN' && isLateEntry(now, settings, hotel.timezone)) {
      const onLeave = await tx.dormLeave.findFirst({ where: { studentId: row.id, cancelledAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { id: true } });
      late = !onLeave;
    }
    const log = await tx.dormAccessLog.create({ data: { ...base, studentId: row.id, result: 'ALLOWED', direction, late } });
    await tx.dormStudent.update({ where: { id: row.id }, data: { presence: direction, presenceAt: now } });
    await stageDormChange(stage, hotelId, 'ACCESS', log.id);
    return { log, student: summary, duplicate: false };
  });

  const { log, student, duplicate } = outcome;
  return {
    id: log.id,
    result: log.result,
    reason: log.denyReason,
    direction: log.direction,
    late: log.late,
    at: log.at.toISOString(),
    method: log.method,
    duplicate,
    student,
  };
}

/**
 * Giriş-çıkış kayıtları (en yeni önce). Günler otelin saat dilimindedir.
 * @param {string} hotelId
 * @param {{ from?: string, to?: string, studentId?: string, result?: string, lateOnly?: boolean, cursor?: string, limit: number }} query
 */
export async function listAccessLogs(hotelId, { from, to, studentId, result, lateOnly, cursor, limit }) {
  const hotel = await assertDormitory(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  if (from && to && to < from) throw new ValidationError('Bitiş günü başlangıçtan önce olamaz', { field: 'to' });
  const and = [{ hotelId }];
  if (from) and.push({ at: { gte: zonedWallTimeToUtc(`${from}T00:00`, hotel.timezone) } });
  if (to) {
    const next = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    and.push({ at: { lt: zonedWallTimeToUtc(`${next}T00:00`, hotel.timezone) } });
  }
  if (studentId) and.push({ studentId });
  if (result) and.push({ result });
  if (lateOnly) and.push({ late: true });
  if (after) and.push(olderThan('at', after));
  const rows = await prisma.dormAccessLog.findMany({
    where: { AND: and },
    include: { student: { select: { id: true, guest: { select: { firstName: true, lastName: true } } } } },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      result: row.result,
      reason: row.denyReason,
      direction: row.direction,
      method: row.method,
      gate: row.gate,
      note: row.note,
      late: row.late,
      cardUid: row.cardUid,
      recordedBy: row.recordedBy,
      student: row.student ? { id: row.student.id, name: fullName(row.student.guest) } : null,
    })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.at, id: last.id }) : null,
  };
}
