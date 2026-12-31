import { DEFAULT_TWO_FACTOR_GRACE_DAYS, DEFAULT_TWO_FACTOR_ROLES, MIN_PASSWORD_LENGTH, ROLES, twoFactorState } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { secretKeyConfigured } from '../../lib/secret-box.js';
import { writeWithEvents } from '../../lib/write.js';
import { ssoTrusted } from './sso-settings.js';
import { resolveEffectivePermissions } from '../roles/service.js';

/**
 * Otelin güvenlik kuralı (modül 71): iki adımlı girişin zorunlu olduğu roller, kurulum süresi, en kısa şifre, dosya indirme onayı.
 *
 * İki adımlı giriş hesaba bağlıdır, otele değil: kişi zincirde birkaç otelde çalışıyorsa oteller arasında EN SIKI kural geçerlidir
 * (birinde bile zorunluysa zorunlu). Muaf: demo otelleri (ortak kullanılan, süreli hesaplar) ve şifreleme anahtarı
 * (`SETTINGS_SECRET_KEY`) tanımlı olmayan sunucu (sır saklanamaz; kimse kapıda kalmasın).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** "Kurmayanlar" listesinin üst sınırı; toplam ayrıca verilir. */
const PENDING_LIST_LIMIT = 50;

const DEFAULT_POLICY = Object.freeze({
  twoFactorRoles: DEFAULT_TWO_FACTOR_ROLES,
  twoFactorGraceDays: DEFAULT_TWO_FACTOR_GRACE_DAYS,
  minPasswordLength: MIN_PASSWORD_LENGTH,
  exportApproval: false,
});

const POLICY_SELECT = Object.freeze({ twoFactorRoles: true, twoFactorGraceDays: true, minPasswordLength: true });

/**
 * Kişinin çalıştığı otellerin kurallarının birleşimi (en sıkısı).
 * @param {any} client
 * @param {{ id: string, hotelId: string, role: string }} user
 * @returns {Promise<{ required: boolean, graceDays: number, minPasswordLength: number }>}
 */
export async function rulesFor(client, user) {
  const hotels = await client.hotel.findMany({
    where: { OR: [{ id: user.hotelId }, { memberships: { some: { userId: user.id } } }] },
    select: { id: true, isDemo: true, securityPolicy: { select: POLICY_SELECT }, memberships: { where: { userId: user.id }, select: { role: true } } },
  });
  const available = secretKeyConfigured();
  let graceDays = null;
  let minPasswordLength = MIN_PASSWORD_LENGTH;
  for (const hotel of hotels) {
    const policy = hotel.securityPolicy ?? DEFAULT_POLICY;
    minPasswordLength = Math.max(minPasswordLength, policy.minPasswordLength);
    const role = hotel.id === user.hotelId ? user.role : hotel.memberships[0]?.role;
    if (!available || hotel.isDemo || !policy.twoFactorRoles.includes(role)) continue;
    graceDays = Math.min(graceDays ?? policy.twoFactorGraceDays, policy.twoFactorGraceDays);
  }
  return { required: graceDays !== null, graceDays: graceDays ?? 0, minPasswordLength };
}

/**
 * Kişinin iki adımlı giriş durumu (giriş ve token yenilemede). Zorunluluk kişiyi ilk kez ilgilendirdiğinde kurulum süresi
 * başlar; zorunluluk kalkarsa süre silinir (yeniden gelirse baştan işler).
 *
 * Kurumsal hesapla açılan oturumda otel o hesabın doğrulamasını yeterli sayıyorsa kurulum istenmez. Kişinin süresine dokunulmaz:
 * yoksa bir kurumsal bir şifreli girerek süre sonsuza kadar uzatılırdı. Yüz / parmak izine bağlı oturum da böyledir (modül 73):
 * cihaz kişiyi doğrulamadan imza atmaz, yani hem telefon hem sahibi oradadır. Şifreyle girişte zorunluluk sürer.
 *
 * @param {any} client
 * @param {{ id: string, hotelId: string, role: string, twoFactorGraceUntil: Date | null }} user
 * @param {{ now?: Date, ssoProvider?: 'GOOGLE' | 'MICROSOFT' | null, hasPasskey?: boolean }} [session]
 */
export async function evaluateTwoFactor(client, user, { now = new Date(), ssoProvider = null, hasPasskey = false } = {}) {
  const [{ required, graceDays }, record] = await Promise.all([
    rulesFor(client, user),
    client.userTwoFactor.findUnique({ where: { userId: user.id }, select: { enabledAt: true } }),
  ]);
  const enabled = Boolean(record?.enabledAt);
  if (hasPasskey || (ssoProvider && (await ssoTrusted(client, user, ssoProvider)))) return twoFactorState({ enabled, required: false, graceUntil: null }, now);
  let graceUntil = user.twoFactorGraceUntil;
  if (required && !enabled && !graceUntil) graceUntil = new Date(now.getTime() + graceDays * DAY_MS);
  if (!required) graceUntil = null;
  if (graceUntil?.getTime() !== user.twoFactorGraceUntil?.getTime()) {
    // `updatedAt` değişmesin: kullanıcı düzenleme formu bu alanı sürüm damgası olarak kullanır.
    await client.$executeRaw`UPDATE "User" SET "twoFactorGraceUntil" = ${graceUntil ? graceUntil.toISOString() : null}::timestamp WHERE "id" = ${user.id}`;
  }
  return twoFactorState({ enabled, required, graceUntil }, now);
}

/**
 * Yeni şifre kişinin çalıştığı otellerin kuralına uyuyor mu.
 * @param {number} minPasswordLength @param {string} password @param {string} [field]
 */
export function assertPasswordLength(minPasswordLength, password, field = 'password') {
  if (password.length < minPasswordLength) throw new ValidationError(`Bu otelde şifre en az ${minPasswordLength} karakter olmalı`, { field });
}

/** Otelin kendi kuralı (yeni kullanıcı açarken). @param {any} client @param {string} hotelId */
export async function hotelMinPasswordLength(client, hotelId) {
  const row = await client.hotelSecurityPolicy.findUnique({ where: { hotelId }, select: { minPasswordLength: true } });
  return row?.minPasswordLength ?? DEFAULT_POLICY.minPasswordLength;
}

/** @param {string} hotelId */
async function readPolicy(client, hotelId) {
  const row = await client.hotelSecurityPolicy.findUnique({ where: { hotelId } });
  const { twoFactorRoles, twoFactorGraceDays, minPasswordLength, exportApproval } = row ?? DEFAULT_POLICY;
  return {
    twoFactorRoles: ROLES.filter((role) => twoFactorRoles.includes(role)),
    twoFactorGraceDays,
    minPasswordLength,
    exportApproval,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/**
 * Güvenlik ekranı: kural + kim kurmuş, kim kurmamış. Zincirden erişimle gelen kişiler de sayılır (otelin verisini görürler).
 * @param {string} hotelId
 */
export async function getSecurityOverview(hotelId) {
  const [policy, hotel] = await Promise.all([
    readPolicy(prisma, hotelId),
    prisma.hotel.findFirst({ where: { id: hotelId }, select: { isDemo: true } }),
  ]);
  const inRoles = {
    isActive: true,
    OR: [
      { hotelId, role: { in: policy.twoFactorRoles } },
      { hotels: { some: { hotelId, role: { in: policy.twoFactorRoles } } } },
    ],
  };
  const everyone = { isActive: true, OR: [{ hotelId }, { hotels: { some: { hotelId } } }] };
  const hasTwoFactor = { twoFactor: { is: { enabledAt: { not: null } } } };
  const missing = { ...inRoles, NOT: hasTwoFactor };
  const [people, enabled, pendingTotal, pending] = await Promise.all([
    prisma.user.count({ where: everyone }),
    prisma.user.count({ where: { ...everyone, ...hasTwoFactor } }),
    prisma.user.count({ where: missing }),
    prisma.user.findMany({
      where: missing,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: PENDING_LIST_LIMIT,
      select: { id: true, name: true, email: true, role: true, hotelId: true, twoFactorGraceUntil: true, hotels: { where: { hotelId }, select: { role: true } } },
    }),
  ]);
  const exempt = hotel?.isDemo ? 'DEMO' : secretKeyConfigured() ? null : 'NO_SECRET_KEY';
  return {
    policy,
    /** Kural kayıtlı ama işlemiyor: demo oteli ya da sunucuda şifreleme anahtarı yok. */
    exempt,
    people,
    enabled,
    pendingTotal,
    pending: pending.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.hotelId === hotelId ? user.role : (user.hotels[0]?.role ?? user.role),
      graceUntil: user.twoFactorGraceUntil?.toISOString() ?? null,
    })),
  };
}

/** İsteyen kendi isteğini onaylayamaz: tek yetkilisi olan otelde kural kimseyi indirtmez. @param {any} client @param {string} hotelId */
async function assertTwoDeciders(client, hotelId) {
  const granted = await Promise.all(ROLES.map((role) => resolveEffectivePermissions(hotelId, role)));
  const roles = ROLES.filter((_, index) => granted[index].includes(PERMISSIONS.APPROVALS_DECIDE));
  const deciders = await client.user.count({ where: { isActive: true, OR: [{ hotelId, role: { in: roles } }, { hotels: { some: { hotelId, role: { in: roles } } } }] } });
  if (deciders < 2) throw new ValidationError('Bu kural için onay verebilen en az iki aktif kişi olmalı', { field: 'exportApproval' });
}

/**
 * @param {string} hotelId
 * @param {{ twoFactorRoles: string[], twoFactorGraceDays: number, minPasswordLength: number, exportApproval: boolean, expectedUpdatedAt: Date | null }} input
 * @param {{ email: string }} actor
 */
export async function savePolicy(hotelId, { expectedUpdatedAt, ...input }, actor) {
  await writeWithEvents(async (tx, stage) => {
    const before = await readPolicy(tx, hotelId);
    if (input.exportApproval && !before.exportApproval) await assertTwoDeciders(tx, hotelId);
    const data = { ...input, updatedBy: actor.email };
    if (expectedUpdatedAt) {
      const { count } = await tx.hotelSecurityPolicy.updateMany({ where: { hotelId, updatedAt: expectedUpdatedAt }, data });
      if (count === 0) throw new StaleWriteError();
    } else {
      // Ekran "hiç kaydedilmemiş" görüyordu; arada başkası kaydettiyse satır vardır.
      const { count } = await tx.hotelSecurityPolicy.createMany({ data: { hotelId, ...data }, skipDuplicates: true });
      if (count === 0) throw new StaleWriteError();
    }
    const fields = ({ twoFactorRoles, twoFactorGraceDays, minPasswordLength, exportApproval }) => ({ twoFactorRoles, twoFactorGraceDays, minPasswordLength, exportApproval });
    await recordAudit(tx, { hotelId, entity: 'HotelSecurityPolicy', entityId: hotelId, action: 'UPDATE', before: fields(before), after: fields(input) });
    await stage('security.policy.updated', { hotelId, twoFactorRoles: input.twoFactorRoles });
  });
  return getSecurityOverview(hotelId);
}
