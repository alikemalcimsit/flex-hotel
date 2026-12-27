import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  createHouseAccountSchema,
  folioActionError,
  folioItemActionError,
  folioPath,
  groupAccountSchema,
  houseAccountCode,
  houseAccountDeactivateError,
  paidOutSchema,
  posRoomChargeSchema,
  splitItemSchema,
  splitItemTotals,
} from './index.js';

const id = randomUUID();

describe('müşteri hesabı sözleşmesi', () => {
  it('numara, boş iletişim ve tür', () => {
    assert.equal(houseAccountCode(7), 'H-0007');
    assert.equal(houseAccountCode(12345), 'H-12345');
    const parsed = createHouseAccountSchema.parse({ requestId: id, kind: 'COMPANY', name: ' ABC Ltd. ', phone: '', email: '' });
    assert.deepEqual([parsed.name, parsed.phone, parsed.email], ['ABC Ltd.', null, null]);
    assert.equal(createHouseAccountSchema.safeParse({ requestId: id, kind: 'GROUP', name: 'Kongre' }).success, false, 'grup hesabı elle açılmaz');
    assert.equal(createHouseAccountSchema.safeParse({ requestId: id, kind: 'PERSON', name: 'Ayşe', email: 'olmadı' }).success, false);
  });

  it('kullanıma kapatma: önce bitmemiş konaklamalar, sonra bakiye', () => {
    assert.match(houseAccountDeactivateError({ kind: 'GROUP' }, { openBalance: true, activeRoutes: 3 }), /3 konaklamanın/);
    assert.match(houseAccountDeactivateError({ kind: 'PERSON' }, { openBalance: true, activeRoutes: 0 }), /bakiye/);
    assert.equal(houseAccountDeactivateError({ kind: 'PERSON' }, { openBalance: false, activeRoutes: 0 }), null);
  });

  it('grup hesabına en az bir harcama türü seçilir', () => {
    assert.ok(groupAccountSchema.safeParse({ routeTypes: ['ROOM', 'FNB'] }).success);
    assert.equal(groupAccountSchema.safeParse({ routeTypes: [] }).success, false);
    assert.equal(groupAccountSchema.safeParse({ routeTypes: ['ROOM', 'ROOM'] }).success, false);
  });

  it('restoran: oda ya da hesap, ikisi birden değil', () => {
    const base = { requestId: id, amount: '100' };
    assert.ok(posRoomChargeSchema.safeParse({ ...base, reservationId: id }).success);
    assert.ok(posRoomChargeSchema.safeParse({ ...base, houseAccountId: id }).success);
    assert.equal(posRoomChargeSchema.safeParse(base).success, false);
    assert.equal(posRoomChargeSchema.safeParse({ ...base, reservationId: id, houseAccountId: id }).success, false);
  });

  it('folyonun adresi sahibine göre', () => {
    assert.equal(folioPath({ id: 'f', reservationId: 'r' }), '/folyolar/r?folyo=f');
    assert.equal(folioPath({ id: 'f', houseAccountId: 'h' }), '/musteri-hesaplari/h?folyo=f');
    assert.equal(folioPath({ reservationId: 'r' }), '/folyolar/r');
  });

  it('odaların harcaması düşerken grup folyosu kapanmaz', () => {
    assert.match(folioActionError({ status: 'OPEN' }, 'close', { balanceZero: true, activeRoutes: 12 }), /12 odanın/);
  });
});

describe('kalem bölme', () => {
  it('yüzde ve tutar: iki parça toplamı birebir tutar', () => {
    assert.deepEqual(splitItemTotals('100.01', { mode: 'PERCENT', percent: '50' }), { part: '50.01', rest: '50.00', error: null });
    assert.deepEqual(splitItemTotals('900.00', { mode: 'AMOUNT', amount: '300.00' }), { part: '300.00', rest: '600.00', error: null });
    assert.match(splitItemTotals('900.00', { mode: 'AMOUNT', amount: '900.00' }).error, /küçük olmalı/);
    assert.match(splitItemTotals('0.01', { mode: 'PERCENT', percent: '10' }).error, /küçük/);
  });

  it('şema: yüzde aralığı, tek hedef', () => {
    const base = { requestId: id };
    assert.equal(splitItemSchema.parse({ ...base, share: { mode: 'PERCENT', percent: '33,33' } }).share.percent, '33.33');
    assert.equal(splitItemSchema.safeParse({ ...base, share: { mode: 'PERCENT', percent: '100' } }).success, false);
    assert.equal(splitItemSchema.safeParse({ ...base, share: { mode: 'AMOUNT', amount: '10' }, targetFolioId: id, newFolio: true }).success, false);
  });

  it('indirim, iptal edilmiş ve iptali bekleyen kalem bölünmez', () => {
    assert.match(folioItemActionError({ source: 'MANUAL', type: 'DISCOUNT' }, 'split'), /İndirim/);
    assert.ok(folioItemActionError({ source: 'MANUAL', type: 'FNB', voidedAt: new Date() }, 'split'));
    assert.match(folioItemActionError({ source: 'MANUAL', type: 'FNB', voidPending: true }, 'split'), /bölünemez/);
    assert.equal(folioItemActionError({ source: 'ROOM_NIGHT', type: 'ROOM' }, 'split'), null);
  });
});

describe('misafir adına ödeme', () => {
  it('ne için ödendiği zorunlu, kart numarası yazılamaz', () => {
    assert.ok(paidOutSchema.safeParse({ requestId: id, amount: '250', note: 'Taksi' }).success);
    assert.equal(paidOutSchema.safeParse({ requestId: id, amount: '250' }).success, false);
    assert.equal(paidOutSchema.safeParse({ requestId: id, amount: '250', note: '4111 1111 1111 1111' }).success, false);
  });
});
