import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTION_CAPABILITY, ADAPTER_FACTORIES, createAdapter } from '@hotelos/device-bridge';
import { DEVICE_ACTION_CAPABILITY, DEVICE_PROVIDERS } from '@hotelos/hotel-contracts';
import { commandSubject, deviceOptions, keyValidity, languageFor, manualInstruction, outcomeTransition, stayDeviceState } from './rules.js';

/** Donanım kuralları (modül 62): konaklamanın cihaz durumu, geçerlilik, sonuç geçişi; sözleşme ↔ köprü eşlemesi. */

const cmd = (action, status, roomNumber, extra = {}) => ({ action, status, roomNumber, ...extra });

describe('konaklamanın cihaz durumu', () => {
  it('son durum komutu odayı belirler; kopya kart ve iptal edilen sayılmaz; kapatma odayı boşaltır', () => {
    assert.deepEqual(stayDeviceState([], 'LOCK').activeRoom, null);
    const lock = [cmd('ENCODE_KEY', 'DONE', '101', { payload: { keyCount: 2 } }), cmd('DUPLICATE_KEY', 'DONE', '101'), cmd('MOVE_KEY', 'DONE', '103', { previousRoomNumber: '101' })];
    assert.equal(stayDeviceState(lock, 'LOCK').activeRoom, '103');
    assert.equal(stayDeviceState([...lock, cmd('REVOKE_KEY', 'PENDING', '103')], 'LOCK').activeRoom, null);
    assert.equal(stayDeviceState([...lock, cmd('REVOKE_KEY', 'CANCELLED', '103')], 'LOCK').activeRoom, '103');
    assert.equal(stayDeviceState([...lock, cmd('REVOKE_KEY', 'DONE', '103')], 'LOCK').lastOpen.action, 'MOVE_KEY');
    assert.equal(stayDeviceState([cmd('DUPLICATE_KEY', 'DONE', '101')], 'LOCK').activeRoom, null, 'kopya kart durumu değiştirmez');
    assert.equal(stayDeviceState([{ ...cmd('DUPLICATE_KEY', 'DONE', '101'), payload: { roommate: true } }], 'LOCK').activeRoom, '101', 'oda arkadaşının ilk kartı');
    assert.equal(stayDeviceState([cmd('ENCODE_KEY', 'FAILED', '101')], 'LOCK').activeRoom, '101', 'yapılamayan da sayılır (çıkışta iptal yine gider)');
    assert.equal(stayDeviceState([cmd('OPEN_LINE', 'DONE', '101'), cmd('ENCODE_KEY', 'DONE', '101')], 'PBX').last.action, 'OPEN_LINE', 'kategori ayrı');
  });

  it('geçerlilik otelin duvar saatiyle; çıkış saati geçmişse şimdi', () => {
    assert.deepEqual(keyValidity({ nowWall: '2026-12-02T15:04', checkOutDay: '2026-12-05', checkOutTime: '11:00' }), { validFrom: '2026-12-02T15:04', validTo: '2026-12-05T11:00' });
    assert.equal(keyValidity({ nowWall: '2026-12-05T13:00', checkOutDay: '2026-12-05', checkOutTime: '12:00' }).validTo, '2026-12-05T13:00');
    assert.equal(keyValidity({ nowWall: '2026-12-02T15:04', checkOutDay: '2026-12-05', checkOutTime: 'bozuk' }).validTo, '2026-12-05T12:00');
  });

  it('sonuç geçişi: tamam, geçici hata yeniden, hak bitince ve kalıcıda yapılamadı', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    assert.deepEqual(outcomeTransition({ ok: true }, 1, now), { status: 'DONE', nextAttemptAt: null });
    const retry = outcomeTransition({ ok: false, retryable: true }, 1, now);
    assert.equal(retry.status, 'PENDING');
    assert.equal(retry.nextAttemptAt.getTime() - now.getTime(), 15_000);
    assert.equal(outcomeTransition({ ok: false, retryable: true }, 4, now).status, 'FAILED');
    assert.equal(outcomeTransition({ ok: false, retryable: false }, 1, now).status, 'FAILED');
  });

  it('seçenekler, dil, görev metinleri', () => {
    const noTariff = { callCharging: false, callRatePerMinute: '0.00', callMarkupPercent: 0 };
    assert.deepEqual(deviceOptions(null), { defaultKeyCount: 2, encoders: [], extensionPattern: '{room}', autoOnStay: true, ...noTariff });
    assert.deepEqual(deviceOptions({ defaultKeyCount: 0, encoders: [{ code: '1', label: 'Resepsiyon' }, { bozuk: true }], extensionPattern: '2{room}', autoOnStay: false }), { defaultKeyCount: 0, encoders: [{ code: '1', label: 'Resepsiyon' }], extensionPattern: '2{room}', autoOnStay: false, ...noTariff });
    assert.deepEqual(
      deviceOptions({ callCharging: true, callRatePerMinute: '2.50', callMarkupPercent: 15 }),
      { defaultKeyCount: 2, encoders: [], extensionPattern: '{room}', autoOnStay: true, callCharging: true, callRatePerMinute: '2.50', callMarkupPercent: 15 },
    );
    assert.equal(deviceOptions({ callCharging: 'evet', callRatePerMinute: 'x', callMarkupPercent: -3 }).callCharging, false, 'bozuk tarife satırı ücret yazdırmaz');
    assert.deepEqual([languageFor('TR'), languageFor('DE'), languageFor('GB'), languageFor(null)], ['tr', 'de', 'en', 'tr']);
    assert.equal(commandSubject({ action: 'MOVE_KEY', roomNumber: '103', previousRoomNumber: '101' }), 'Kapı kartı yeni odaya taşınamadı (oda 101 → 103)');
    assert.match(manualInstruction({ action: 'ENCODE_KEY' }), /kilit sisteminin kendi programından/);
  });
});

describe('sözleşme ↔ köprü', () => {
  it('eylem → yetenek eşlemesi iki yerde aynı; her hazır / yazılmış sağlayıcının adaptörü var ve bildirdiği yetenekleri taşıyor', () => {
    assert.deepEqual(DEVICE_ACTION_CAPABILITY, ACTION_CAPABILITY);
    for (const provider of DEVICE_PROVIDERS.filter((row) => row.adapter)) {
      assert.ok(ADAPTER_FACTORIES[provider.adapter], provider.code);
      const adapter = createAdapter(provider.adapter, { config: { listenPort: 0 }, secrets: {} });
      for (const capability of provider.capabilities) assert.ok(adapter.supports(capability), `${provider.code} → ${capability}`);
    }
  });
});
