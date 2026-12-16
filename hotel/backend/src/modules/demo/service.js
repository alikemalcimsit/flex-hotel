import { createHash, randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  DEMO_CODE_PREFIX,
  DEMO_DEFAULT_MAX_OPEN,
  DEMO_MAX_OPEN_PER_IP,
  DEMO_MAX_REQUESTS_PER_IP_PER_DAY,
  DEMO_TTL_DAYS,
  DEMO_VERIFY_TTL_HOURS,
  MODULE_CATALOG,
  demoRoomCount,
  demoRoomGroups,
  demoUnitPlan,
  setupOpensRooms,
  setupTemplate,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { AppError, ConflictError, NotFoundError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { issueChallenge, verifyChallenge } from '../pos/online-order-links.js';
import { openDormRoom } from '../dormitory/rooms.js';
import { openBerths, openPier } from '../marina/piers.js';
import { applySetupDraft } from '../setup/apply.js';
import { invalidateDemoState } from './guard.js';
import { sendPlatformMail } from './mailer.js';
import { seedSampleReservations } from './sample-data.js';

/**
 * Self-servis demo (modül 105): talep → e-posta doğrulama → yalıtılmış demo oteli. Yaşam döngüsü ve temizlik `lifecycle.js`'te,
 * satış paneli işlemleri `platform-service.js`'te.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const BCRYPT_ROUNDS = 10;
const CHALLENGE_SCOPE = 'platform-demo';
/** Demo otelde açılmayan modüller: dış anahtar / zincir yönetimi demoda anlamsız ve risklidir. */
const DEMO_EXCLUDED_MODULES = Object.freeze(['chain', 'integrations']);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Demo kurulumunun iz kayıtlarındaki kimliği. */
const DEMO_ACTOR = 'demo';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const maxOpen = () => Number(process.env.DEMO_MAX_OPEN) || DEMO_DEFAULT_MAX_OPEN;
const webUrl = () => (process.env.PUBLIC_WEB_URL ?? 'http://localhost:5174').replace(/\/+$/, '');
export const panelUrl = () => (process.env.PANEL_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

/** Doğrulama bağlantısı (belirteç yalnız bağlantıda; veritabanında özeti vardır). */
/** Belirteç URL parçasında (#): sunucuya, Referer'a ve proxy günlüklerine gitmez; sayfa betiği okur. */
export const verifyUrl = (token) => `${webUrl()}/demo/dogrula#token=${token}`;

/** İşlem sorusu (otel koduna değil demo kapsamına bağlı). */
export const demoChallenge = () => issueChallenge(CHALLENGE_SCOPE);

/** Kullanılmış işlem soruları (tek kullanımlık; süre dolunca düşer). Tek süreç: sunucu tek örnek çalışır. */
const usedChallenges = new Map();
const USED_CHALLENGE_TTL_MS = 20 * 60_000;
const USED_CHALLENGE_PRUNE_AT = 1000;

/** @param {string} key @param {Date} now @returns {boolean} ilk kullanımsa true */
function claimChallenge(key, now) {
  if (usedChallenges.size >= USED_CHALLENGE_PRUNE_AT) {
    for (const [stored, until] of usedChallenges) if (until <= now.getTime()) usedChallenges.delete(stored);
  }
  if ((usedChallenges.get(key) ?? 0) > now.getTime()) return false;
  usedChallenges.set(key, now.getTime() + USED_CHALLENGE_TTL_MS);
  return true;
}

const newVerifyToken = () => randomBytes(32).toString('base64url');
const newPassword = () => randomBytes(12).toString('base64url');
const newHotelCode = () => `${DEMO_CODE_PREFIX}${Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;

/** @param {string} templateKey @returns {string[]} demo otelinde açılan modüller */
function demoModules(templateKey) {
  const vertical = setupTemplate(templateKey).vertical;
  return MODULE_CATALOG.filter((module) => !module.core && (module.vertical === null || module.vertical === vertical) && !DEMO_EXCLUDED_MODULES.includes(module.key)).map((module) => module.key);
}

/* ─────────────── Talep ─────────────── */

/**
 * Demo talebi alır. Tuzak alanı dolu istek sessizce kabul edilmiş gibi yanıtlanır (bot öğrenmesin); aynı e-postaya ikinci
 * talep yeni kayıt açmaz (var olan hesabın varlığı da söylenmez — yanıt hep aynıdır).
 *
 * @param {import('zod').infer<typeof import('@hotelos/hotel-contracts').demoRequestSchema>} input
 * @param {{ ip: string, logger?: any, now?: Date }} context
 * @returns {Promise<{ accepted: true }>}
 */
export async function requestDemo(input, { ip, logger = null, now = new Date() }) {
  if (input.website) return { accepted: true };
  const challenge = verifyChallenge(CHALLENGE_SCOPE, input.challenge, now);
  if (!challenge.ok || !claimChallenge(challenge.key, now)) {
    throw new AppError('Doğrulama geçersiz; sayfayı yenileyip tekrar deneyin', { statusCode: 422, code: 'CHALLENGE_FAILED' });
  }

  const since = new Date(now.getTime() - DAY_MS);
  if ((await prisma.demoRequest.count({ where: { ip, createdAt: { gte: since } } })) >= DEMO_MAX_REQUESTS_PER_IP_PER_DAY) {
    throw new AppError('Bu adresten çok fazla demo talebi geldi; yarın tekrar deneyin', { statusCode: 429, code: 'RATE_LIMITED' });
  }
  if ((await prisma.demoRequest.count({ where: { ip, status: { in: ['PENDING_VERIFICATION', 'PROVISIONED'] }, createdAt: { gte: new Date(now.getTime() - DEMO_TTL_DAYS * DAY_MS) } } })) >= DEMO_MAX_OPEN_PER_IP) {
    throw new AppError('Bu adresten zaten açık demo talepleri var; mevcut hesabınızı kullanın ya da süresinin dolmasını bekleyin', { statusCode: 429, code: 'RATE_LIMITED' });
  }
  const open = await prisma.demoRequest.count({ where: { status: 'PROVISIONED', expiresAt: { gt: now } } });
  if (open >= maxOpen()) throw new ConflictError('Şu an yeni demo açamıyoruz; lütfen daha sonra tekrar deneyin', 'DEMO_CAPACITY'); // 5xx iletisi istemciye gizlenir; kullanıcı bunu okumalı

  const [sameEmailRequest, sameEmailUser] = await Promise.all([
    prisma.demoRequest.findFirst({
      where: { email: input.email, OR: [{ status: 'PENDING_VERIFICATION', verifyExpiresAt: { gt: now } }, { status: 'PROVISIONED', expiresAt: { gt: now } }] },
      select: { id: true },
    }),
    prisma.user.findFirst({ where: { email: input.email }, select: { id: true } }),
  ]);
  if (sameEmailRequest || sameEmailUser) return { accepted: true };

  const token = newVerifyToken();
  const row = await prisma.demoRequest.create({
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      hotelName: input.hotelName,
      templateKey: input.templateKey,
      roomsBand: input.roomsBand,
      source: input.source ?? null,
      ip,
      kvkkAcceptedAt: now,
      verifyTokenHash: sha256(token),
      verifyExpiresAt: new Date(now.getTime() + DEMO_VERIFY_TTL_HOURS * HOUR_MS),
    },
    select: { id: true },
  });
  // E-posta yanıtı bekletmez: yeni ve var olan adres aynı sürede döner (zamanlama farkından müşteri çıkarılamaz) ve yavaş
  // SMTP isteği asılı tutmaz. Durum arka planda yazılır; hata günlüğe düşer.
  void sendPlatformMail(verificationMail(input, token), logger)
    .then((mailStatus) => prisma.demoRequest.update({ where: { id: row.id }, data: { mailStatus } }))
    .catch((error) => logger?.error?.({ err: error }, 'Demo doğrulama postası durumu yazılamadı'));
  return { accepted: true };
}

/** @param {{ name: string, email: string }} to @param {string} token */
export function verificationMail(to, token) {
  return {
    to: to.email,
    subject: 'FlexHotel demo hesabınızı doğrulayın',
    text: `Merhaba ${to.name},\n\nFlexHotel demo hesabınızı açmak için aşağıdaki bağlantıya ${DEMO_VERIFY_TTL_HOURS} saat içinde tıklayın:\n\n${verifyUrl(token)}\n\nBu talebi siz yapmadıysanız bu e-postayı yok sayabilirsiniz.\n\nFlexAI`,
  };
}

/* ─────────────── Doğrulama ve kurulum ─────────────── */

/**
 * Belirteçle talebi doğrular ve demo otelini kurar. Belirteç tek kullanımlıktır; giriş bilgisi yanıtta bir kez döner
 * (belirteç yalnız talep sahibinin e-postasındadır) ve e-postayla da gönderilir.
 *
 * @param {string} token
 * @param {{ logger?: any, now?: Date }} [context]
 */
export async function verifyDemo(token, { logger = null, now = new Date() } = {}) {
  const hash = sha256(token);
  const request = await prisma.demoRequest.findFirst({ where: { verifyTokenHash: hash, status: 'PENDING_VERIFICATION', verifyExpiresAt: { gt: now } } });
  if (!request) throw new NotFoundError('Bağlantı geçersiz ya da süresi dolmuş');

  // Belirteç ATOMİK tüketilir: çift tıklama / eşzamanlı iki istekten yalnız biri kuruluma geçer (öteki ağır kurulumu boşuna
  // çalıştırmaz). Kurulum başarısız olursa belirteç geri verilir (kullanıcı bağlantısını yeniden deneyebilsin).
  const claimed = await prisma.demoRequest.updateMany({ where: { id: request.id, verifyTokenHash: hash, status: 'PENDING_VERIFICATION' }, data: { verifyTokenHash: null } });
  if (claimed.count !== 1) throw new NotFoundError('Bağlantı geçersiz ya da süresi dolmuş');

  let provisioned;
  try {
    provisioned = await provisionDemo(request, now);
  } catch (error) {
    await prisma.demoRequest.updateMany({ where: { id: request.id, status: 'PENDING_VERIFICATION' }, data: { verifyTokenHash: hash } });
    throw error;
  }
  try {
    // Yurt ve marinada konaklama dönemlik kayıt / bağlama sözleşmesidir: düz örnek rezervasyon (2 yetişkin + çocuk, kahvaltı)
    // yatağa / iskeleye anlamsız düşer; bu türlerde örnek rezervasyon açılmaz.
    if (setupOpensRooms(setupTemplate(request.templateKey).vertical)) await seedSampleReservations(provisioned.hotel.id);
  } catch (error) {
    logger?.error?.({ err: error, hotelId: provisioned.hotel.id }, 'Demo örnek verisi eklenemedi');
  }

  const credentials = { email: request.email, password: provisioned.password, loginUrl: `${panelUrl()}/login`, expiresAt: provisioned.expiresAt.toISOString() };
  const mailStatus = await sendPlatformMail(credentialsMail(request, credentials), logger);
  await prisma.demoRequest.update({ where: { id: request.id }, data: { mailStatus } });
  return { status: 'PROVISIONED', hotelName: request.hotelName, ...credentials, mailStatus };
}

/**
 * Odasını kendi ekranında açan türlerin (yurt, marina) örnek birimleri: sihirbaz bu türlerde oda açmaz; yataklar / bağlama
 * yerleri o ekranların kendi servis yolundan (`openDormRoom`, `openPier` + `openBerths`) aynı transaction'da açılır.
 * @param {any} tx @param {Function} stage @param {string} hotelId @param {string} templateKey @param {number} count
 * @returns {Promise<number>} açılan birim (çekirdek oda) sayısı
 */
async function openDemoUnits(tx, stage, hotelId, templateKey, count) {
  const plan = demoUnitPlan(templateKey, count);
  if (!plan) return 0;
  const types = await tx.roomType.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, code: true } });
  const typeId = (code) => {
    const id = types.find((type) => type.code === code)?.id;
    if (!id) throw new Error(`Demo kurulumu: ${code} oda tipi açılmamış`);
    return id;
  };
  let opened = 0;
  if (plan.kind === 'DORMITORY') {
    for (const room of plan.rooms) {
      await openDormRoom(tx, stage, hotelId, { number: room.number, floor: room.floor, gender: room.gender, roomTypeId: typeId(room.roomTypeCode), bedCount: room.bedCount }, DEMO_ACTOR);
      opened += room.bedCount;
    }
  } else {
    for (const { code, name, roomTypeCode, from, count: size, ...measures } of plan.piers) {
      const pier = await openPier(tx, stage, hotelId, { code, name }, DEMO_ACTOR);
      const numbers = Array.from({ length: size }, (_, index) => String(from + index));
      opened += (await openBerths(tx, stage, hotelId, { pierId: pier.id, roomTypeId: typeId(roomTypeCode), numbers, hasWater: true, ...measures })).length;
    }
  }
  return opened;
}

/** @param {{ name: string, email: string, hotelName: string }} to @param {{ password: string, loginUrl: string, expiresAt: string }} credentials */
export function credentialsMail(to, credentials) {
  return {
    to: to.email,
    subject: 'FlexHotel demo giriş bilgileriniz',
    text: `Merhaba ${to.name},\n\n${to.hotelName} demo hesabınız hazır.\n\nGiriş adresi: ${credentials.loginUrl}\nE-posta: ${to.email}\nGeçici parola: ${credentials.password}\n\nDemo ${credentials.expiresAt.slice(0, 10)} tarihine kadar açık. Örnek verilerle dolu; istediğiniz gibi deneyebilirsiniz. Dış sistem bağlantıları (KBS, e-Fatura, sanal POS, SMS, WhatsApp) demoda yalnız test ortamındadır.\n\nFlexAI`,
  };
}

/**
 * Demo otelini tek transaction'da kurar: otel + kurulum (şablon, oda grupları, sezon, tüm modüller) + yönetici + talep.
 * @param {{ id: string, name: string, email: string, hotelName: string, templateKey: string, roomsBand: string }} request
 * @param {Date} now
 */
async function provisionDemo(request, now) {
  const template = setupTemplate(request.templateKey);
  const expiresAt = new Date(now.getTime() + Number(process.env.DEMO_TTL_DAYS || DEMO_TTL_DAYS) * DAY_MS);
  const password = newPassword();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const modules = demoModules(request.templateKey);
  const draft = {
    TYPE: { templateKey: template.key },
    HOTEL: { name: request.hotelName, address: null, phone: null, email: null, timezone: 'Europe/Istanbul', currency: 'TRY', checkInTime: template.checkInTime, checkOutTime: template.checkOutTime },
    ROOMS: { roomTypes: template.roomTypes.map((type) => ({ ...type })), groups: demoRoomGroups(template.key, demoRoomCount(request.roomsBand)) },
    SEASONS: { year: now.getUTCFullYear(), seasons: template.seasons.map((season) => ({ ...season })) },
    MODULES: { modules },
  };

  for (let attempt = 1; ; attempt += 1) {
    try {
      const hotel = await writeWithEvents(async (tx, stage) => {
        const created = await tx.hotel.create({ data: { name: request.hotelName, code: newHotelCode(), isDemo: true, demoExpiresAt: expiresAt } });
        const session = await tx.setupSession.create({ data: { hotelId: created.id, startedBy: DEMO_ACTOR, draft, step: 'MODULES' } });
        await applySetupDraft(tx, stage, { hotel: created, session, actorEmail: DEMO_ACTOR, grantModules: true });
        await openDemoUnits(tx, stage, created.id, template.key, demoRoomCount(request.roomsBand));
        await tx.setupSession.update({ where: { id: session.id }, data: { status: 'COMPLETED', step: 'SUMMARY', completedAt: now } });
        try {
          await tx.user.create({ data: { hotelId: created.id, email: request.email, name: request.name, role: 'ADMIN', passwordHash } });
        } catch (error) {
          if (error?.code === 'P2002' && String(error.meta?.target).includes('email')) throw new ConflictError('Bu e-posta ile zaten bir hesap var', 'EMAIL_IN_USE');
          throw error;
        }
        await tx.demoRequest.update({
          where: { id: request.id },
          data: { status: 'PROVISIONED', hotelId: created.id, provisionedAt: now, verifiedAt: now, expiresAt, verifyTokenHash: null, verifyExpiresAt: null },
        });
        await stage('demo.provisioned', { hotelId: created.id, demoRequestId: request.id, templateKey: template.key, expiresAt: expiresAt.toISOString() });
        return created;
      }, { timeout: 30_000 });
      invalidateDemoState(hotel.id);
      return { hotel, password, expiresAt };
    } catch (error) {
      // Otel kodu çakıştıysa yeni kodla bir daha dene (rastgele 6 karakter; pratikte nadir).
      if (error?.code === 'P2002' && String(error.meta?.target).includes('code') && attempt < 5) continue;
      throw error;
    }
  }
}
