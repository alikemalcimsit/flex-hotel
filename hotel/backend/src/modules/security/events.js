import { SECURITY_EVENT_GROUPS, SECURITY_EVENT_NAMES } from '@hotelos/hotel-contracts';
import { Prisma } from '@prisma/client';
import { prisma, prismaUnfiltered } from '../../db.js';
import { encodeCursor, parseCursor } from '../../lib/cursor.js';
import { deviceLabel } from '../../lib/device-label.js';
import { sqlTimestamp } from '../../lib/sql-time.js';

/**
 * Güvenlik olayları ekranı (modül 71): olay günlüğündeki `security.*` kayıtları, kişi adı ve cihazla birlikte.
 *
 * Olay günlüğü çok büyüktür ve güvenlik olayı içinde azdır; kısmi index (`EventLog_security_idx`) yalnız bu olayları tutar. Index
 * koşulu sorguda aynen yazılmalı: parametre olarak verilirse PostgreSQL kısmi index'i kullanamaz.
 */

const SECURITY_ONLY = Prisma.raw(`"name" LIKE 'security.%'`);

/** Olayı yapan yerine olayın KİŞİSİ; yapan ayrıca `actor`'dadır. */
const idsOf = (rows, key) => [...new Set(rows.map((row) => row.payload?.[key]).filter((id) => typeof id === 'string'))];

/**
 * @param {string} hotelId
 * @param {{ group?: keyof typeof SECURITY_EVENT_GROUPS, cursor?: string, limit: number }} query
 */
export async function listSecurityEvents(hotelId, { group, cursor: raw, limit }) {
  const cursor = parseCursor(raw);
  const names = group ? SECURITY_EVENT_GROUPS[group] : SECURITY_EVENT_NAMES;
  const older = cursor
    ? Prisma.sql`AND "occurredAt" <= ${sqlTimestamp(cursor.at)} AND ("occurredAt" < ${sqlTimestamp(cursor.at)} OR "id" < ${cursor.id})`
    : Prisma.empty;
  const rows = await prisma.$queryRaw`
    SELECT "id", "name", "payload", "actor", "occurredAt" FROM "EventLog"
    WHERE "hotelId" = ${hotelId} AND ${SECURITY_ONLY} AND "deletedAt" IS NULL AND "name" = ANY(${[...names]}::text[]) ${older}
    ORDER BY "occurredAt" DESC, "id" DESC
    LIMIT ${limit + 1}`;
  const page = rows.slice(0, limit);
  const emails = [...new Set(page.map((row) => row.actor).filter((actor) => actor.includes('@') && !actor.includes(' ')))];
  const [people, actors, sessions] = await Promise.all([
    // Pasife alınmış ya da silinmiş kişinin adı da görünsün.
    prismaUnfiltered.user.findMany({ where: { id: { in: idsOf(page, 'userId') } }, select: { id: true, name: true, email: true } }),
    prismaUnfiltered.user.findMany({ where: { email: { in: emails } }, select: { email: true, name: true } }),
    // Cihaz ve IP olayda değil oturumda durur; oturum kaydı 90 gün sonra silinince burada da görünmez.
    prisma.userSession.findMany({ where: { id: { in: idsOf(page, 'sessionId') } }, select: { id: true, ip: true, userAgent: true } }),
  ]);
  const personById = new Map(people.map((person) => [person.id, person]));
  const nameByEmail = new Map(actors.map((person) => [person.email, person.name]));
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const last = page.at(-1);
  return {
    items: page.map((row) => {
      const { hotelId: _hotel, userId, sessionId, sessionIds, accessId: _access, ...detail } = row.payload;
      const session = sessionById.get(sessionId);
      return {
        id: row.id,
        name: row.name,
        at: row.occurredAt.toISOString(),
        actor: row.actor,
        actorName: nameByEmail.get(row.actor) ?? null,
        person: userId ? (personById.get(userId) ?? null) : null,
        device: session ? { ip: session.ip, name: deviceLabel(session.userAgent) } : null,
        detail: { ...detail, ...(sessionIds ? { sessions: sessionIds.length } : {}) },
      };
    }),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.occurredAt, id: last.id }) : null,
  };
}
