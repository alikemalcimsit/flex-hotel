import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createSharerSchema, peakParty, sharerPreviewSchema, splitEvenly, staysOverlap } from './shared-rooms.js';

/** Paylaşımlı oda (107, paket C): kişi sayısı, tarih çakışması ve bölünen ücret — hata payı olmayan hesaplar. */

const stay = (checkIn, checkOut, adults = 1, children = 0) => ({ checkIn, checkOut, adults, children });

describe('staysOverlap', () => {
  it('ortak gece aranır: biri çıktığı gün öbürü giriyorsa paylaşılan gece yoktur', () => {
    assert.equal(staysOverlap(stay('2027-05-01', '2027-05-03'), stay('2027-05-02', '2027-05-04')), true);
    assert.equal(staysOverlap(stay('2027-05-01', '2027-05-03'), stay('2027-05-03', '2027-05-04')), false);
  });
});

describe('peakParty', () => {
  it('en kalabalık geceyi bulur; art arda kalanlar toplanmaz', () => {
    const party = peakParty([stay('2027-05-01', '2027-05-03', 1), stay('2027-05-02', '2027-05-05', 1, 1), stay('2027-05-03', '2027-05-06', 1)]);
    assert.deepEqual(party, { adults: 2, children: 1 });
  });

  it('saatli tarihlerde de gün bazında bakar', () => {
    assert.deepEqual(peakParty([stay('2027-05-01T12:00:00Z', '2027-05-02T09:00:00Z'), stay('2027-05-02T14:00:00Z', '2027-05-03T09:00:00Z')]), { adults: 1, children: 0 });
  });
});

describe('splitEvenly', () => {
  it('toplam korunur, kuruş artığı ilk paylara gider', () => {
    assert.deepEqual(splitEvenly('1000.01', 2), ['500.01', '500.00']);
    assert.deepEqual(splitEvenly('100.00', 3), ['33.34', '33.33', '33.33']);
    assert.deepEqual(splitEvenly('0', 2), ['0.00', '0.00']);
  });

  it('küsuratlı tutarlarda bir kuruş bile kaybolmaz', () => {
    for (const total of ['0.01', '19.99', '1234.57', '999999.99']) {
      for (const parts of [2, 3, 4]) {
        const cents = splitEvenly(total, parts).reduce((sum, part) => sum + Math.round(Number(part) * 100), 0);
        assert.equal(cents, Math.round(Number(total) * 100), `${total} / ${parts}`);
      }
    }
  });
});

describe('oda arkadaşı formu', () => {
  const body = { guest: { firstName: 'Mehmet', lastName: 'Kaya' }, checkIn: '2027-05-01', checkOut: '2027-05-03', requestId: randomUUID(), expectedUpdatedAt: new Date().toISOString() };
  const problems = (schema, input) => (schema.safeParse(input).error?.issues ?? []).map((issue) => issue.path.join('.'));

  it('yalnız ad yeter (kongre listesi); ücret varsayılan eşit bölünür', () => {
    const parsed = createSharerSchema.parse(body);
    assert.equal(parsed.priceMode, 'EQUAL');
    assert.equal(parsed.adults, 1);
  });

  it('misafir seçilmemişse, çıkış girişten önceyse ve elle fiyatın gerekçesi yoksa reddedilir', () => {
    assert.ok(problems(createSharerSchema, { ...body, guest: null }).includes('guestId'));
    assert.ok(problems(createSharerSchema, { ...body, checkOut: '2027-05-01' }).includes('checkOut'));
    const stayOnly = { checkIn: '2027-05-01', checkOut: '2027-05-03', manualTotal: '500' };
    assert.deepEqual(problems(sharerPreviewSchema, { ...stayOnly, priceMode: 'OWN' }), ['priceNote']);
    assert.ok(problems(sharerPreviewSchema, { ...stayOnly, priceMode: 'EQUAL', priceNote: 'Kongre' }).includes('manualTotal'));
  });
});
