import { SESSION_LIST_LIMIT } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { deviceLabel } from '../../lib/device-label.js';
import { NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import { closeSessions } from '../../lib/sessions.js';
import { writeWithEvents } from '../../lib/write.js';

/**
 * Açık oturumlar (modül 71): kişinin kendi listesi ve yöneticinin gördüğü liste aynı gösterimi kullanır.
 */

/**
 * @param {string} userId
 * @param {string | null} [currentSessionId] isteği yapanın oturumu (listede "bu cihaz")
 */
export async function listSessions(userId, currentSessionId = null) {
  const where = { userId, revokedAt: null, expiresAt: { gt: new Date() } };
  const [rows, total] = await Promise.all([
    prisma.userSession.findMany({
      where,
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'asc' }],
      take: SESSION_LIST_LIMIT,
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true, ssoProvider: true, passkeyId: true, hotel: { select: { name: true } }, pushSubscription: { select: { id: true } } },
    }),
    prisma.userSession.count({ where }),
  ]);
  const items = rows.map((row) => ({
    id: row.id,
    device: deviceLabel(row.userAgent),
    ip: row.ip,
    hotelName: row.hotel.name,
    ssoProvider: row.ssoProvider,
    // Uyarılar bu cihazın kendisine de geliyor mu (modül 73).
    hasPush: row.pushSubscription !== null,
    hasPasskey: row.passkeyId !== null,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    isCurrent: row.id === currentSessionId,
  }));
  // Bu cihaz hep başta.
  return { items: items.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent)), total };
}

/**
 * Kişi kendi oturumunu (ya da bu cihaz dışındakileri) kapatır.
 * @param {{ userId: string, email: string, homeHotelId: string, sessionId: string | null }} auth
 * @param {{ sessionId?: string, exceptSessionId?: string | null }} target
 */
export async function closeOwnSessions(auth, target) {
  // Oturumsuz (eski) token "ötekileri kapat" derse kendi oturumunu ayıramayız; panel anahtarını yenileyip yeniden dener.
  if (!auth.sessionId) throw new UnauthorizedError('Oturum süresi doldu, tekrar giriş yapın');
  const closed = await writeWithEvents((tx, stage, afterCommit) =>
    closeSessions(tx, stage, afterCommit, { userId: auth.userId, hotelId: auth.homeHotelId, reason: 'USER', by: auth.email, ...target }),
  );
  if (target.sessionId && closed.length === 0) throw new NotFoundError('Oturum bulunamadı ya da zaten kapalı');
  return { closed: closed.length };
}
