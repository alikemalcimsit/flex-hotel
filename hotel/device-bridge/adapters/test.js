import { randomUUID } from 'node:crypto';
import { defineAdapter, required } from './define.js';
import { DeviceAdapterError } from './errors.js';

/**
 * Test cihazları (modül 62): donanım olmadan kuyruğun bütün yolculuğu denensin diye kilit, santral ve POS cihazını taklit
 * eder; hiçbir yere bağlanmaz. Arka uç köprüsüz Test cihazını kendi çalıştırır; köprüye atanırsa köprü çalıştırır.
 *
 * Ayardaki **test davranışı**: Kabul eder → başarı (sahte kart seri no / onay kodu); Reddeder → kalıcı hata (`T-REJECTED`,
 * yeniden denenmez → elle yapılacak görevi); Ulaşılamaz → geçici hata (`T-UNAVAILABLE`, kuyruk yeniden dener, hak bitince
 * görev). Kodlar `T-` önekli: gerçek cihaz kodu gibi görünmesin.
 */

/** @param {Record<string, any>} config */
function gate(config) {
  if (config.behavior === 'UNAVAILABLE') throw new DeviceAdapterError('Cihaza ulaşılamadı (test: ulaşılamaz davranışı seçili)', { code: 'T-UNAVAILABLE', retryable: true });
  if (config.behavior === 'REJECT') throw new DeviceAdapterError('Cihaz isteği reddetti (test: ret davranışı seçili)', { code: 'T-REJECTED' });
}

const serial = () => `TKEY-${randomUUID().slice(0, 8).toUpperCase()}`;

/** @param {{ config: Record<string, any> }} options */
export function createTestLockAdapter({ config }) {
  /** @param {Record<string, any>} payload @param {string} kind */
  const cut = async (payload, kind) => {
    gate(config);
    const count = Math.max(1, Number(payload.keyCount ?? 1));
    return { message: `${count} ${kind} kart kodlandı (test; oda ${required(payload, 'roomNumber')}, ${payload.validTo ? `geçerlilik ${String(payload.validTo).replace('T', ' ')}` : 'süresiz'})`, data: { keys: count, serials: Array.from({ length: count }, serial) } };
  };
  return defineAdapter({
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey', 'moveKey', 'readKey'],
    async testConnection() {
      if (config.behavior === 'UNAVAILABLE') throw new DeviceAdapterError('Kilit sunucusuna ulaşılamadı (test)', { code: 'T-UNAVAILABLE', retryable: true });
      return { message: 'Test kilit sistemi hazır (donanım yok; hiçbir yere bağlanılmadı)' };
    },
    handlers: {
      encodeKey: (payload) => cut(payload, 'yeni'),
      duplicateKey: (payload) => cut(payload, 'kopya'),
      async revokeKey(payload) {
        gate(config);
        return { message: `Oda ${required(payload, 'roomNumber')} kartları geçersiz (test)` };
      },
      async moveKey(payload) {
        gate(config);
        return { message: `Kartlar oda ${required(payload, 'previousRoomNumber')} → ${required(payload, 'roomNumber')} taşındı (test)` };
      },
      async readKey() {
        gate(config);
        return { message: 'Kart okundu (test): kartta oda bilgisi yok', data: { roomNumber: null } };
      },
    },
  });
}

/** @param {{ config: Record<string, any> }} options */
export function createTestPbxAdapter({ config }) {
  const ok = async (message) => {
    gate(config);
    return { message: `${message} (test)` };
  };
  return defineAdapter({
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall'],
    async testConnection() {
      if (config.behavior === 'UNAVAILABLE') throw new DeviceAdapterError('Santrale ulaşılamadı (test)', { code: 'T-UNAVAILABLE', retryable: true });
      return { message: 'Test santrali hazır (donanım yok; hiçbir yere bağlanılmadı)' };
    },
    handlers: {
      openLine: (payload) => ok(`Dahili ${required(payload, 'extension')} açıldı`),
      closeLine: (payload) => ok(`Dahili ${required(payload, 'extension')} kapatıldı`),
      moveLine: (payload) => ok(`Hat dahili ${required(payload, 'previousExtension')} → ${required(payload, 'extension')} taşındı`),
      setDnd: (payload) => ok(`Dahili ${required(payload, 'extension')} rahatsız etmeyin ${payload.enabled ? 'açık' : 'kapalı'}`),
      wakeupCall: (payload) => ok(`Dahili ${required(payload, 'extension')} uyandırma araması`),
    },
  });
}

/**
 * Test POS cihazı (kart ödemesi). Gerçek POS cihazı (Ingenico, Verifone, Beko, Pavo…) seçimi otelin / bankanın kararını
 * bekliyor: arayüzde yalnız `chargeCard` yeteneği ve bu test adaptörü var.
 * @param {{ config: Record<string, any> }} options
 */
export function createTestPaymentAdapter({ config }) {
  return defineAdapter({
    capabilities: ['chargeCard'],
    async testConnection() {
      if (config.behavior === 'UNAVAILABLE') throw new DeviceAdapterError('POS cihazına ulaşılamadı (test)', { code: 'T-UNAVAILABLE', retryable: true });
      return { message: 'Test POS cihazı hazır (gerçek ödeme alınmaz)' };
    },
    handlers: {
      async chargeCard(payload) {
        gate(config);
        const amount = required(payload, 'amount');
        return { message: `${amount} ${payload.currency ?? 'TRY'} onaylandı (test; karttan para çekilmedi)`, data: { approvalCode: `T${randomUUID().slice(0, 6).toUpperCase()}`, amount } };
      },
    },
  });
}
