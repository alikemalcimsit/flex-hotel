import { randomBytes } from 'node:crypto';
import { demoPhase } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { writeWithEvents } from '../../lib/write.js';
import { startRecurringJobs } from '../../lib/recurring.js';
import { invalidateDemoState } from './guard.js';
import { panelUrl } from '../../lib/panel-url.js';
import { sendPlatformMail } from './mailer.js';

/**
 * Demo yaşam döngüsü (modül 105): süre hatırlatması (3 / 1 gün), süre sonu (giriş kapanır), temizlik (süre bitişinden
 * 30 gün sonra kişisel veri anonimleştirilir) ve doğrulanmamış taleplerin temizliği. Saatlik iş; her adım idempotenttir.
 */

const SWEEP_INTERVAL_MS = 60 * 60_000;
/** Doğrulanmamış talebin kişisel verisi, bağlantı süresi bittikten bu kadar gün sonra silinir. */
const UNVERIFIED_SCRUB_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const SCRUBBED = 'silindi';

/** @param {{ name: string, email: string, hotelName: string }} to @param {number} daysLeft @param {string} expiresAt */
export function noticeMail(to, daysLeft, expiresAt) {
  return {
    to: to.email,
    subject: daysLeft <= 1 ? 'FlexHotel demonuz yarın bitiyor' : `FlexHotel demonuzun bitmesine ${daysLeft} gün kaldı`,
    text: `Merhaba ${to.name},\n\n${to.hotelName} demo hesabınız ${expiresAt.slice(0, 10)} tarihinde kapanacak. Devam etmek ya da süreyi uzatmak için bu e-postayı yanıtlayın; ekibimiz sizinle iletişime geçsin.\n\nGiriş: ${panelUrl()}/login\n\nFlexAI`,
  };
}

/**
 * Süresi bitmiş demonun kişisel verisini anonimleştirir: kullanıcılar (e-posta, ad, parola, oturumlar), misafir kartları,
 * otel iletişim bilgisi ve talep kaydı. Satırlar silinmez (yabancı anahtarlar); otel `deletedAt` ile kapanır. Demo
 * kullanıcısının kendi girdiği serbest metinler (not alanları) anonimleştirilmez — örnek veri uydurmadır.
 *
 * @param {{ id: string, hotelId: string | null }} request
 * @param {Date} now
 */
export async function purgeDemo(request, now = new Date()) {
  await prisma.$transaction(async (tx) => {
    if (request.hotelId) {
      const users = await tx.user.findMany({ where: { hotelId: request.hotelId }, select: { id: true } });
      for (const user of users) {
        await tx.user.update({ where: { id: user.id }, data: { email: `silindi-${user.id}@demo.invalid`, name: 'Silindi', passwordHash: randomBytes(24).toString('hex'), isActive: false, deletedAt: now } });
      }
      const owned = { where: { userId: { in: users.map((user) => user.id) } } };
      // Oturum silinince yenileme anahtarları da gider (cihaz ve IP dahil iz kalmaz).
      await tx.userSession.deleteMany(owned);
      await tx.refreshToken.deleteMany(owned);
      await tx.userTwoFactor.deleteMany(owned);
      await tx.userRecoveryCode.deleteMany(owned);
      await tx.userSsoIdentity.deleteMany(owned);
      // Destek erişiminde onaylayanın e-postası, güvenlik uyarısında kişinin adı durur (bakış kayıtları erişimle birlikte silinir).
      await tx.supportAccess.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.staffAlert.deleteMany({ where: { hotelId: request.hotelId, kind: { in: ['SECURITY', 'PRIVACY'] } } });
      // KVKK başvurusu: başvuranın adı, iletişimi ve metni; tutanakta ve kuralda kullanıcının e-postası.
      await tx.dataErasureRecord.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.privacyRequest.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.hotelPrivacyPolicy.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.guest.updateMany({
        where: { hotelId: request.hotelId },
        data: { firstName: 'Silindi', lastName: 'Silindi', phone: null, email: null, idNumber: null, birthDate: null, birthPlace: null, fatherName: null, motherName: null, notes: null, deletedAt: now },
      });
      // Kişisel veri taşıyabilen kayıtlar: denetim izi (kullanıcı DTO'ları: e-posta / ad), olay günlüğü (yük), rezervasyon
      // notları. Satırlar değil içerik silinir; otel kapanır.
      await tx.auditLog.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.eventLog.deleteMany({ where: { hotelId: request.hotelId } });
      await tx.reservation.updateMany({ where: { hotelId: request.hotelId }, data: { notes: null } });
      await tx.hotel.update({ where: { id: request.hotelId }, data: { name: 'Silinmiş demo', address: null, phone: null, email: null, settings: {}, deletedAt: now } });
    }
    // Satış kaydına kopyalanan iletişim bilgisi de (kişi satış ilişkisine girmediyse) anonimleşir.
    if (request.leadId) {
      await tx.lead.updateMany({ where: { id: request.leadId, status: { in: ['NEW', 'LOST'] } }, data: { name: SCRUBBED, company: null, phone: null, email: null, notes: null } });
    }
    await tx.demoRequest.update({
      where: { id: request.id },
      data: { status: 'PURGED', purgedAt: now, name: SCRUBBED, email: SCRUBBED, phone: SCRUBBED, hotelName: SCRUBBED, ip: null, verifyTokenHash: null },
    });
  });
  if (request.hotelId) invalidateDemoState(request.hotelId);
}

/**
 * Bir turluk bakım. Çıktı sayıları testte ve günlükte işe yarar.
 * @param {{ now?: Date, logger?: any }} [options]
 */
export async function sweepDemos({ now = new Date(), logger = null } = {}) {
  const result = { notices: 0, expired: 0, purged: 0, scrubbedUnverified: 0 };

  const live = await prisma.demoRequest.findMany({ where: { status: { in: ['PROVISIONED', 'EXPIRED', 'CLOSED'] } } });
  for (const request of live) {
    const { phase, daysLeft, notice } = demoPhase(request, now);
    try {
      if (phase === 'PURGE_DUE') {
        await purgeDemo(request, now);
        result.purged += 1;
      } else if (phase === 'EXPIRED' && request.status === 'PROVISIONED') {
        await writeWithEvents(async (tx, stage) => {
          await tx.demoRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED' } });
          await stage('demo.expired', { hotelId: request.hotelId, demoRequestId: request.id });
        });
        invalidateDemoState(request.hotelId);
        result.expired += 1;
      } else if (phase === 'ACTIVE' && notice !== null) {
        // Önce işaretle (aynı eşik bir daha gönderilmesin), sonra gönder: posta düşerse de tekrar yağmaz.
        await writeWithEvents(async (tx, stage) => {
          await tx.demoRequest.update({ where: { id: request.id }, data: { lastNoticeDays: notice } });
          await stage('demo.expiring', { hotelId: request.hotelId, demoRequestId: request.id, daysLeft });
        });
        await sendPlatformMail(noticeMail(request, daysLeft, request.expiresAt.toISOString()), logger);
        result.notices += 1;
      }
    } catch (error) {
      // Bir talebin hatası (ör. temizlikte beklenmeyen bir kısıt) bütün turu durdurmasın; günlüğe düşer, sonraki turda yeniden denenir.
      logger?.error?.({ err: error, demoRequestId: request.id }, 'Demo bakımı başarısız');
    }
  }

  const stale = await prisma.demoRequest.findMany({
    where: { status: 'PENDING_VERIFICATION', verifyExpiresAt: { lt: new Date(now.getTime() - UNVERIFIED_SCRUB_DAYS * DAY_MS) } },
    select: { id: true },
  });
  for (const { id } of stale) {
    await prisma.demoRequest.update({ where: { id }, data: { status: 'PURGED', purgedAt: now, name: SCRUBBED, email: SCRUBBED, phone: SCRUBBED, hotelName: SCRUBBED, ip: null, verifyTokenHash: null } });
    result.scrubbedUnverified += 1;
  }
  return result;
}

/** @param {{ error: Function }} logger @returns {() => void} */
export function startDemoJobs(logger) {
  return startRecurringJobs(logger, [{ name: 'demo-lifecycle', intervalMs: SWEEP_INTERVAL_MS, run: () => sweepDemos({ logger }) }]);
}
