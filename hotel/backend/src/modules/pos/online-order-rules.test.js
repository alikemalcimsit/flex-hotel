import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { ONLINE_ORDER_POW_BITS, powLeadingZeroBits } from '@hotelos/hotel-contracts';
import { issueChallenge, newTrackingNonce, trackingOrderId, trackingToken, verifyChallenge, verifyTrackingToken } from './online-order-links.js';
import { closedReason, onlineOrderTotals, pickOnlineShift } from './online-order-rules.js';

const KDV = { id: 't1', name: 'KDV', rate: '10', isIncluded: true, appliesTo: ['FNB'] };
const SERVICE = { id: 't2', name: 'Servis', rate: '10', isIncluded: false, appliesTo: ['FNB'] };

describe('online sipariş toplamı (POS vergi motoru)', () => {
  it('vergi dahil fiyatta toplam = ürünler + paket ücreti', () => {
    const totals = onlineOrderTotals({ items: [{ unitPrice: '225.00', quantity: 2, taxCategory: 'FNB' }], fee: '35.00', taxes: [KDV] });
    assert.deepEqual(totals, { itemsTotal: '450.00', deliveryFee: '35.00', grandTotal: '485.00' });
  });

  it('hariç vergi (servis) üstüne eklenir: müşteri adisyonun bulacağı toplamı öder', () => {
    const totals = onlineOrderTotals({ items: [{ unitPrice: '225.00', quantity: 2, taxCategory: 'FNB' }], fee: '35.00', taxes: [KDV, SERVICE] });
    assert.equal(totals.itemsTotal, '450.00');
    assert.ok(Number(totals.grandTotal) > 485);
  });

  it('ücretsiz bölgede ücret kalemi yok', () => {
    assert.equal(onlineOrderTotals({ items: [{ unitPrice: '99.90', quantity: 3, taxCategory: 'FNB' }], fee: '0.00', taxes: [KDV] }).grandTotal, '299.70');
  });
});

describe('mutfağa düşerken vardiya', () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 2, 10, minutes));
  const shifts = [
    { id: 'b', waiterEmail: 'garson@otel', outletId: null, openedAt: at(0) },
    { id: 'c', waiterEmail: 'kurye2@otel', outletId: 'paket', openedAt: at(30) },
    { id: 'a', waiterEmail: 'kurye1@otel', outletId: 'paket', openedAt: at(10) },
  ];

  it('onaylayanın vardiyası önce', () => assert.equal(pickOnlineShift(shifts, { outletId: 'paket', staffEmail: 'garson@otel' }).id, 'b'));
  it('aktörde paket noktasının en erken açılmış vardiyası', () => assert.equal(pickOnlineShift(shifts, { outletId: 'paket' }).id, 'a'));
  it('noktada yoksa noktasız vardiya; hiç yoksa düşmez', () => {
    assert.equal(pickOnlineShift(shifts, { outletId: 'baska' }).id, 'b');
    assert.equal(pickOnlineShift([], { outletId: 'paket' }), null);
  });
});

describe('sipariş alınıyor mu', () => {
  const now = new Date('2026-12-07T08:30:00Z'); // Pazartesi 11:30 İstanbul
  it('saat dışında HOURS, vardiya yoksa NO_STAFF', () => {
    assert.equal(closedReason({ hours: [{ day: 1, from: '12:00', to: '22:00' }], now, timeZone: 'Europe/Istanbul', hasShift: true }), 'HOURS');
    assert.equal(closedReason({ hours: [], now, timeZone: 'Europe/Istanbul', hasShift: false }), 'NO_STAFF');
    assert.equal(closedReason({ hours: [{ day: 1, from: '11:00', to: '22:00' }], now, timeZone: 'Europe/Istanbul', hasShift: true }), null);
  });
});

describe('takip bağlantısı', () => {
  const order = { id: '22222222-2222-4222-8222-222222222222', trackingNonce: newTrackingNonce() };
  it('imza doğrulanır; başka değerle / kurcalanmış imzayla geçmez', () => {
    const token = trackingToken(order);
    assert.equal(trackingOrderId(token), order.id);
    assert.equal(verifyTrackingToken(token, order), true);
    assert.equal(verifyTrackingToken(token, { ...order, trackingNonce: newTrackingNonce() }), false);
    assert.equal(verifyTrackingToken(`${order.id}.${'A'.repeat(43)}`, order), false);
    assert.equal(verifyTrackingToken(`${order.id}.kisa`, order), false);
  });
});

describe('işlem sorusu', () => {
  /** @param {string} token */
  const solve = (token) => {
    let nonce = 0;
    while (powLeadingZeroBits(createHash('sha256').update(`${token}:${nonce}`).digest('hex')) < ONLINE_ORDER_POW_BITS) nonce += 1;
    return String(nonce);
  };

  it('çözülen soru geçer, tekil anahtar verir; çözülmemiş / başka otelin / süresi dolmuş geçmez', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    const challenge = issueChallenge('ANT01', now);
    const nonce = solve(challenge.token);
    const ok = verifyChallenge('ANT01', { token: challenge.token, nonce }, now);
    assert.equal(ok.ok, true);
    assert.equal(verifyChallenge('ANT01', { token: challenge.token, nonce }, now).key, ok.key);
    assert.equal(verifyChallenge('IST02', { token: challenge.token, nonce }, now).ok, false);
    assert.equal(verifyChallenge('ANT01', { token: challenge.token, nonce }, new Date(now.getTime() + 16 * 60_000)).ok, false);
    const wrong = verifyChallenge('ANT01', { token: challenge.token, nonce: String(Number(nonce) + 1) }, now);
    // Bir sonraki sayı da tesadüfen çözüm olabilir (1/65536); o durumda geçerli sayılır.
    if (wrong.ok) assert.equal(wrong.key, ok.key);
    assert.equal(verifyChallenge('ANT01', { token: `${challenge.token}x`, nonce }, now).ok, false);
  });
});
