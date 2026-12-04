import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buyerFromGuest } from './sources.js';

describe('buyerFromGuest — misafirden alıcı', () => {
  it('yabancı uyruklu misafirde ülke uyruktan (Türkçe adıyla) dolar', () => {
    const buyer = buyerFromGuest({ firstName: 'Anna', lastName: 'Schmidt', nationality: 'de', idType: 'PASSPORT', idNumber: 'C01X00T47' }, null);
    assert.deepEqual([buyer.type, buyer.nationality, buyer.passportNo, buyer.country], ['FOREIGN', 'DE', 'C01X00T47', 'Almanya']);
  });

  it('T.C. kimlikli misafir Türkiye; uyruğu bilinmeyen yabancıda ülke boş kalır', () => {
    assert.equal(buyerFromGuest({ firstName: 'Ali', lastName: 'Kaya', nationality: 'TR', idType: 'NATIONAL_ID', idNumber: '10000000146' }, null).country, 'Türkiye');
    assert.equal(buyerFromGuest({ firstName: 'X', lastName: 'Y', nationality: null, idType: 'PASSPORT', idNumber: 'P1' }, null).country, null);
  });
});
