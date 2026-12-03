import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEVICE_ACTION_CAPABILITY,
  callChargeOf,
  callDurationSeconds,
  DEVICE_CATEGORY_CAPABILITIES,
  DEVICE_PROVIDERS,
  checkInSchema,
  deviceCommandResultSchema,
  deviceConfigProblems,
  deviceConfigWithDefaults,
  devicePhoneActionSchema,
  deviceProviderSelectable,
  deviceRetryAt,
  deviceSaveSchema,
  deviceSupports,
  extensionFor,
  parseBridgeToken,
} from './index.js';

/** Donanım sözleşmeleri (modül 62): sağlayıcı kataloğu, cihaz formu, köprü protokolü. */

const BRIDGE = '11111111-1111-4111-8111-111111111111';
const base = (patch = {}) => ({ name: 'Kilit sistemi', category: 'LOCK', provider: 'TEST_LOCK', isEnabled: true, ...patch });

describe('sağlayıcı kataloğu', () => {
  it('kodlar tekil; yetenekler kategorinin alt kümesi; doküman bekleyenin adaptörü yok, hazırların var', () => {
    const codes = DEVICE_PROVIDERS.map((provider) => provider.code);
    assert.equal(new Set(codes).size, codes.length);
    for (const provider of DEVICE_PROVIDERS) {
      const allowed = DEVICE_CATEGORY_CAPABILITIES[provider.category];
      assert.ok(provider.capabilities.every((capability) => allowed.includes(capability)), provider.code);
      if (provider.status === 'DOCS_PENDING') assert.equal(provider.adapter, null, provider.code);
      else assert.ok(provider.adapter && provider.capabilities.length > 0, provider.code);
      assert.ok(provider.note.length > 20, `${provider.code} notu`);
      if (provider.status === 'BETA') assert.match(provider.source ?? '', /^https:\/\//, `${provider.code} kaynağı`);
    }
    // Her kategoride en az bir sağlayıcı ve hazır bir test cihazı; POS'ta yalnız test (karar bekliyor).
    for (const category of ['LOCK', 'PBX', 'PAYMENT_TERMINAL']) assert.ok(DEVICE_PROVIDERS.some((provider) => provider.category === category && provider.status === 'READY'));
    assert.deepEqual(DEVICE_PROVIDERS.filter((provider) => provider.category === 'PAYMENT_TERMINAL').map((provider) => provider.code), ['TEST_PAYMENT']);
    assert.ok(DEVICE_PROVIDERS.filter((provider) => provider.category === 'LOCK').length >= 3 && DEVICE_PROVIDERS.filter((provider) => provider.category === 'PBX').length >= 3, 'her kategoride birkaç sistem');
    assert.deepEqual([deviceProviderSelectable('SALTO'), deviceProviderSelectable('KAREL'), deviceProviderSelectable('YOK')], [true, false, false]);
    assert.deepEqual([deviceSupports('SALTO', 'moveKey'), deviceSupports('FIAS_LOCK', 'moveKey'), deviceSupports('KAREL', 'testConnection')], [false, true, true]);
    assert.ok(Object.values(DEVICE_ACTION_CAPABILITY).every((capability) => capability === 'testConnection' || Object.values(DEVICE_CATEGORY_CAPABILITIES).some((list) => list.includes(capability))));
  });

  it('bağlantı alanları: zorunlu, sayı aralığı, seçim; kayıtlı sır yeniden istenmez; varsayılanlar', () => {
    assert.deepEqual(deviceConfigProblems('ASTERISK_AMI', { host: '', port: 70000, defaultLineClass: '9' }, {}), {
      'config.host': 'Santral (IP) gerekli',
      'config.port': 'AMI portu 1–65535 arası tam sayı olmalı',
      'config.username': 'AMI kullanıcı adı gerekli',
      'secrets.secret': 'AMI şifresi gerekli',
      'config.defaultLineClass': 'Hat sınıfı (girişte): geçersiz seçim',
    });
    assert.deepEqual(deviceConfigProblems('ASTERISK_AMI', { host: '10.0.0.5', username: 'fh' }, {}, ['secret']), {});
    assert.deepEqual(deviceConfigWithDefaults('FIAS_LOCK', { listenPort: '6000' }), { listenPort: 6000, bindAddress: '0.0.0.0', workstation: 'FLEXHOTEL', defaultEncoder: '1', answerTimeoutSeconds: 60 });
  });
});

describe('cihaz formu', () => {
  it('Test cihazı köprüsüz açılır; köprü isteyen sistem köprüsüz açılamaz; doküman bekleyen açılamaz ama kapalı kaydedilir', () => {
    assert.equal(deviceSaveSchema.safeParse(base()).success, true);
    const salto = deviceSaveSchema.safeParse(base({ provider: 'SALTO', config: { host: '10.0.0.9', port: 8090, defaultEncoder: '1' } }));
    assert.deepEqual(salto.error.issues.map((issue) => issue.path.join('.')), ['bridgeId']);
    assert.equal(deviceSaveSchema.safeParse(base({ provider: 'SALTO', bridgeId: BRIDGE, config: { host: '10.0.0.9', port: 8090, defaultEncoder: '1' } })).success, true);
    const pending = deviceSaveSchema.safeParse(base({ provider: 'ONITY', bridgeId: BRIDGE }));
    assert.match(pending.error.issues[0].message, /doküman bekleniyor/);
    assert.equal(deviceSaveSchema.safeParse(base({ provider: 'ONITY', isEnabled: false })).success, true);
    assert.equal(deviceSaveSchema.safeParse(base({ category: 'PBX' })).error.issues[0].path[0], 'provider', 'sistem türe ait olmalı');
  });

  it('kodlayıcılar tekil; dahili kalıbı {room} içerir', () => {
    const duplicate = deviceSaveSchema.safeParse(base({ encoders: [{ code: '1', label: 'Resepsiyon' }, { code: '1', label: 'Arka ofis' }] }));
    assert.equal(duplicate.error.issues[0].path[0], 'encoders');
    assert.equal(deviceSaveSchema.parse(base({ extensionPattern: '' })).extensionPattern, '{room}');
    assert.equal(deviceSaveSchema.safeParse(base({ extensionPattern: '2000' })).success, false);
    assert.equal(extensionFor('2{room}', '204'), '2204');
  });

  it('giriş formunda kart; telefon işlemleri; yeniden deneme aralığı', () => {
    const parsed = checkInSchema.parse({ expectedUpdatedAt: new Date().toISOString(), guest: { idType: 'PASSPORT', idNumber: 'C01X00T47', nationality: 'DE' }, doorKeys: { count: '3', encoderCode: '' } });
    assert.deepEqual(parsed.doorKeys, { count: 3, encoderCode: null });
    assert.equal(checkInSchema.safeParse({ expectedUpdatedAt: new Date().toISOString(), guest: { idType: 'PASSPORT', idNumber: 'C01X00T47', nationality: 'DE' }, doorKeys: { count: 9 } }).success, false);
    assert.equal(devicePhoneActionSchema.safeParse({ action: 'WAKEUP_CALL', at: '2026-12-03T07:30' }).success, true);
    assert.equal(devicePhoneActionSchema.safeParse({ action: 'WAKEUP_CALL', at: '07:30' }).success, false);
    const now = new Date('2026-12-02T12:00:00Z');
    assert.equal(deviceRetryAt(1, now).getTime() - now.getTime(), 15_000);
    assert.equal(deviceRetryAt(4, now), null);
  });
});

describe('köprü protokolü', () => {
  it('anahtar biçimi ve sonuç gövdesi', () => {
    const token = `fdb_abcd1234_${'A'.repeat(43)}`;
    assert.deepEqual(parseBridgeToken(token), { prefix: 'abcd1234' });
    assert.equal(parseBridgeToken('fhk_abcd1234_x'), null);
    assert.equal(deviceCommandResultSchema.safeParse({ ok: true, message: 'tamam', data: { keys: 2 } }).success, true);
    assert.equal(deviceCommandResultSchema.safeParse({ ok: false, code: 'T-REJECTED', message: 'ret', retryable: false }).success, true);
    assert.equal(deviceCommandResultSchema.safeParse({ ok: false, message: 'eksik' }).success, false);
  });
});

describe('konuşma ücreti (santral kaydından folyoya)', () => {
  const tariff = (over = {}) => ({ callCharging: true, callRatePerMinute: '5', callMarkupPercent: 0, ...over });

  it('süre: FIAS SSDDss (HHMMSS) ya da saniye', () => {
    assert.equal(callDurationSeconds('000125'), 85);
    assert.equal(callDurationSeconds('010000'), 3600);
    assert.equal(callDurationSeconds('90'), 90);
    assert.equal(callDurationSeconds(null), 0);
    assert.equal(callDurationSeconds('abc'), 0);
  });

  it('santral tutar gönderdiyse o esas (kuruş), üstüne kâr payı', () => {
    assert.equal(callChargeOf({ amountMinor: '1250', duration: '000300' }, tariff()), '12.50');
    assert.equal(callChargeOf({ amountMinor: '1000', duration: '000300' }, tariff({ callMarkupPercent: 20 })), '12.00');
    assert.equal(callChargeOf({ amountMinor: '333', duration: null }, tariff({ callMarkupPercent: 10 })), '3.67', 'kuruş yukarı yuvarlanır (3,663 → 3,67)');
  });

  it('tutar yoksa dakika tarifesi: başlayan dakika tam sayılır', () => {
    assert.equal(callChargeOf({ amountMinor: null, duration: '000125' }, tariff()), '10.00');
    assert.equal(callChargeOf({ amountMinor: '0', duration: '000060' }, tariff({ callRatePerMinute: '2.5', callMarkupPercent: 10 })), '2.75');
  });

  it('ücret doğmaz: kapalı, cevapsız / sıfır süre, tarifesiz', () => {
    assert.equal(callChargeOf({ amountMinor: '1250', duration: '000300' }, tariff({ callCharging: false })), null);
    assert.equal(callChargeOf({ amountMinor: null, duration: '000000' }, tariff()), null);
    assert.equal(callChargeOf({ amountMinor: null, duration: '000300' }, tariff({ callRatePerMinute: '0' })), null);
  });

  it('cihaz formu tarife alanlarını denetler', () => {
    const base = { name: 'Santral', category: 'PBX', provider: 'TEST_PBX' };
    const ok = deviceSaveSchema.parse({ ...base, callCharging: true, callRatePerMinute: '2,5', callMarkupPercent: 15 });
    assert.equal(ok.callRatePerMinute, '2.50');
    assert.equal(ok.callMarkupPercent, 15);
    assert.equal(deviceSaveSchema.parse(base).callCharging, false);
    assert.equal(deviceSaveSchema.safeParse({ ...base, callMarkupPercent: 900 }).success, false);
    assert.equal(deviceSaveSchema.safeParse({ ...base, callRatePerMinute: '-1' }).success, false);
  });
});
