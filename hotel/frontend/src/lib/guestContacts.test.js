import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blankAddress, contactsBody, contactsForm, makePrimary, missingLegalNames, moveItem, sentIndexOf } from './guestContacts.js';

const guest = {
  phone: '+905321110001', email: null, phones: [{ value: '+905321110002', label: 'Eşi' }], emails: [], isContactPerson: false, company: null, jobTitle: null,
  addresses: [{ id: 'a1', kind: 'BILLING', companyName: 'Demir A.Ş.', taxOffice: 'Çankaya', taxNumber: '1234567890', street: 'Sanayi 7', district: 'Nilüfer', city: 'Bursa', postalCode: null, country: 'TR' }],
};

describe('misafirin iletişim formu', () => {
  it('kart → form → gövde: ekran anahtarı gitmez; şirket kutusu kaldırılınca vergi bilgisi silinir; boş satır gönderilmez', () => {
    const form = contactsForm(guest);
    form.phones.push({ key: 'x', value: ' ', label: 'boş' });
    const body = contactsBody(form, 'v1');
    assert.deepEqual(body.phones, [{ value: '+905321110002', label: 'Eşi' }]);
    assert.deepEqual([body.addresses[0].id, body.addresses[0].companyName, 'key' in body.addresses[0], 'toCompany' in body.addresses[0]], ['a1', 'Demir A.Ş.', false, false]);
    assert.deepEqual(missingLegalNames(form), []);
    assert.deepEqual(missingLegalNames({ ...form, addresses: [blankAddress([]), { ...form.addresses[0], companyName: ' ' }] }), ['addresses.1.companyName']);
    form.addresses[0].toCompany = false;
    const personal = contactsBody(form, 'v1').addresses[0];
    assert.deepEqual([personal.companyName, personal.taxNumber, personal.street], ['', '', 'Sanayi 7']);
  });

  it('asıl yapılan numara eskisiyle yer değiştirir; asıl boşsa satır listeden çıkar', () => {
    const form = contactsForm(guest);
    const swapped = makePrimary(form, 'phone', 0);
    assert.equal(swapped.phone, '+905321110002');
    assert.deepEqual(swapped.phones.map((row) => row.value), ['+905321110001']);
    const moved = makePrimary({ ...form, email: '', emails: [{ key: 'e', value: 'a@b.co', label: '' }] }, 'email', 0);
    assert.deepEqual([moved.email, moved.emails], ['a@b.co', []]);
  });

  it('sıra uçlarda taşmaz; hata sırası boş satırları atlar; ikinci adres fatura olarak açılır', () => {
    assert.deepEqual(moveItem(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b']);
    assert.deepEqual(moveItem(['a', 'b'], 0, -1), ['a', 'b']);
    assert.equal(sentIndexOf([{ value: '' }, { value: 'x' }, { value: 'y' }], 2), 1);
    assert.deepEqual([blankAddress([]).kind, blankAddress([{}]).kind, blankAddress([]).country], ['HOME', 'BILLING', 'TR']);
  });
});
