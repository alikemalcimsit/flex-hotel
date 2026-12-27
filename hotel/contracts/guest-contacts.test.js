import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { guestContactsUpdateSchema } from './guest-contacts.js';

const base = { expectedUpdatedAt: '2026-12-27T10:00:00.000Z', phone: '0532 111 00 01', email: 'a@b.co', phones: [], emails: [], addresses: [] };
const address = { kind: 'BILLING', street: 'Atatürk Bulvarı 10', district: 'Çankaya', city: 'Ankara', country: 'tr' };
/** Hatalı alanların yolu. @param {object} patch */
const failing = (patch) => {
  const result = guestContactsUpdateSchema.safeParse({ ...base, ...patch });
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('guestContactsUpdateSchema — misafirin adresleri ve ek iletişimi', () => {
  it('ülke kodu büyütülür, boş alan null olur, kontak kişi varsayılan olarak değildir', () => {
    const parsed = guestContactsUpdateSchema.parse({ ...base, email: '', addresses: [{ ...address, postalCode: ' ', taxNumber: '' }] });
    assert.equal(parsed.email, null);
    assert.deepEqual([parsed.addresses[0].country, parsed.addresses[0].postalCode, parsed.addresses[0].taxNumber], ['TR', null, null]);
    assert.equal(parsed.isContactPerson, false);
  });

  it('adres, şehir ve ülke zorunlu; vergi bilgisi ünvansız yazılamaz; Türk vergi nosu sağlamadan geçer', () => {
    assert.deepEqual(failing({ addresses: [{ kind: 'HOME', street: '', city: '', country: '' }] }).sort(), ['addresses.0.city', 'addresses.0.country', 'addresses.0.street']);
    assert.deepEqual(failing({ addresses: [{ ...address, country: '' }] }), ['addresses.0.country']);
    assert.deepEqual(failing({ addresses: [{ ...address, taxNumber: '1234567890' }] }), ['addresses.0.companyName']);
    assert.deepEqual(failing({ addresses: [{ ...address, companyName: 'Demir A.Ş.', taxOffice: 'Kavaklıdere', taxNumber: '1234567891' }] }), ['addresses.0.taxNumber']);
    assert.deepEqual(failing({ addresses: [{ ...address, companyName: 'Demir A.Ş.', taxOffice: 'Kavaklıdere', taxNumber: '1234567890' }] }), []);
    // Fatura adresi kesime yeterli olmalı: ilçe, vergi no ve dairesi. İş adresinde vergi bilgisi sonra da girilir.
    assert.deepEqual(failing({ addresses: [{ ...address, district: '', companyName: 'Demir A.Ş.' }] }).sort(), ['addresses.0.district', 'addresses.0.taxNumber', 'addresses.0.taxOffice']);
    assert.deepEqual(failing({ addresses: [{ ...address, kind: 'WORK', companyName: 'Demir A.Ş.' }] }), []);
    // Yurt dışındaki şirketin vergi nosu Türk sağlamasına uymaz.
    assert.deepEqual(failing({ addresses: [{ ...address, district: '', country: 'DE', companyName: 'Rhein GmbH', taxNumber: 'DE 811 907 980' }] }), []);
  });

  it('kontak kişinin şirketi yazılır; asıl numara boşken ek numara olmaz; biçimi bozuk değer reddedilir', () => {
    assert.deepEqual(failing({ isContactPerson: true }), ['company']);
    assert.deepEqual(failing({ phone: '', phones: [{ value: '0532 111 00 02' }] }), ['phone']);
    assert.deepEqual(failing({ phones: [{ value: 'yok' }], emails: [{ value: 'a@b' }] }).sort(), ['emails.0.value', 'phones.0.value']);
  });
});
