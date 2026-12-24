import { SUPPORT_PERMISSIONS } from '@hotelos/hotel-contracts';
import { prisma } from '../db.js';
import { credentialStamp } from './platform-stamp.js';
import { createReadCache } from './read-cache.js';

/**
 * Destek oturumunun kimliği (modül 71): otelin onayladığı süreli erişim. Token otelin anahtarıyla imzalıdır ama bir kullanıcı
 * oturumu değildir: `support` alanında erişimin kimliğini taşır ve her istekte erişimin hâlâ açık olduğuna bakılır. Otel
 * erişimi bitirince token'ın süresi beklenmez. Destek kişisinin şifresi ya da iki adımlı girişi değişince de düşer (`cred`):
 * çalınan bir platform hesabı kapatılırken otelde açık kapı kalmasın.
 *
 * Kimliğin rolü ADMIN'dir (menü ve ekranlar yöneticininki gibi görünsün); izinleri ise yalnız görüntüleme listesidir ve
 * değiştiren her istek kapıda düşer (`modules/security/support-gate.js`).
 */

/** Önbellek süreç içidir: bitirme aynı süreçte hemen, başka süreçte en geç bu kadar sonra görülür. */
const ACCESS_TTL_MS = 5_000;
const ACCESS_MAX_ENTRIES = 1_000;
const accessCache = createReadCache({ ttlMs: ACCESS_TTL_MS, maxEntries: ACCESS_MAX_ENTRIES });

/** Kayıtlarda destek kullanıcısı böyle görünür; aynı e-postalı otel personeliyle karışmaz. @param {string} email */
export const supportActor = (email) => `FlexAI destek (${email})`;

function openAccess(accessId) {
  return accessCache.get(accessId, async () => {
    const access = await prisma.supportAccess.findFirst({
      where: { id: accessId, status: 'APPROVED', closedAt: null, platformUser: { isActive: true } },
      select: { hotelId: true, platformUserId: true, expiresAt: true, platformUser: { select: { email: true, passwordHash: true, twoFactor: { select: { enabledAt: true } } } } },
    });
    if (!access) return null;
    const { platformUser, ...rest } = access;
    return { ...rest, email: platformUser.email, stamp: credentialStamp(platformUser) };
  });
}

/**
 * @param {{ support: string, cred: string, userId: string, hotelId: string }} payload doğrulanmış token
 */
export async function supportIdentity({ support: accessId, cred, userId, hotelId }) {
  const access = await openAccess(accessId);
  if (!access || access.platformUserId !== userId || access.hotelId !== hotelId || access.stamp !== cred) return null;
  if (!access.expiresAt || access.expiresAt.getTime() <= Date.now()) return null;
  return {
    userId,
    email: supportActor(access.email),
    hotelId,
    homeHotelId: hotelId,
    sessionId: null,
    role: 'ADMIN',
    limited: false,
    permissions: [...SUPPORT_PERMISSIONS],
    support: { accessId },
  };
}

/** Erişim bitti / onaylandı. @param {string} accessId */
export const forgetSupportAccess = (accessId) => accessCache.delete(accessId);

/** Destek kişisinin şifresi / iki adımlı girişi değişti: hangi erişimleri olduğuna bakılmadan hepsi yeniden okunur. */
export const clearSupportCache = () => accessCache.clear();
