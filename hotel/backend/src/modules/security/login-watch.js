import { LOGIN_SPRAY_ACCOUNTS, LOGIN_SPRAY_WINDOW_MINUTES, PERMISSIONS } from '@hotelos/hotel-contracts';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';

/**
 * Şüpheli giriş uyarıları (modül 71). Hatalı denemenin olayıyla aynı işlemde çalışır:
 *
 * - hesap kilitlendiyse: "X'in hesabında çok sayıda hatalı giriş",
 * - kısa sürede birçok farklı hesapta hata varsa: biri hesapları tek tek deniyor olabilir.
 */

const SECURITY_LINK = '/ayarlar/guvenlik-olaylari';
const MINUTE_MS = 60_000;

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ id: string, name: string, hotelId: string }} user
 * @param {{ failures: number, lockedUntil: Date | null }} attempt
 */
export async function raiseLoginAlerts(tx, stage, user, attempt, now = new Date()) {
  const { hotelId } = user;
  const common = { hotelId, kind: 'SECURITY', link: SECURITY_LINK, permission: PERMISSIONS.USERS_MANAGE };
  if (attempt.lockedUntil) {
    await raiseStaffAlert(tx, stage, {
      ...common,
      severity: 'WARNING',
      title: `${user.name}: art arda ${attempt.failures} hatalı giriş, hesap bekletiliyor`,
      body: 'Kendisi değilse şifresini değiştirin. Kendisiyse Kullanıcılar ekranından kilidi açabilirsiniz.',
      entityType: 'User',
      entityId: user.id,
      dedupeKey: `security-login:${user.id}`,
    });
  }
  const since = sqlTimestamp(new Date(now.getTime() - LOGIN_SPRAY_WINDOW_MINUTES * MINUTE_MS));
  const [{ accounts }] = await tx.$queryRaw`
    SELECT COUNT(DISTINCT "payload"->>'userId')::int AS accounts FROM "EventLog"
    WHERE "hotelId" = ${hotelId} AND "name" = 'security.login.failed' AND "occurredAt" >= ${since}`;
  if (accounts < LOGIN_SPRAY_ACCOUNTS) return;
  await raiseStaffAlert(tx, stage, {
    ...common,
    severity: 'CRITICAL',
    title: `${LOGIN_SPRAY_WINDOW_MINUTES} dakikada ${accounts} farklı hesapta hatalı giriş`,
    body: 'Biri hesapları tek tek deniyor olabilir. İki adımlı girişi olmayan kişilerden kurmalarını isteyin.',
    dedupeKey: 'security-login-spray',
  });
}
