import { randomInt } from 'node:crypto';
import { RECOVERY_CODE_ALPHABET, RECOVERY_CODE_COUNT, RECOVERY_CODE_LENGTH, formatRecoveryCode, parseSecondFactor } from '@hotelos/hotel-contracts';
import { prisma } from '../db.js';
import { AppError, ConflictError, ValidationError } from './errors.js';
import { keyedDigest, openSecret, sealSecret } from './secret-box.js';
import { matchTotpStep, newTotpSecret, totpUri } from './totp.js';
import { writeWithEvents } from './write.js';

/**
 * İki adımlı girişin çekirdeği (modül 71). Otel kullanıcısı (`modules/security/two-factor.js`) ile platform hesabı
 * (`modules/licensing/platform-account.js`) aynı kuralları kullanır; aralarındaki tek fark tablolar ve kayıt izidir.
 *
 * - Sır şifreli saklanır; kişiye yalnız kurulumda gösterilir. Kurulum uygulamadaki kodla onaylanmadan eski sır geçerli kalır
 *   (telefon değiştirirken yarıda bırakan kişi kapıda kalmaz).
 * - Aynı kod iki kez kullanılamaz: kabul edilen zaman dilimi tek SQL ile ilerletilir, eşzamanlı ikinci istek 0 satır günceller.
 * - Yedek kodların yalnız anahtarlı özeti durur; her biri bir kez kullanılır.
 */

/** Başlatılıp onaylanmayan kurulum bu kadar dakika geçerli. */
const PENDING_SETUP_MINUTES = 15;
const MINUTE_MS = 60_000;
const RECOVERY_CONTEXT = 'recovery-code:v1';

const recoveryHash = (code) => keyedDigest(code, RECOVERY_CONTEXT);

const newRecoveryCode = () => Array.from({ length: RECOVERY_CODE_LENGTH }, () => RECOVERY_CODE_ALPHABET[randomInt(RECOVERY_CODE_ALPHABET.length)]).join('');

/**
 * @template {{ id: string, email: string }} Owner
 * @param {{
 *   factorModel: string,
 *   codeModel: string,
 *   ownerKey: string,
 *   loadOwner: (client: any, id: string) => Promise<Owner>,
 *   lockEnabledAt: (tx: any, id: string) => Promise<{ enabledAt: Date | null } | undefined>,
 *   record: (tx: any, stage: Function, owner: Owner, change: string, states: { before: object, after: object }) => Promise<void>,
 *   unreadableMessage: string,
 * }} config
 *   `lockEnabledAt`: kaydı `FOR UPDATE` ile okur (aynı anda iki istek iki ayrı kod takımı göstermesin)
 */
export function createSecondFactor({ factorModel, codeModel, ownerKey, loadOwner, lockEnabledAt, record, unreadableMessage }) {
  const by = (id) => ({ [ownerKey]: id });

  /** @param {string} sealed */
  function readSecret(sealed) {
    try {
      return openSecret(sealed);
    } catch (error) {
      if (error.code !== 'SECRET_UNREADABLE') throw error;
      throw new AppError(unreadableMessage, { statusCode: 409, code: 'TWO_FACTOR_UNREADABLE' });
    }
  }

  /** Eski yedek kodları siler, yenilerini yazar; kodlar yalnız burada düz metin döner. */
  async function replaceRecoveryCodes(tx, id) {
    const codes = new Set();
    while (codes.size < RECOVERY_CODE_COUNT) codes.add(newRecoveryCode());
    await tx[codeModel].deleteMany({ where: by(id) });
    await tx[codeModel].createMany({ data: [...codes].map((code) => ({ ...by(id), codeHash: recoveryHash(code) })) });
    return [...codes].map(formatRecoveryCode);
  }

  return {
    /** Kurulumu başlatır (ilk kez ya da telefon değiştirirken). Sır yanıtla bir kez verilir; QR kod tarayıcıda çizilir. */
    async startSetup(id, now = new Date()) {
      const owner = await loadOwner(prisma, id);
      const secret = newTotpSecret();
      const pending = { pendingSecret: sealSecret(secret), pendingAt: now };
      await prisma[factorModel].upsert({ where: by(id), create: { ...by(id), ...pending }, update: pending });
      return { secret, uri: totpUri(secret, owner.email), expiresInMinutes: PENDING_SETUP_MINUTES };
    },

    /** Uygulamadaki kodla kurulumu onaylar; yedek kodları döner (bir daha gösterilmez). */
    async confirmSetup(id, code, now = new Date()) {
      const owner = await loadOwner(prisma, id);
      const row = await prisma[factorModel].findUnique({ where: by(id) });
      if (!row?.pendingSecret || row.pendingAt.getTime() < now.getTime() - PENDING_SETUP_MINUTES * MINUTE_MS) {
        throw new ConflictError('Kurulum süresi doldu; QR kodu yeniden açın', 'TWO_FACTOR_SETUP_EXPIRED');
      }
      const step = matchTotpStep(readSecret(row.pendingSecret), parseSecondFactor(code).code, now);
      if (step === null) throw new ValidationError('Kod tutmadı. Telefonunuzun saati otomatik ayarda mı, bakıp yeni kodu yazın', { field: 'code' });

      const replacing = Boolean(row.enabledAt);
      const recoveryCodes = await writeWithEvents(async (tx, stage) => {
        // Aynı kurulum iki sekmeden onaylanırsa yalnız biri geçer.
        const { count } = await tx[factorModel].updateMany({
          where: { ...by(id), pendingSecret: row.pendingSecret },
          data: { secret: row.pendingSecret, enabledAt: now, lastUsedStep: step, pendingSecret: null, pendingAt: null },
        });
        if (count === 0) throw new ConflictError('Kurulum başka bir pencerede tamamlandı', 'TWO_FACTOR_SETUP_EXPIRED');
        const codes = await replaceRecoveryCodes(tx, id);
        await record(tx, stage, owner, replacing ? 'REPLACED' : 'ENABLED', { before: { twoFactor: replacing ? 'enabled' : 'off' }, after: { twoFactor: replacing ? 'replaced' : 'enabled' } });
        return codes;
      });
      return { recoveryCodes };
    },

    /** Yeni yedek kodlar; eskiler geçersiz olur. */
    async regenerateRecoveryCodes(id) {
      const recoveryCodes = await writeWithEvents(async (tx, stage) => {
        const owner = await loadOwner(tx, id);
        const row = await lockEnabledAt(tx, id);
        if (!row?.enabledAt) throw new ConflictError('Önce iki adımlı girişi açın', 'TWO_FACTOR_OFF');
        const codes = await replaceRecoveryCodes(tx, id);
        await record(tx, stage, owner, 'CODES_REGENERATED', { before: { recoveryCodes: 'old' }, after: { recoveryCodes: 'regenerated' } });
        return codes;
      });
      return { recoveryCodes };
    },

    /**
     * Kaydı ve yedek kodları siler. Açık kayıt yoksa 409. @param {any} tx
     * @param {{ onlyEnabled?: boolean, emptyMessage: string }} options `onlyEnabled`: yarım kalmış kurulum "açık" sayılmaz
     */
    async remove(tx, id, { onlyEnabled = false, emptyMessage }) {
      const { count } = await tx[factorModel].deleteMany({ where: { ...by(id), ...(onlyEnabled ? { enabledAt: { not: null } } : {}) } });
      if (count === 0) throw new ConflictError(emptyMessage, 'TWO_FACTOR_OFF');
      await tx[codeModel].deleteMany({ where: by(id) });
    },

    /** @returns {Promise<boolean>} */
    async enabled(id) {
      const row = await prisma[factorModel].findUnique({ where: by(id), select: { enabledAt: true } });
      return Boolean(row?.enabledAt);
    },

    /** Ekran için ayrıntı. */
    async detail(id) {
      const [row, recoveryCodesLeft] = await Promise.all([
        prisma[factorModel].findUnique({ where: by(id), select: { enabledAt: true } }),
        prisma[codeModel].count({ where: { ...by(id), usedAt: null } }),
      ]);
      return { enabledAt: row?.enabledAt?.toISOString() ?? null, recoveryCodesLeft: row?.enabledAt ? recoveryCodesLeft : 0 };
    },

    /**
     * Girişin ikinci adımı: uygulamadaki kod ya da yedek kod. Doğruysa kod tüketilir.
     * @param {Owner} owner @param {string} input @returns {Promise<boolean>}
     */
    async verify(owner, input, now = new Date()) {
      const parsed = parseSecondFactor(input);
      if (!parsed) return false;
      const row = await prisma[factorModel].findUnique({ where: by(owner.id), select: { secret: true, enabledAt: true } });
      if (!row?.enabledAt || !row.secret) return false;

      if (parsed.kind === 'recovery') {
        return writeWithEvents(async (tx, stage) => {
          // Kapatma ile yarışmasın: kayıt kilitliyken hâlâ açık mı.
          if (!(await lockEnabledAt(tx, owner.id))?.enabledAt) return false;
          const { count } = await tx[codeModel].updateMany({ where: { ...by(owner.id), codeHash: recoveryHash(parsed.code), usedAt: null }, data: { usedAt: now } });
          if (count === 0) return false;
          await record(tx, stage, owner, 'RECOVERY_CODE_USED', { before: { recoveryCode: 'unused' }, after: { recoveryCode: 'used' } });
          return true;
        });
      }

      const step = matchTotpStep(readSecret(row.secret), parsed.code, now);
      if (step === null) return false;
      const { count } = await prisma[factorModel].updateMany({
        where: { ...by(owner.id), secret: row.secret, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
        data: { lastUsedStep: step },
      });
      return count === 1;
    },
  };
}
