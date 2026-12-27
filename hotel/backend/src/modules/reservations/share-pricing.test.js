import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { daysNeedingOwnPrice, planSharePrices } from './share-pricing.js';

/** Oda paylaşımında fiyat (paket C): oda toplamı bölünürken otelin geliri değişmemeli. */

const night = (date, amount) => ({ date, amount, baseRate: '1000.00', multiplier: null, seasonName: null, discount: '0.00' });
const DAYS = ['2027-05-01', '2027-05-02', '2027-05-03'];
const host = (amounts) => ({ id: 'host', nights: amounts.map((amount, index) => night(DAYS[index], amount)) });

describe('planSharePrices', () => {
  it('eşit böl: ortak gecelerde odanın toplamı değişmez, kuruş artığı ilk kalana gider', () => {
    const plan = planSharePrices({ mode: 'EQUAL', days: DAYS.slice(0, 2), own: [], members: [host(['1000.01', '1200.00'])] });
    assert.deepEqual(plan.nights.map((row) => row.amount), ['500.00', '600.00']);
    assert.equal(plan.total, '1100.00');
    assert.deepEqual(plan.changed.map((row) => [row.id, row.total]), [['host', '1100.01']]);
    assert.equal(plan.changed[0].nights[0].baseRate, null, 'bölünen gece liste fiyatı taşımaz');
  });

  it('üçüncü kişi: odadaki iki pay yeniden toplanıp üçe bölünür', () => {
    const members = [{ id: 'a', nights: [night(DAYS[0], '500.00')] }, { id: 'b', nights: [night(DAYS[0], '500.00')] }];
    const plan = planSharePrices({ mode: 'EQUAL', days: [DAYS[0]], own: [], members });
    assert.deepEqual([...plan.changed.map((row) => row.total), plan.total], ['333.34', '333.33', '333.33']);
  });

  it('misafirin odada tek kaldığı gece her seçenekte kendi fiyatıyla yazılır', () => {
    const own = [night(DAYS[2], '900.00')];
    const members = [host(['1000.00', '1000.00'])];
    assert.deepEqual(daysNeedingOwnPrice({ mode: 'EQUAL', days: DAYS, members }), [DAYS[2]]);
    assert.equal(planSharePrices({ mode: 'EQUAL', days: DAYS, own, members }).total, '1900.00');
    const none = planSharePrices({ mode: 'NONE', days: DAYS, own, members });
    assert.deepEqual([none.total, none.changed], ['900.00', []]);
  });

  it('kendi fiyatı: odadakinin ücretine dokunulmaz', () => {
    const own = DAYS.map((date) => night(date, '700.00'));
    assert.deepEqual(daysNeedingOwnPrice({ mode: 'OWN', days: DAYS, members: [host(['1000.00'])] }), DAYS);
    const plan = planSharePrices({ mode: 'OWN', days: DAYS, own, members: [host(['1000.00'])] });
    assert.deepEqual([plan.total, plan.changed], ['2100.00', []]);
  });
});
