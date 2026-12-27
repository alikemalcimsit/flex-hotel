import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buyerFromGuest, buyerWithAddress } from './sources.js';

describe('buyerFromGuest — misafirden alıcı', () => {
  it('yabancı uyruklu misafirde ülke uyruktan (Türkçe adıyla) dolar', () => {
    const buyer = buyerFromGuest({ firstName: 'Anna', lastName: 'Schmidt', nationality: 'de', idType: 'PASSPORT', idNumber: 'C01X00T47' }, null);
    assert.deepEqual([buyer.type, buyer.nationality, buyer.passportNo, buyer.country], ['FOREIGN', 'DE', 'C01X00T47', 'Almanya']);
  });

  it('T.C. kimlikli misafir Türkiye; uyruğu bilinmeyen yabancıda ülke boş kalır', () => {
    assert.equal(buyerFromGuest({ firstName: 'Ali', lastName: 'Kaya', nationality: 'TR', idType: 'NATIONAL_ID', idNumber: '10000000146' }, null).country, 'Türkiye');
    assert.equal(buyerFromGuest({ firstName: 'X', lastName: 'Y', nationality: null, idType: 'PASSPORT', idNumber: 'P1' }, null).country, null);
  });

  const guest = { firstName: 'Ali', lastName: 'Kaya', nationality: 'TR', idType: 'NATIONAL_ID', idNumber: '10000000146', email: 'ali@ornek.com', phone: '+905321110001' };
  const home = { kind: 'HOME', street: 'Gül Sokak 4', district: 'Çankaya', city: 'Ankara', postalCode: '06100', country: 'TR' };
  const billing = { kind: 'BILLING', companyName: 'Demir A.Ş.', taxOffice: 'Kavaklıdere', taxNumber: '1234567890', street: 'Organize Sanayi 7', city: 'Bursa', country: 'TR' };

  it('fatura adresi önceki faturadan önce gelir; yoksa önceki alıcı, o da yoksa ilk sıradaki adres', () => {
    const last = { type: 'PERSON', firstName: 'Ali', lastName: 'Kaya', street: 'Eski Cadde 1', city: 'İzmir', country: 'Türkiye' };
    assert.deepEqual([buyerFromGuest({ ...guest, addresses: [home, billing] }, last)].map((b) => [b.type, b.name, b.taxNumber, b.city]), [['COMPANY', 'Demir A.Ş.', '1234567890', 'Bursa']]);
    assert.equal(buyerFromGuest({ ...guest, addresses: [home] }, last).street, 'Eski Cadde 1');
    const first = buyerFromGuest({ ...guest, addresses: [home] }, null);
    assert.deepEqual([first.type, first.taxNumber, first.street, first.district, first.postalCode, first.country], ['PERSON', '10000000146', 'Gül Sokak 4', 'Çankaya', '06100', 'Türkiye']);
  });

  it('yurt dışındaki şirket adresi yabancı şirket olur; vergi nosu Türk alanına yazılmaz', () => {
    const buyer = buyerWithAddress(guest, { kind: 'WORK', companyName: 'Rhein GmbH', taxNumber: 'DE811907980', street: 'Hauptstr. 1', city: 'Köln', country: 'DE' });
    assert.deepEqual([buyer.type, buyer.taxNumber, buyer.foreignTaxId, buyer.country], ['FOREIGN_COMPANY', null, 'DE811907980', 'Almanya']);
  });
});
