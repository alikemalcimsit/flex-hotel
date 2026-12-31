import { randomBytes } from 'node:crypto';
import { PASSKEY_CHALLENGE_TTL_MINUTES, PASSKEY_LIMIT } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { deviceLabel } from '../../lib/device-label.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import { relyingParty } from '../../lib/panel-url.js';
import { closeSessions } from '../../lib/sessions.js';
import { PASSKEY_ALGORITHMS, WebAuthnError, verifyAssertion, verifyRegistration } from '../../lib/webauthn.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';

/**
 * Yüz / parmak iziyle giriş ve uygulama kilidi (modül 73, 2. parça).
 *
 * - Cihaz, şifresini az önce doğrulamış kişinin oturumunda eklenir; kişiye zilden haber gider ("siz değilseniz kaldırın").
 * - Aynı imza ikinci kez geçmez: kullanılan soru `PasskeyChallengeUse`'a yazılır.
 * - Cihazın kaydı oturumuna bağlıdır (`UserSession.passkeyId`): oturum uzaktan kapatılınca kayıt da silinir (`lib/sessions.js`).
 */

const CHALLENGE_BYTES = 32;
const APP_NAME = 'FlexHotel';
const PROMPT_TIMEOUT_MS = 120_000;
const ACCOUNT_LINK = '/hesabim';

export const PASSKEY_SELECT = Object.freeze({ id: true, credentialId: true });

export class PasskeyRejectedError extends AppError {
  constructor() {
    super('Doğrulanamadı. Yeniden deneyin ya da şifrenizi kullanın.', { statusCode: 422, code: 'PASSKEY_REJECTED' });
  }
}

export class PasskeyUnknownError extends AppError {
  constructor() {
    super('Bu cihazın kaydı hesabınızdan kaldırılmış. Şifrenizle girin, isterseniz sonra yeniden eklersiniz.', { statusCode: 422, code: 'PASSKEY_UNKNOWN' });
  }
}

/** Panelin adresi. Canlıda tanımlı değilse yöntem kapalıdır: anahtar yanlış alan adına bağlanırdı. */
function site() {
  const party = relyingParty();
  if (!party) throw new ConflictError('Bu sunucuda yüz / parmak iziyle giriş kapalı', 'PASSKEY_NOT_CONFIGURED');
  return party;
}

/** Cihaza sorulacak tek kullanımlık soru. */
export const newChallenge = () => ({ challenge: randomBytes(CHALLENGE_BYTES).toString('base64url'), rpId: site().id });

/** @template T @param {() => T} check @param {{ warn: Function }} logger @returns {T} */
function guarded(check, logger) {
  try {
    return check();
  } catch (error) {
    if (!(error instanceof WebAuthnError)) throw error;
    logger.warn({ reason: error.message }, 'Yüz / parmak izi doğrulaması reddedildi');
    throw new PasskeyRejectedError();
  }
}

/** Soruyu tüketir; aynı anda gelen iki istekten yalnız biri geçer. */
async function useChallenge(tx, challenge, now) {
  const expiresAt = new Date(now.getTime() + PASSKEY_CHALLENGE_TTL_MINUTES * 60_000);
  const { count } = await tx.passkeyChallengeUse.createMany({ data: [{ challenge, expiresAt }], skipDuplicates: true });
  if (count === 0) throw new PasskeyRejectedError();
}

/**
 * Cihazın imzasını doğrular ve soruyu tüketir.
 * @param {string} challenge @param {{ id: string, clientDataJSON: string, authenticatorData: string, signature: string }} credential
 * @param {{ warn: Function }} logger @param {string | null} [userId] verilirse anahtar bu kişinin olmalı
 * @returns {Promise<{ user: import('@prisma/client').User, passkey: { id: string, credentialId: string } }>}
 */
export async function provePasskey(challenge, credential, logger, userId = null, now = new Date()) {
  const { id: rpId, origins } = site();
  const row = await prisma.userPasskey.findUnique({ where: { credentialId: credential.id }, include: { user: true } });
  if (!row || !row.user.isActive || row.user.deletedAt || (userId && row.userId !== userId)) throw new PasskeyUnknownError();
  const { signCount, isSynced } = guarded(() => verifyAssertion(credential, { challenge, origins, rpId, publicKey: row.publicKey }), logger);
  await prisma.$transaction(async (tx) => {
    await useChallenge(tx, challenge, now);
    // Sayaç tutan cihazda sayı hep artar; geri giderse anahtar kopyalanmıştır. Tutmayanlar hep 0 gönderir.
    const { count } = await tx.userPasskey.updateMany({
      where: { id: row.id, signCount: signCount === 0 ? 0 : { lt: signCount } },
      data: { signCount, isSynced, lastUsedAt: now },
    });
    if (count === 0) {
      logger.warn({ passkeyId: row.id }, 'Yüz / parmak izi anahtarının sayacı geri gitti');
      throw new PasskeyRejectedError();
    }
  });
  return { user: row.user, passkey: { id: row.id, credentialId: row.credentialId } };
}

/** @param {any} client @param {{ userId: string, sessionId: string | null }} auth */
async function requireOwner(client, { userId, sessionId }) {
  const user = sessionId ? await client.user.findFirst({ where: { id: userId, isActive: true } }) : null;
  if (!user) throw new UnauthorizedError();
  return user;
}

/**
 * Yeni cihaz için tarayıcıya verilecek ayarlar. İki adımlı girişin kurulum süresi bitmiş kişi önce onu kurar: şifreyi bilen biri
 * kendi telefonunu ekleyip zorunluluğu atlayamasın.
 * @param {{ userId: string, sessionId: string | null, limited: boolean }} auth
 */
export async function registrationOptions(auth) {
  if (auth.limited) throw new ForbiddenError('Önce iki adımlı girişi kurun');
  const { challenge, rpId } = newChallenge();
  const user = await requireOwner(prisma, auth);
  const existing = await prisma.userPasskey.findMany({ where: { userId: user.id }, select: { credentialId: true } });
  assertRoom(existing.length);
  return {
    challenge,
    rp: { id: rpId, name: APP_NAME },
    user: { id: Buffer.from(user.id).toString('base64url'), name: user.email, displayName: user.name },
    pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({ type: 'public-key', alg })),
    timeout: PROMPT_TIMEOUT_MS,
    attestation: 'none',
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: existing.map(({ credentialId }) => ({ type: 'public-key', id: credentialId })),
  };
}

function assertRoom(count) {
  if (count >= PASSKEY_LIMIT) throw new ConflictError(`Hesabınıza en fazla ${PASSKEY_LIMIT} cihaz eklenebilir. Kullanmadıklarınızı kaldırın.`, 'PASSKEY_LIMIT');
}

/**
 * Cihazı ekler ve bu oturuma bağlar.
 * @param {{ userId: string, sessionId: string | null }} auth
 * @param {{ challenge: string, credential: { id: string, clientDataJSON: string, authenticatorData: string, publicKey: string }, lockMinutes: number | null }} input
 * @param {{ userAgent: string | null }} client @param {{ warn: Function }} logger
 */
export async function addPasskey(auth, { challenge, credential, lockMinutes }, { userAgent }, logger, now = new Date()) {
  const { id: rpId, origins } = site();
  const verified = guarded(() => verifyRegistration(credential, { challenge, origins, rpId }), logger);
  const device = deviceLabel(userAgent);
  return writeWithEvents(async (tx, stage) => {
    const user = await requireOwner(tx, auth);
    // Aynı anda iki ekleme sınırı aşmasın.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR NO KEY UPDATE`;
    await useChallenge(tx, challenge, now);
    assertRoom(await tx.userPasskey.count({ where: { userId: user.id } }));
    if (await tx.userPasskey.findUnique({ where: { credentialId: verified.credentialId }, select: { id: true } })) throw new ConflictError('Bu cihaz zaten ekli', 'PASSKEY_EXISTS');
    const passkey = await tx.userPasskey.create({ data: { ...verified, userId: user.id, device, lastUsedAt: now, createdAt: now }, select: PASSKEY_SELECT });
    const { count } = await tx.userSession.updateMany({ where: { id: auth.sessionId, userId: user.id, revokedAt: null }, data: { passkeyId: passkey.id, lockMinutes } });
    if (count === 0) throw new UnauthorizedError();
    const { hotelId } = user;
    await recordAudit(tx, { hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before: { passkey: null }, after: { passkey: device ?? 'added' } });
    await stage('security.passkey.changed', { hotelId, userId: user.id, change: 'ADDED', device });
    await raiseStaffAlert(tx, stage, {
      hotelId,
      userId: user.id,
      kind: 'SECURITY',
      severity: 'INFO',
      title: `Hesabınıza yeni bir cihaz eklendi: ${device ?? 'bilinmeyen cihaz'}`,
      body: 'Bu cihaz artık yüz ya da parmak iziyle girebiliyor. Siz eklemediyseniz Hesabım ekranından kaldırıp şifrenizi değiştirin.',
      link: ACCOUNT_LINK,
      entityType: 'User',
      entityId: user.id,
    });
    return { passkey, lockMinutes };
  });
}

/** Kişinin cihazları ve bu oturumun kilidi. @param {{ userId: string, sessionId: string | null }} auth */
export async function listPasskeys({ userId, sessionId }) {
  const [rows, session] = await Promise.all([
    prisma.userPasskey.findMany({ where: { userId }, orderBy: [{ lastUsedAt: 'desc' }, { id: 'asc' }], take: PASSKEY_LIMIT, select: { id: true, device: true, isSynced: true, createdAt: true, lastUsedAt: true } }),
    sessionId ? prisma.userSession.findUnique({ where: { id: sessionId }, select: { passkeyId: true, lockMinutes: true } }) : null,
  ]);
  const current = session?.passkeyId ?? null;
  return {
    isAvailable: relyingParty() !== null,
    lockMinutes: current ? session.lockMinutes : null,
    items: rows.map((row) => ({
      id: row.id,
      device: row.device,
      isSynced: row.isSynced,
      isCurrent: row.id === current,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt.toISOString(),
    })),
  };
}

/**
 * Cihazı hesaptan çıkarır. Bu oturumun kilidi kalkar (kişi az önce doğrulandı); cihaz başka yerdeyse oradaki oturum da kapanır, yoksa
 * kaybolan telefon hem açık hem kilitsiz kalırdı.
 * @param {{ userId: string, sessionId: string | null }} auth @param {string} id
 */
export async function removePasskey(auth, id) {
  await writeWithEvents(async (tx, stage, afterCommit) => {
    const user = await requireOwner(tx, auth);
    const row = await tx.userPasskey.findFirst({ where: { id, userId: user.id }, select: { device: true, sessions: { where: { revokedAt: null, id: { not: auth.sessionId } }, select: { id: true } } } });
    if (!row) throw new NotFoundError('Cihaz bulunamadı');
    const { hotelId } = user;
    await tx.userSession.updateMany({ where: { id: auth.sessionId, passkeyId: id }, data: { lockMinutes: null } });
    for (const { id: sessionId } of row.sessions) await closeSessions(tx, stage, afterCommit, { userId: user.id, hotelId, sessionId, reason: 'USER', by: user.email });
    await tx.userPasskey.deleteMany({ where: { id } });
    await recordAudit(tx, { hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before: { passkey: row.device ?? 'added' }, after: { passkey: null } });
    await stage('security.passkey.changed', { hotelId, userId: user.id, change: 'REMOVED', device: row.device });
  });
}

/**
 * Hassas işlem öncesi şifre yerine imza. Anahtar bu oturuma bağlanır: iPad'e iCloud'dan gelen anahtar orada yeniden kurulmaz.
 * @param {{ userId: string, sessionId: string | null }} auth
 * @param {{ challenge: string, credential: any, lockMinutes?: number | null }} input @param {{ warn: Function }} logger
 */
export async function reauthenticateWithPasskey({ userId, sessionId }, { challenge, credential, lockMinutes }, logger) {
  if (!sessionId) throw new UnauthorizedError();
  const { passkey } = await provePasskey(challenge, credential, logger, userId);
  const [session] = await prisma.userSession.updateManyAndReturn({
    where: { id: sessionId, userId, revokedAt: null },
    data: { reauthAt: new Date(), passkeyId: passkey.id, ...(lockMinutes === undefined ? {} : { lockMinutes }) },
    select: { lockMinutes: true },
  });
  if (!session) throw new UnauthorizedError();
  return { passkey, lockMinutes: session.lockMinutes };
}

/** Bu cihazdaki uygulamanın kilidi. @param {{ userId: string, sessionId: string | null }} auth @param {number | null} minutes */
export async function setAppLock({ userId, sessionId }, minutes) {
  const { count } = await prisma.userSession.updateMany({ where: { id: sessionId ?? '', userId, revokedAt: null, passkeyId: { not: null } }, data: { lockMinutes: minutes } });
  if (count === 0) throw new ConflictError('Önce bu cihazda yüz / parmak iziyle açmayı kurun', 'PASSKEY_MISSING');
  return { lockMinutes: minutes };
}
