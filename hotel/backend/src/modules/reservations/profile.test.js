import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertWalkInToday, newStayProfile, nextStayProfile, resolveSegment } from './profile.js';

const AGENCY = { id: 'a1', paysRoomOnAccount: false };
const CARI_AGENCY = { id: 'a2', paysRoomOnAccount: true };

describe('pazar bölümü', () => {
  it('personel seçmediyse kaynaktan çıkar, kaynak değişince birlikte değişir', () => {
    assert.equal(resolveSegment({ requested: undefined, after: 'WALK_IN', isFree: false }), 'WALK_IN');
    assert.equal(resolveSegment({ requested: undefined, current: 'INDIVIDUAL', before: 'INDIVIDUAL', after: 'TOUR', isFree: false }), 'TOUR');
  });

  it('elle seçilen bölüm kendiliğinden değişmez; ücretlendirilen konaklama ücretsiz bölümde kalmaz', () => {
    assert.equal(resolveSegment({ requested: undefined, current: 'CORPORATE', before: 'INDIVIDUAL', after: 'TOUR', isFree: false }), 'CORPORATE');
    assert.equal(resolveSegment({ requested: undefined, current: 'HOUSE_USE', before: 'COMPLIMENTARY', after: 'INDIVIDUAL', isFree: false }), 'INDIVIDUAL');
    assert.equal(resolveSegment({ requested: undefined, current: 'HOUSE_USE', before: 'COMPLIMENTARY', after: 'COMPLIMENTARY', isFree: true }), 'HOUSE_USE');
  });

  it('ücretli konaklamaya ücretsiz bölüm seçilemez', () => {
    assert.throws(() => resolveSegment({ requested: 'COMPLIMENTARY', after: 'INDIVIDUAL', isFree: false }), /fiyat 0 olmalı/);
  });
});

describe('yeni rezervasyonun kart alanları', () => {
  const make = (input, args = {}) => newStayProfile({ input, source: 'PHONE', agency: null, isGroup: false, manualTotal: null, ...args });

  it('acentenin kartında "oda ücretini acente öder" işaretliyse cari ödeme; personel boş bıraktıysa boş', () => {
    assert.equal(make({}, { source: 'AGENCY', agency: CARI_AGENCY }).plannedPayment, 'AGENCY');
    assert.equal(make({ plannedPayment: null }, { source: 'AGENCY', agency: CARI_AGENCY }).plannedPayment, null);
    assert.equal(make({ plannedPayment: 'CARD' }, { source: 'AGENCY', agency: CARI_AGENCY }).plannedPayment, 'CARD');
    assert.equal(make({}, { source: 'AGENCY', agency: AGENCY }).plannedPayment, null);
  });

  it('voucher karşılaştırma biçimi saklanır; acentesiz rezervasyona voucher ve cari ödeme yazılmaz', () => {
    const profile = make({ voucherNo: 'ATL 2026/145' }, { source: 'AGENCY', agency: AGENCY });
    assert.deepEqual([profile.voucherNo, profile.voucherKey], ['ATL 2026/145', 'ATL2026145']);
    assert.throws(() => make({ voucherNo: 'X1' }), /acente rezervasyonunda/);
    assert.throws(() => make({ plannedPayment: 'AGENCY' }), /acente/i);
  });

  it('elle 0 girilen fiyat ücretsiz odadır', () => {
    assert.equal(make({}, { manualTotal: '0' }).marketSegment, 'COMPLIMENTARY');
    assert.equal(make({ marketSegment: 'HOUSE_USE' }, { manualTotal: '0.00' }).marketSegment, 'HOUSE_USE');
  });
});

describe('düzenlenen rezervasyonun kart alanları', () => {
  const current = {
    source: 'AGENCY', agencyId: 'a1', groupId: null, totalPrice: '3000', priceMode: 'AUTO', marketSegment: 'TOUR', vipLevel: 2,
    plannedPayment: 'AGENCY', voucherNo: 'V-1', voucherKey: 'V1', agencyReservationNo: 'R9', expectedArrivalTime: '15:00', expectedDepartureTime: null,
  };
  const next = (input, args = {}) =>
    nextStayProfile(current, input, { source: 'AGENCY', agencyId: 'a1', agency: AGENCY, agencyChanged: false, total: '3000', priceMode: 'AUTO', inHouse: false, ...args });

  it('gönderilmeyen alan değişmez', () => {
    const { voucherKey, ...profile } = next({ expectedDepartureTime: '10:30' });
    assert.equal(voucherKey, 'V1');
    assert.deepEqual(profile, {
      marketSegment: 'TOUR', vipLevel: 2, plannedPayment: 'AGENCY', voucherNo: 'V-1', agencyReservationNo: 'R9', expectedArrivalTime: '15:00', expectedDepartureTime: '10:30',
    });
  });

  it('acente kaldırılınca voucher, acente numarası ve cari ödeme de kalkar', () => {
    const profile = next({}, { source: 'UI', agencyId: null, agency: null, agencyChanged: true });
    assert.deepEqual([profile.voucherNo, profile.voucherKey, profile.agencyReservationNo, profile.plannedPayment, profile.marketSegment], [null, null, null, null, 'INDIVIDUAL']);
  });

  it('misafir içerideyken cari ödemeye geçilmez, çıkılmaz; diğer ödeme şekilleri değişir', () => {
    assert.throws(() => next({ plannedPayment: 'CASH' }, { inHouse: true }), /Misafir içeride/);
    const cash = { ...current, plannedPayment: 'CASH' };
    assert.equal(nextStayProfile(cash, { plannedPayment: 'CARD' }, { source: 'AGENCY', agencyId: 'a1', agency: AGENCY, agencyChanged: false, total: '3000', priceMode: 'AUTO', inHouse: true }).plannedPayment, 'CARD');
  });
});

describe('walk-in', () => {
  const today = new Date('2026-12-27T00:00:00.000Z');
  it('yalnız bugün giriş', () => {
    assert.doesNotThrow(() => assertWalkInToday({ source: 'WALK_IN', checkIn: new Date('2026-12-27T00:00:00.000Z') }, today));
    assert.throws(() => assertWalkInToday({ source: 'WALK_IN', checkIn: new Date('2026-12-29T00:00:00.000Z') }, today), /yalnız bugün/);
    assert.doesNotThrow(() => assertWalkInToday({ source: 'PHONE', checkIn: new Date('2026-12-29T00:00:00.000Z') }, today));
  });
});
