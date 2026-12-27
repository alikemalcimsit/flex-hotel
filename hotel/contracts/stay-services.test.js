import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { chargeBlockSchema, createStayServiceSchema, isoWeekday, stayServiceDates, stayServiceError } from './index.js';

// 2026-12-28 pazartesi.
const stay = { checkIn: '2026-12-28', checkOut: '2027-01-04' };
const service = { weekdays: [], fromDate: '2026-12-28', toDate: '2027-01-04' };

describe('planlı hizmet', () => {
  it('hafta günü ISO: pazartesi 1, pazar 7', () => {
    assert.equal(isoWeekday('2026-12-28'), 1);
    assert.equal(isoWeekday('2027-01-03'), 7);
  });

  it('seçilen günler, çıkış günü dahil', () => {
    assert.deepEqual(stayServiceDates({ ...service, weekdays: [2, 4, 6] }, stay), ['2026-12-29', '2026-12-31', '2027-01-02']);
    assert.equal(stayServiceDates(service, stay).length, 8, 'gün seçilmezse her gün');
    assert.deepEqual(stayServiceDates({ ...service, weekdays: [1] }, stay), ['2026-12-28', '2027-01-04']);
  });

  it('konaklama kısalınca ve belirli güne kadar sorulunca fazlası düşer', () => {
    assert.deepEqual(stayServiceDates({ ...service, weekdays: [2, 4, 6] }, { ...stay, checkOut: '2026-12-31' }), ['2026-12-29', '2026-12-31']);
    assert.deepEqual(stayServiceDates(service, { ...stay, through: '2026-12-29' }), ['2026-12-28', '2026-12-29']);
    assert.deepEqual(stayServiceDates(service, { ...stay, through: '2026-12-27' }), []);
  });

  it('hiçbir güne düşmeyen ya da konaklama dışı hizmet', () => {
    assert.match(stayServiceError({ weekdays: [7], fromDate: '2026-12-28', toDate: '2026-12-30' }, stay), /hiçbiri/);
    assert.match(stayServiceError({ ...service, toDate: '2027-01-05' }, stay), /dışında/);
    assert.equal(stayServiceError(service, stay), null);
  });

  it('şema: günler tekrar etmez, bitiş başlangıçtan önce olamaz', () => {
    const base = { requestId: randomUUID(), type: 'OTHER', description: 'Çocuk bakımı', amount: '750', fromDate: '2026-12-28', toDate: '2027-01-02' };
    assert.deepEqual(createStayServiceSchema.parse({ ...base, weekdays: [6, 2, 2] }).weekdays, [2, 6]);
    assert.equal(createStayServiceSchema.safeParse({ ...base, toDate: '2026-12-20' }).success, false);
    assert.equal(createStayServiceSchema.safeParse({ ...base, type: 'ROOM' }).success, false, 'oda ücreti geceden gelir');
  });

  it('harcamaya kapatırken sebep yazılır, açarken gerekmez', () => {
    assert.equal(chargeBlockSchema.safeParse({ blocked: true }).success, false);
    assert.ok(chargeBlockSchema.safeParse({ blocked: true, reason: 'Hesabını kapattı' }).success);
    assert.ok(chargeBlockSchema.safeParse({ blocked: false }).success);
  });
});
