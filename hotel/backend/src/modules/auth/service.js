import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PASSWORD_IS_EMAIL_MESSAGE, passwordMatchesEmail } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { beginAttempt, clearAttempts, codeThrottleKey, lockErrorOf, loginThrottleKey, passwordThrottleKey } from '../../lib/login-throttle.js';
import { roleForHotel } from '../../lib/memberships.js';
import { SessionLockedError, closeSessions, hashRefreshToken, isSessionLocked } from '../../lib/sessions.js';
import { writeWithEvents } from '../../lib/write.js';
import { DemoExpiredError, demoStateOf } from '../demo/guard.js';
import { raiseLoginAlerts } from '../security/login-watch.js';
import { assertPasswordLength, evaluateTwoFactor, rulesFor } from '../security/policy.js';
import { SSO_IDENTITY_SELECT, toSsoIdentityDto } from '../security/sso-settings.js';
import { twoFactorDetail, verifySecondFactor } from '../security/two-factor.js';
import { PASSKEY_SELECT, provePasskey } from './passkeys.js';

/**
 * Kimlik doğrulama servisi (modül 2; oturumlar ve iki adımlı giriş modül 71).
 *
 * Erişim token'ı (JWT) route'ta imzalanır — imza anahtarı Fastify eklentisinde
 * (`app.jwt`). Burada parola doğrulama ve oturum yaşam döngüsü var: her giriş bir
 * `UserSession` açar; **refresh token** rastgele bir dizedir, DB'de yalnız özeti
 * durur, yenilemede döner (rotation), oturum kapanınca iptal edilir (soft-delete).
 */

const REFRESH_TOKEN_BYTES = 48;
const REFRESH_TOKEN_TTL_DAYS = 30;
const REFRESH_TOKEN_TTL_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
/**
 * Dönen anahtar bu süre daha kabul edilir: yanıtı ağda kaybolan ya da iki sekmeden aynı anda yenileyen istemci atılmasın.
 * Panelin istek süresi 20 sn; süre bundan uzun olmalı. Daha sonra yeniden kullanılırsa anahtar kopyalanmış sayılır,
 * oturum kapatılır.
 */
const ROTATION_GRACE_MS = 30_000;
/** Şifre yazan her yerde aynı maliyet (`modules/users`, `password-reset.js`). */
export const BCRYPT_ROUNDS = 10;
const USER_AGENT_MAX_LENGTH = 300;
const EXPIRED_MESSAGE = 'Oturum süresi doldu, tekrar giriş yapın';

/**
 * Kullanıcı yoksa da sabit bir hash'le karşılaştırma yapılır: yanıt süresi
 * "kullanıcı var mı" bilgisini sızdırmasın (enumeration).
 */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-never-matches', 10);

/** Girişte/`/me`'de dönen kullanıcı görünümü — parola hash'i asla sızmaz. */
export function toUserDto(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role, isActive: user.isActive, locale: user.locale ?? 'tr', displayCurrency: user.displayCurrency ?? null };
}

function newRefreshTokenValue() {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

/**
 * Hatalı denemeyi kaydeder; hesap kilitlendiyse ya da hesaplar tek tek deneniyorsa yöneticinin ziline düşer. Beklenmez: yanıt
 * süresi "bu e-posta kayıtlı" bilgisini sızdırmasın.
 * @param {{ id: string, name: string, hotelId: string }} user @param {'PASSWORD' | 'TWO_FACTOR'} step @param {{ failures: number, lockedUntil: Date | null }} attempt
 * @param {{ error: Function }} logger
 */
function recordFailure(user, step, attempt, logger) {
  writeWithEvents(async (tx, stage) => {
    await stage('security.login.failed', { hotelId: user.hotelId, userId: user.id, step, failures: attempt.failures, locked: attempt.lockedUntil !== null });
    await raiseLoginAlerts(tx, stage, user, attempt);
  }).catch((error) => logger.error({ err: error }, 'Hatalı giriş kaydedilemedi'));
}

/**
 * E-posta + şifreyle kimlik doğrular. Başarısızsa 401 (kullanıcının var olup
 * olmadığını sızdırmamak için mesaj hep aynı). Pasif kullanıcı giremez. Art arda
 * hatada hesap bekler (429 `LOGIN_LOCKED`) — kayıtlı olmayan e-posta da aynı şekilde.
 * @param {string} email
 * @param {string} password
 * @param {{ error: Function }} logger
 * @returns {Promise<import('@prisma/client').User>}
 */
export async function authenticate(email, password, logger) {
  const key = loginThrottleKey(email);
  const attempt = await beginAttempt(key);
  const user = await prisma.user.findFirst({ where: { email: email.toLowerCase(), isActive: true } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !ok) {
    if (user) recordFailure(user, 'PASSWORD', attempt, logger);
    throw lockErrorOf(attempt) ?? new UnauthorizedError('E-posta veya şifre hatalı');
  }
  await clearAttempts(key);
  // Süresi dolmuş demo oteline giriş kapalı (parola doğruysa söylenir: kullanıcı neden giremediğini bilsin).
  if ((await demoStateOf(user.hotelId)).expired) throw new DemoExpiredError();
  return user;
}

/** Şifrenin parmak izi: ikinci adım beklerken şifre değişirse başlanmış giriş geçersiz olur. @param {{ passwordHash: string }} user */
export const passwordFingerprint = (user) => createHash('sha256').update(user.passwordHash).digest('hex').slice(0, 16);

/**
 * Girişin ikinci adımı. Şifre adımını geçen kişinin kodu doğrulanır; hata sayacı şifreninkinden ayrıdır.
 * @param {{ userId: string, pw: string }} challenge doğrulanmış geçici token
 * @param {string} code
 * @param {{ error: Function }} logger
 */
export async function authenticateSecondFactor({ userId, pw }, code, logger) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user || passwordFingerprint(user) !== pw) throw new UnauthorizedError(EXPIRED_MESSAGE);
  const key = codeThrottleKey(user.id);
  const attempt = await beginAttempt(key);
  if (!(await verifySecondFactor(user, code))) {
    recordFailure(user, 'TWO_FACTOR', attempt, logger);
    throw lockErrorOf(attempt) ?? new ValidationError('Kod hatalı ya da süresi geçti', { field: 'code' });
  }
  await clearAttempts(key);
  if ((await demoStateOf(user.hotelId)).expired) throw new DemoExpiredError();
  return user;
}

/**
 * Oturum için hâlâ geçerli kullanıcı (`/me`), oturumun otelindeki rolüyle. Pasife alınmış / silinmişse ya da o otele
 * erişimi kalmadıysa 401.
 * @param {string} hotelId
 * @param {string} userId
 * @returns {Promise<import('@prisma/client').User>}
 */
export async function findSessionUser(hotelId, userId) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user) throw new UnauthorizedError();
  const role = await roleForHotel(prisma, user, hotelId);
  if (!role) throw new UnauthorizedError();
  return { ...user, role };
}

/**
 * Oturumun oteli (üst bar, panelin önbellek ayrımı).
 * @param {string} hotelId
 */
export async function sessionHotel(hotelId) {
  const hotel = await prisma.hotel.findFirst({ where: { id: hotelId }, select: { id: true, name: true, code: true, groupId: true, group: { select: { name: true } } } });
  if (!hotel) throw new UnauthorizedError();
  return { id: hotel.id, name: hotel.name, code: hotel.code, groupId: hotel.groupId, groupName: hotel.group?.name ?? null };
}

/**
 * Kişinin erişebildiği otel sayısı (ana otel + erişimler). 1'den fazlaysa panel otel seçiciyi gösterir.
 * @param {string} userId
 */
export async function countUserHotels(userId) {
  return 1 + (await prisma.userHotel.count({ where: { userId, hotel: { deletedAt: null } } }));
}

const HOTEL_CHOICE_SELECT = Object.freeze({ id: true, name: true, code: true, groupId: true, group: { select: { name: true } } });

/**
 * Otel seçicinin listesi: ana otel önce, sonra erişimler ada göre (sayfa sınırlı, aramalı).
 * @param {string} userId
 * @param {string} currentHotelId
 * @param {{ search?: string, limit: number }} query
 */
export async function listUserHotels(userId, currentHotelId, { search, limit }) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { hotelId: true, role: true } });
  if (!user) throw new UnauthorizedError();
  const filter = search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { code: { contains: search, mode: 'insensitive' } }] } : {};
  const [home, memberships] = await Promise.all([
    prisma.hotel.findFirst({ where: { id: user.hotelId, ...filter }, select: HOTEL_CHOICE_SELECT }),
    prisma.userHotel.findMany({
      where: { userId, hotel: { deletedAt: null, ...filter } },
      select: { role: true, hotel: { select: HOTEL_CHOICE_SELECT } },
      orderBy: [{ hotel: { name: 'asc' } }, { hotelId: 'asc' }],
      take: limit + 1,
    }),
  ]);
  const row = (hotel, role, isHome) => ({ id: hotel.id, name: hotel.name, code: hotel.code, groupId: hotel.groupId, groupName: hotel.group?.name ?? null, role, isHome, isCurrent: hotel.id === currentHotelId });
  return {
    items: [...(home ? [row(home, user.role, true)] : []), ...memberships.slice(0, limit).map((membership) => row(membership.hotel, membership.role, false))],
    hasMore: memberships.length > limit,
  };
}

/**
 * İstemcinin cihaz bilgisi (oturum listesi).
 * @typedef {{ ip: string | null, userAgent: string | null }} Client
 */

/** @param {import('fastify').FastifyRequest} request @returns {Client} */
export function clientOf(request) {
  const userAgent = request.headers['user-agent'];
  return { ip: request.ip ?? null, userAgent: typeof userAgent === 'string' ? userAgent.slice(0, USER_AGENT_MAX_LENGTH) : null };
}

const newExpiry = () => new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

/** Oturuma yeni yenileme anahtarı; düz metni yalnız burada döner. */
async function addRefreshToken(tx, { sessionId, userId, hotelId, expiresAt }) {
  const token = newRefreshTokenValue();
  await tx.refreshToken.create({ data: { sessionId, userId, hotelId, token: hashRefreshToken(token), expiresAt } });
  return token;
}

/**
 * Giriş tamamlandı: oturum açar.
 * @param {import('@prisma/client').User} user
 * @param {Client} client
 * @param {{ ssoProvider?: 'GOOGLE' | 'MICROSOFT' | null, passkey?: { id: string, credentialId: string } | null, lockMinutes?: number | null }} [via]
 *   kurumsal hesapla ya da yüz / parmak iziyle girildiyse
 */
export async function openLoginSession(user, client, { ssoProvider = null, passkey = null, lockMinutes = null } = {}) {
  return writeWithEvents(async (tx, stage) => {
    const now = new Date();
    const expiresAt = newExpiry();
    const session = await tx.userSession.create({
      data: { userId: user.id, hotelId: user.hotelId, ...client, ssoProvider, passkeyId: passkey?.id ?? null, lockMinutes, createdAt: now, lastSeenAt: now, reauthAt: now, expiresAt },
    });
    const token = await addRefreshToken(tx, { sessionId: session.id, userId: user.id, hotelId: user.hotelId, expiresAt });
    const twoFactor = await evaluateTwoFactor(tx, user, { now, ssoProvider, hasPasskey: passkey !== null });
    await stage('security.login.succeeded', { hotelId: user.hotelId, userId: user.id, sessionId: session.id, twoFactor: twoFactor.enabled, method: passkey ? 'PASSKEY' : (ssoProvider ?? 'PASSWORD') });
    return { user, hotelId: user.hotelId, role: user.role, sessionId: session.id, token, twoFactor, passkey, lockMinutes };
  });
}

/**
 * Oturumu verilen otelde sürdürür: anahtar döner, son görülme tazelenir. Oturum bu arada kapatıldıysa 401 (satır kilidi
 * kapatma ile yenilemeyi sıraya sokar: kapatılan oturum yeni anahtar alamaz).
 * @param {any} tx @param {any} existing
 * @param {{ hotelId: string, client: Client, unlocked?: { passkey: { id: string, credentialId: string } | null } | null }} next `unlocked`: kilidi az önce açıldı
 */
async function continueSession(tx, existing, { hotelId, client, unlocked = null }) {
  const now = new Date();
  const { ssoProvider, lockMinutes } = existing.session;
  const passkey = unlocked?.passkey ?? existing.session.passkey;
  const expiresAt = newExpiry();
  const { count } = await tx.userSession.updateMany({
    where: { id: existing.sessionId, revokedAt: null },
    data: { hotelId, lastSeenAt: now, expiresAt, ...client, ...(unlocked ? { reauthAt: now, passkeyId: passkey?.id ?? null } : {}) },
  });
  if (count === 0) throw new UnauthorizedError(EXPIRED_MESSAGE);
  await tx.refreshToken.updateMany({ where: { id: existing.id }, data: { deletedAt: now } });
  const token = await addRefreshToken(tx, { sessionId: existing.sessionId, userId: existing.userId, hotelId, expiresAt });
  const twoFactor = await evaluateTwoFactor(tx, existing.user, { ssoProvider, hasPasskey: passkey !== null });
  return { sessionId: existing.sessionId, token, twoFactor, passkey, lockMinutes };
}

/**
 * Yenileme anahtarını bulur. Az önce dönmüş anahtar kısa süre daha kabul edilir; daha eskisi yeniden gelirse `reused` döner.
 * Oturum bu arada başka otele geçtiyse kısa süre tanınmaz: eski anahtar oturumu önceki otele geri çekerdi.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} token
 */
async function findRefreshToken(tx, token) {
  // `findUnique` bilinçli: dönmüş (soft-delete) anahtarın yeniden kullanıldığını görmek gerekiyor.
  const existing = await tx.refreshToken.findUnique({
    where: { token: hashRefreshToken(token) },
    include: { user: true, session: { select: { revokedAt: true, hotelId: true, ssoProvider: true, lastSeenAt: true, passkeyId: true, lockMinutes: true, passkey: { select: PASSKEY_SELECT } } } },
  });
  if (!existing?.sessionId || !existing.session || existing.session.revokedAt || existing.expiresAt <= new Date()) throw new UnauthorizedError(EXPIRED_MESSAGE);
  const reused = existing.deletedAt !== null && existing.deletedAt.getTime() < Date.now() - ROTATION_GRACE_MS;
  if (existing.deletedAt !== null && !reused && existing.hotelId !== existing.session.hotelId) throw new UnauthorizedError(EXPIRED_MESSAGE);
  return { existing, reused };
}

/**
 * Başka otele geçiş (modül 63). Yenileme anahtarı kişinin kendisinin ve geçerli olmalı (401); hedef otele erişimi
 * olmalı (403 — otel yoksa da aynı cevap: var olup olmadığı sızmaz). Oturum aynı kalır, oteli değişir.
 *
 * @param {string} userId
 * @param {{ hotelId: string, refreshToken: string }} input
 * @param {Client} client
 */
export async function switchHotel(userId, { hotelId, refreshToken }, client) {
  return writeWithEvents(async (tx) => {
    const { existing, reused } = await findRefreshToken(tx, refreshToken);
    const { user } = existing;
    if (reused || existing.userId !== userId || user.deletedAt) throw new UnauthorizedError(EXPIRED_MESSAGE);
    if (!user.isActive) throw new UnauthorizedError('Hesap pasif');
    const hotel = await tx.hotel.findFirst({ where: { id: hotelId }, select: { id: true } });
    const role = hotel ? await roleForHotel(tx, user, hotelId) : null;
    if (!role) throw new ForbiddenError('Bu otele erişiminiz yok');
    if ((await demoStateOf(hotelId)).expired) throw new DemoExpiredError();
    return { user, hotelId, role, ...(await continueSession(tx, existing, { hotelId, client })) };
  });
}

/**
 * Yenileme anahtarını doğrular ve döndürür (rotation): eskiyi iptal eder, yenisini
 * verir. Geçersiz / süresi dolmuş / kapatılmış oturum → 401. Çoktan dönmüş bir
 * anahtar yeniden gelirse kopyalanmış demektir: oturum kapatılır.
 *
 * Oturum token'ın otelinde sürer; kişinin o otele erişimi kaldırıldıysa ana oteline döner (modül 63: kişi atılmaz,
 * yalnız o otelden çıkar).
 *
 * Uygulama kilidi kapanmış oturum (modül 73) yenilenmez: 423. Kişi kilidi açınca (`unlockSession`) aynı oturum sürer.
 * @param {string} oldToken
 * @param {Client} client
 * @param {{ passkey: { id: string, credentialId: string } | null } | null} [unlocked]
 */
export async function rotateRefreshToken(oldToken, client, unlocked = null) {
  const result = await writeWithEvents(async (tx, stage, afterCommit) => {
    const { existing, reused } = await findRefreshToken(tx, oldToken);
    const { user } = existing;
    if (reused) {
      await closeSessions(tx, stage, afterCommit, { userId: user.id, hotelId: user.hotelId, sessionId: existing.sessionId, reason: 'TOKEN_REUSE' });
      return null;
    }
    if (!user.isActive || user.deletedAt) throw new UnauthorizedError('Hesap pasif');
    if (!unlocked && isSessionLocked(existing.session)) throw new SessionLockedError();

    const sessionRole = await roleForHotel(tx, user, existing.hotelId);
    const hotelId = sessionRole ? existing.hotelId : user.hotelId;
    // Süresi dolmuş demo yeni token alamaz (yenileme sonsuza kadar oturum uzatmasın).
    if ((await demoStateOf(hotelId)).expired) throw new DemoExpiredError();
    return { user, hotelId, role: sessionRole ?? user.role, ...(await continueSession(tx, existing, { hotelId, client, unlocked })) };
  });
  // Kapatma kalıcı olsun diye hata işlemden sonra verilir.
  if (!result) throw new UnauthorizedError(EXPIRED_MESSAGE);
  return result;
}

/**
 * Kilitli uygulamayı açar (modül 73): bu cihazın yüz / parmak izi imzası ya da kişinin şifresi. Oturum ve yenileme anahtarı zaten bu
 * cihazdadır; ikinci adım yeniden sorulmaz.
 * @param {string} refreshToken
 * @param {{ challenge: string, credential: any } | { password: string }} proof
 * @param {Client} client @param {{ warn: Function }} logger
 */
export async function unlockSession(refreshToken, proof, client, logger) {
  const { existing, reused } = await findRefreshToken(prisma, refreshToken);
  let passkey = null;
  // Kopyalanmış anahtar aşağıda oturumu kapattırır; kanıtına bakılmaz.
  if (!reused) {
    if ('password' in proof) await verifyOwnPassword(existing.userId, proof.password, 'password');
    else ({ passkey } = await provePasskey(proof.challenge, proof.credential, logger, existing.userId));
  }
  return rotateRefreshToken(refreshToken, client, { passkey });
}

/**
 * Çıkış: anahtarın oturumunu kapatır (idempotent — yoksa sessiz geçer). Erişim token'ı istenmez: süresi dolmuş panelden de
 * çıkılabilmeli.
 * @param {string} token
 */
export async function logout(token) {
  await writeWithEvents(async (tx, stage, afterCommit) => {
    const existing = await tx.refreshToken.findUnique({ where: { token: hashRefreshToken(token) }, select: { sessionId: true, userId: true, hotelId: true } });
    if (!existing?.sessionId) return;
    await closeSessions(tx, stage, afterCommit, { ...existing, reason: 'LOGOUT' });
  });
}

/* ─────────────── Hesabım ─────────────── */

/**
 * Oturum içindeki kişinin şifresini doğrular; hatalıysa 422 (401 olsaydı panel oturum bitti sanırdı), art arda hatada 429.
 * @param {string} userId @param {string} password @param {string} field hatanın yazılacağı alan
 */
async function verifyOwnPassword(userId, password, field) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user) throw new UnauthorizedError();
  const key = passwordThrottleKey(userId);
  const attempt = await beginAttempt(key);
  if (!(await bcrypt.compare(password, user.passwordHash))) throw lockErrorOf(attempt) ?? new ValidationError('Şifre hatalı', { field });
  await clearAttempts(key);
  return user;
}

/** Oturumsuz (modülden önce verilmiş) token: panel anahtarını yeniler, oturumlu token alır. @param {string | null} sessionId */
function assertSession(sessionId) {
  if (!sessionId) throw new UnauthorizedError(EXPIRED_MESSAGE);
}

/** Hassas işlem öncesi şifre sorusu. @param {{ userId: string, sessionId: string | null }} auth @param {string} password */
export async function reauthenticate({ userId, sessionId }, password) {
  assertSession(sessionId);
  await verifyOwnPassword(userId, password, 'password');
  await prisma.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { reauthAt: new Date() } });
}

/**
 * Kendi şifresini değiştirir; bu oturum dışındaki bütün oturumlar kapanır.
 * @param {{ userId: string, sessionId: string | null }} auth
 * @param {{ currentPassword: string, newPassword: string }} input
 */
export async function changeOwnPassword({ userId, sessionId }, { currentPassword, newPassword }) {
  assertSession(sessionId);
  const user = await verifyOwnPassword(userId, currentPassword, 'currentPassword');
  if (passwordMatchesEmail(newPassword, user.email)) throw new ValidationError(PASSWORD_IS_EMAIL_MESSAGE, { field: 'newPassword' });
  assertPasswordLength((await rulesFor(prisma, user)).minPasswordLength, newPassword, 'newPassword');
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  return writeWithEvents(async (tx, stage, afterCommit) => {
    const now = new Date();
    // Doğrulanan şifre hâlâ geçerliyse yaz: aynı anda yöneticinin sıfırladığı şifre ezilmesin.
    const { count } = await tx.user.updateMany({ where: { id: userId, isActive: true, passwordHash: user.passwordHash }, data: { passwordHash, passwordChangedAt: now } });
    if (count === 0) throw new UnauthorizedError(EXPIRED_MESSAGE);
    await tx.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { reauthAt: now } });
    const closed = await closeSessions(tx, stage, afterCommit, { userId, hotelId: user.hotelId, reason: 'PASSWORD_CHANGED', by: user.email, exceptSessionId: sessionId });
    await recordAudit(tx, { hotelId: user.hotelId, entity: 'User', entityId: userId, action: 'UPDATE', before: { passwordChanged: false }, after: { passwordChanged: true } });
    return { closedSessions: closed.length };
  });
}

/** Hesabım › Güvenlik ekranının özeti. @param {{ userId: string, sessionId: string | null }} auth */
export async function getOwnSecurity({ userId, sessionId }) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user) throw new UnauthorizedError();
  const [session, identities] = await Promise.all([
    sessionId ? prisma.userSession.findUnique({ where: { id: sessionId }, select: { ssoProvider: true, passkeyId: true } }) : null,
    prisma.userSsoIdentity.findMany({ where: { userId }, orderBy: { provider: 'asc' }, select: SSO_IDENTITY_SELECT }),
  ]);
  const [rules, state, detail] = await Promise.all([rulesFor(prisma, user), evaluateTwoFactor(prisma, user, { ssoProvider: session?.ssoProvider, hasPasskey: Boolean(session?.passkeyId) }), twoFactorDetail(userId)]);
  return {
    email: user.email,
    sessionId,
    passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
    minPasswordLength: rules.minPasswordLength,
    // Kurumsal hesapla ya da yüz / parmak iziyle girende zorunluluk işlemeyebilir ama kurulmuş olan yine kapatılamaz (şifreyle girişte gerekir): düğme görünmesin.
    twoFactor: { ...state, required: state.enabled ? rules.required : state.required, ...detail },
    ssoIdentities: identities.map(toSsoIdentityDto),
  };
}

/**
 * Kullanıcının arayüz dili ve gösterim para birimi (modül 60). Kendi kaydı; izin gerekmez.
 * @param {string} hotelId @param {string} userId @param {{ locale?: string, displayCurrency?: string | null }} input
 */
export async function updatePreferences(hotelId, userId, input) {
  const data = {
    ...(input.locale ? { locale: input.locale } : {}),
    ...(input.displayCurrency !== undefined ? { displayCurrency: input.displayCurrency ?? null } : {}),
  };
  // Tercih kişinin kendisinindir, otelin değil: zincir üyesi başka bir otelde (erişimle) de değiştirebilmeli (modül 63);
  // `User.hotelId` ana oteldir. O otele erişimin hâlâ sürdüğünü önce `findSessionUser` denetler (erişimi kalkmış oturum
  // tercih yazamaz).
  const session = await findSessionUser(hotelId, userId);
  const updated = await prisma.user.update({ where: { id: userId }, data });
  return toUserDto({ ...updated, role: session.role });
}
