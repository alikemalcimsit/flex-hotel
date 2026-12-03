import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { callChargePayload } from './call-charges.js';
import { deviceOptions } from './rules.js';

const HOTEL = '00000000-0000-4000-8000-000000000001';
const rooms = [
  { id: '00000000-0000-4000-8000-0000000000a1', number: '204' },
  { id: '00000000-0000-4000-8000-0000000000a2', number: '305' },
];
const tariff = deviceOptions({ callCharging: true, callRatePerMinute: '4.00', callMarkupPercent: 0, extensionPattern: '2{room}' });
const call = (over = {}) => ({ type: 'CALL_RECORD', roomNumber: '204', dialed: '02125550000', duration: '000130', amountMinor: null, at: '2026-12-04T10:15:30', ...over });

describe('konuşma kaydından folyo olayı', () => {
  it('oda numarasıyla eşleşir; tutar, açıklama ve tekil referans', () => {
    const payload = callChargePayload(call(), tariff, rooms, HOTEL);
    assert.deepEqual(payload, {
      hotelId: HOTEL,
      reservationId: null,
      roomId: rooms[0].id,
      reference: 'TEL-204-20261204101530',
      items: [{ description: 'Telefon 02125550000 · 1 dk 30 sn', unitPrice: '8.00', quantity: 1, taxCategory: 'OTHER' }],
    });
  });

  it('santral dahili numarası gönderirse kalıpla odaya çözülür', () => {
    assert.equal(callChargePayload(call({ roomNumber: '2305' }), tariff, rooms, HOTEL).roomId, rooms[1].id);
  });

  it('aynı arama aynı referansı üretir (köprü yeniden gönderirse folyo kalemi tekrar yazılmaz)', () => {
    assert.equal(callChargePayload(call(), tariff, rooms, HOTEL).reference, callChargePayload(call(), tariff, rooms, HOTEL).reference);
    assert.notEqual(callChargePayload(call(), tariff, rooms, HOTEL).reference, callChargePayload(call({ at: '2026-12-04T10:20:00' }), tariff, rooms, HOTEL).reference);
  });

  it('olay yok: bilinmeyen oda, sıfır süre, ücretlendirme kapalı', () => {
    assert.equal(callChargePayload(call({ roomNumber: '999' }), tariff, rooms, HOTEL), null);
    assert.equal(callChargePayload(call({ duration: '000000' }), tariff, rooms, HOTEL), null);
    assert.equal(callChargePayload(call(), deviceOptions({ callCharging: false }), rooms, HOTEL), null);
  });
});
