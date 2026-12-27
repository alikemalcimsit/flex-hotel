import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isZeroAmount } from './format.js';
import { EMPTY_STAY_PROFILE, automaticSegment, hasStanding, toStayProfileForm } from './stayProfile.js';

test('rezervasyondaki boş alan formda boş metin olur, dolu alan olduğu gibi gelir', () => {
  const form = toStayProfileForm({ vipLevel: 2, voucherNo: 'V-10', plannedPayment: null });
  assert.deepEqual(Object.keys(form).sort(), Object.keys(EMPTY_STAY_PROFILE).sort());
  assert.equal(form.vipLevel, '2');
  assert.equal(form.voucherNo, 'V-10');
  assert.equal(form.plannedPayment, '');
});

test('işaret yalnız VIP, sorunlu ya da sadık misafirde çizilir', () => {
  assert.equal(hasStanding(null), false);
  assert.equal(hasStanding({ standing: { vipLevel: null, isProblem: false, isLoyal: false } }), false);
  assert.equal(hasStanding({ standing: { vipLevel: 1, isProblem: false, isLoyal: false } }), true);
  assert.equal(hasStanding({ standing: { vipLevel: null, isProblem: true, isLoyal: false } }), true);
});

test('pazar bölümü boşsa kapıdan gelen misafir münferitten ayrı sayılır', () => {
  assert.equal(automaticSegment({ source: 'WALK_IN' }), 'WALK_IN');
  assert.equal(automaticSegment({ source: 'PHONE' }), 'INDIVIDUAL');
});

test('sıfır tutar metin biçiminden bağımsız tanınır', () => {
  assert.equal(isZeroAmount('0.00'), true);
  assert.equal(isZeroAmount('0'), true);
  assert.equal(isZeroAmount('-0.01'), false);
  assert.equal(isZeroAmount('12.50'), false);
});
