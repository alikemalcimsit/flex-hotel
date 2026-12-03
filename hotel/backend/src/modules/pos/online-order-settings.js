import { currentActor } from '@hotelos/core';
import { FOOD_PLATFORMS, onlineOrderGuestPath } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { loadPortalSettings } from '../guest-portal/shared.js';
import { loadGatewaySettings } from '../payment-gateway/shared.js';
import { getHotelSettings } from '../settings/service.js';
import { money, prisma } from './shared.js';

/**
 * Online paket sipariş sayfasının ayarı (modül 42'nin public sayfası). Satır yoksa kapalı varsayılanlar. Sayfa
 * misafir uygulamasındadır; adresi misafir portalının dış adresiyle kurulur (yoksa personel göreli yolu görür).
 */

/** Satır yokken geçerli değerler (migration'daki varsayılanlarla aynı). */
export const DEFAULT_ONLINE_ORDER_SETTINGS = Object.freeze({
  isEnabled: false,
  outletId: null,
  allowDoorCash: true,
  allowDoorCard: true,
  allowOnlinePay: false,
  hours: [],
  slotMinutes: 30,
  maxOrdersPerSlot: 0,
  zones: [],
  paymentMinutes: 15,
  confirmMinutes: 20,
  maxActivePerPhone: 2,
  notice: null,
});

/**
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client @param {string} hotelId
 * @returns {Promise<typeof DEFAULT_ONLINE_ORDER_SETTINGS & { updatedAt: string | null, updatedBy: string | null }>}
 */
export async function loadOnlineOrderSettings(client, hotelId) {
  const row = await client.onlineOrderSettings.findUnique({ where: { hotelId } });
  if (!row) return { ...DEFAULT_ONLINE_ORDER_SETTINGS, updatedAt: null, updatedBy: null };
  return {
    isEnabled: row.isEnabled,
    outletId: row.outletId,
    allowDoorCash: row.allowDoorCash,
    allowDoorCard: row.allowDoorCard,
    allowOnlinePay: row.allowOnlinePay,
    hours: Array.isArray(row.hours) ? row.hours : [],
    slotMinutes: row.slotMinutes,
    maxOrdersPerSlot: row.maxOrdersPerSlot,
    zones: (Array.isArray(row.zones) ? row.zones : []).map((zone) => ({ ...zone, fee: money(zone.fee), minOrder: money(zone.minOrder) })),
    paymentMinutes: row.paymentMinutes,
    confirmMinutes: row.confirmMinutes,
    maxActivePerPhone: row.maxActivePerPhone,
    notice: row.notice,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

/**
 * Online ödeme açılabilir mi: Sanal POS açık, sunucunun dış adresi ve misafir portalı adresi var (ödeme sonrası takip
 * sayfasına dönüş), iyzico'da anahtar girilmiş.
 * @param {string} hotelId
 * @returns {Promise<{ ready: boolean, reason: string | null, provider: string, environment: string }>}
 */
export async function onlinePaymentReadiness(hotelId) {
  const [gateway, portal] = await Promise.all([loadGatewaySettings(prisma, hotelId), loadPortalSettings(prisma, hotelId)]);
  const reason = !gateway.isEnabled
    ? 'Sanal POS ayarlarda kapalı'
    : !gateway.apiPublicUrl
      ? 'Sanal POS ayarında sunucunun dış adresi yok'
      : gateway.provider === 'IYZICO' && !gateway.credentialsSealed
        ? 'iyzico anahtarları girilmemiş'
        : !portal.publicBaseUrl
          ? 'Misafir portalının dış adresi tanımlı değil (ödeme sonrası takip sayfası orada açılır)'
          : null;
  return { ready: !reason, reason, provider: gateway.provider, environment: gateway.environment };
}

/** Ayar ekranı: ayar, paket servis noktaları, online ödeme hazırlığı, sayfa adresi, platform kaydı. @param {string} hotelId */
export async function getOnlineOrderSettings(hotelId) {
  const [settings, outlets, payment, portal, hotel] = await Promise.all([
    loadOnlineOrderSettings(prisma, hotelId),
    prisma.posOutlet.findMany({ where: { hotelId, kind: 'DELIVERY' }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, code: true, isActive: true } }),
    onlinePaymentReadiness(hotelId),
    loadPortalSettings(prisma, hotelId),
    getHotelSettings(hotelId),
  ]);
  const path = onlineOrderGuestPath(hotel.code);
  return {
    settings,
    outlets,
    onlinePayment: payment,
    page: { path, url: portal.publicBaseUrl ? `${portal.publicBaseUrl.replace(/\/+$/, '')}${path}` : null },
    platforms: FOOD_PLATFORMS,
  };
}

/**
 * Ayarı kaydeder (pos.setup). Satış noktası aktif paket servis noktası olmalı; online ödeme açılacaksa Sanal POS hazır
 * olmalı (yoksa müşteri ödeme adımında takılır).
 * @param {string} hotelId @param {any} input `onlineOrderSettingsSchema`
 */
export async function updateOnlineOrderSettings(hotelId, input) {
  const actor = currentActor();
  if (input.outletId) {
    const outlet = await prisma.posOutlet.findFirst({ where: { id: input.outletId, hotelId }, select: { kind: true, isActive: true } });
    if (!outlet || outlet.kind !== 'DELIVERY' || !outlet.isActive) throw new ValidationError('Aktif bir paket servis noktası seçin', { field: 'outletId' });
  }
  if (input.isEnabled && input.allowOnlinePay) {
    const payment = await onlinePaymentReadiness(hotelId);
    if (!payment.ready) throw new ConflictError(`Online ödeme açılamaz: ${payment.reason}.`, 'GATEWAY_NOT_READY');
  }
  const data = { ...input, hours: input.hours, zones: input.zones, updatedBy: actor };
  await writeWithEvents(async (tx, stage) => {
    const before = await loadOnlineOrderSettings(tx, hotelId);
    await tx.onlineOrderSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, { hotelId, entity: 'OnlineOrderSettings', entityId: hotelId, action: 'UPDATE', before: { isEnabled: before.isEnabled, outletId: before.outletId, zones: before.zones.length }, after: { isEnabled: input.isEnabled, outletId: input.outletId, zones: input.zones.length, online: input.allowOnlinePay } });
    await stage('pos.online_order.changed', { hotelId, onlineOrderId: null, status: null, change: 'SETTINGS' });
  });
  return getOnlineOrderSettings(hotelId);
}
