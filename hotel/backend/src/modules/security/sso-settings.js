import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { configuredProviders, lookupTenant } from '../auth/sso-providers.js';

/**
 * Otelin kurumsal giriş ayarı (modül 71): hangi hesaplarla girilir, telefondaki kod ayrıca sorulur mu.
 *
 * Giriş hesaba bağlıdır, otele değil: kişi zincirde birkaç otelde çalışıyorsa HEPSİNDE açık olmalı. Yoksa tek bir otelin yöneticisi
 * kendi Microsoft kurumunu yazıp, öteki otellerde yetkisi olan birinin yerine geçebilirdi.
 */

/** Otelin kaydı yokken geçerli ayar. */
const SSO_OFF = Object.freeze({ googleEnabled: false, microsoftDomain: null, microsoftTenantId: null, trusted: false });

export const SSO_IDENTITY_SELECT = Object.freeze({ provider: true, email: true, lastLoginAt: true, createdAt: true });

/** @param {{ provider: string, email: string, lastLoginAt: Date, createdAt: Date }} row */
export const toSsoIdentityDto = (row) => ({ provider: row.provider, email: row.email, lastLoginAt: row.lastLoginAt.toISOString(), linkedAt: row.createdAt.toISOString() });

/** Kişinin çalıştığı otellerin ayarları; hiç kaydedilmemiş otel "kapalı" sayılır. @param {any} client @param {{ id: string, hotelId: string }} user */
async function settingsOfUserHotels(client, user) {
  const hotels = await client.hotel.findMany({
    where: { deletedAt: null, OR: [{ id: user.hotelId }, { memberships: { some: { userId: user.id } } }] },
    select: { sso: { select: { googleEnabled: true, microsoftTenantId: true, trusted: true } } },
  });
  return hotels.map((hotel) => hotel.sso ?? SSO_OFF);
}

/**
 * Bu hesapla girebilir mi.
 * @param {any} client @param {{ id: string, hotelId: string }} user
 * @param {{ provider: 'GOOGLE' | 'MICROSOFT', tenantId: string | null }} account
 */
export async function ssoAllowed(client, user, { provider, tenantId }) {
  const settings = await settingsOfUserHotels(client, user);
  return settings.length > 0 && settings.every((row) => (provider === 'GOOGLE' ? row.googleEnabled : row.microsoftTenantId !== null && row.microsoftTenantId === tenantId));
}

/**
 * Kurumsal hesabın doğrulaması telefondaki kodun yerine geçer mi. Otel yöntemi kapattıysa açık oturumda da geçmez.
 * @param {any} client @param {{ id: string, hotelId: string }} user @param {'GOOGLE' | 'MICROSOFT'} provider
 */
export async function ssoTrusted(client, user, provider) {
  const settings = await settingsOfUserHotels(client, user);
  return settings.length > 0 && settings.every((row) => row.trusted && (provider === 'GOOGLE' ? row.googleEnabled : row.microsoftTenantId !== null));
}

const fields = ({ googleEnabled, microsoftDomain, trusted }) => ({ googleEnabled, microsoftDomain, trusted });

/** @param {any} client @param {string} hotelId */
async function readSettings(client, hotelId) {
  const row = await client.hotelSso.findUnique({ where: { hotelId } });
  return { ...fields(row ?? SSO_OFF), microsoftTenantId: row?.microsoftTenantId ?? null, updatedAt: row?.updatedAt.toISOString() ?? null, updatedBy: row?.updatedBy ?? null };
}

/** Ayar ve sunucuda kurulu yöntemler; hiçbiri kurulu değilse ekran bölümü göstermez. @param {string} hotelId */
export async function getSsoSettings(hotelId) {
  const { microsoftTenantId: _tenant, ...settings } = await readSettings(prisma, hotelId);
  return { available: configuredProviders(), settings };
}

/**
 * @param {string} hotelId
 * @param {{ googleEnabled: boolean, microsoftDomain: string, trusted: boolean, expectedUpdatedAt: Date | null }} input
 * @param {{ email: string }} actor
 */
export async function saveSsoSettings(hotelId, { googleEnabled, microsoftDomain, trusted, expectedUpdatedAt }, actor) {
  const current = await readSettings(prisma, hotelId);
  const available = configuredProviders();
  if (googleEnabled && !current.googleEnabled && !available.includes('GOOGLE')) throw new ValidationError('Google ile giriş bu sunucuda kurulu değil', { field: 'googleEnabled' });
  if (microsoftDomain && !current.microsoftDomain && !available.includes('MICROSOFT')) throw new ValidationError('Microsoft ile giriş bu sunucuda kurulu değil', { field: 'microsoftDomain' });

  // Dışarıya giden istek işlemin DIŞINDA; alan adı değişmediyse yeniden sorulmaz.
  let microsoftTenantId = null;
  if (microsoftDomain) microsoftTenantId = microsoftDomain === current.microsoftDomain ? current.microsoftTenantId : await lookupTenant(microsoftDomain);

  const data = { googleEnabled, microsoftDomain: microsoftDomain || null, microsoftTenantId, trusted, updatedBy: actor.email };
  await writeWithEvents(async (tx, stage) => {
    const before = await readSettings(tx, hotelId);
    if (expectedUpdatedAt) {
      const { count } = await tx.hotelSso.updateMany({ where: { hotelId, updatedAt: expectedUpdatedAt }, data });
      if (count === 0) throw new StaleWriteError();
    } else {
      // Ekran "hiç kaydedilmemiş" görüyordu; arada başkası kaydettiyse satır vardır.
      const { count } = await tx.hotelSso.createMany({ data: { hotelId, ...data }, skipDuplicates: true });
      if (count === 0) throw new StaleWriteError();
    }
    await recordAudit(tx, { hotelId, entity: 'HotelSso', entityId: hotelId, action: 'UPDATE', before: fields(before), after: fields(data) });
    await stage('security.sso.updated', { hotelId, providers: [...(googleEnabled ? ['GOOGLE'] : []), ...(microsoftTenantId ? ['MICROSOFT'] : [])], trusted });
  });
  return getSsoSettings(hotelId);
}
