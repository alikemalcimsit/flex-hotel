import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inspectGibBerat } from './berat-upload.js';
import { beratFor, buildMonthlyBook } from './book.js';
import { testGibCounterSeal, testSeal } from './test-seal.js';

/** GİB onaylı beratın geri yüklenmesi (modül 49): ad, sahip, dönem, parça, kontrol no, madde sayısı, imza değeri, GİB onayı. */

const ENTITY = {
  taxNumber: '1234567808', title: 'Deniz Turizm A.Ş.', phone: '02421234567', fax: null, email: 'a@b.com', website: null, buildingNumber: '1', street: 'Cadde',
  street2: null, city: 'Antalya', postalCode: '07070', country: 'Türkiye', naceCode: '55.10.02', creatorName: 'Ayşe', sourceApplication: 'HotelOS e-Defter##1.0',
  accountants: [{ name: 'SMMM Ali Can', engagement: 'SMMM sözleşmesi, 2026-01-01, M1' }],
};
const line = (code, debit, credit) => ({ code, name: code, mainCode: code.split('.')[0], mainName: code, debitCents: BigInt(debit), creditCents: BigInt(credit), description: null });
const book = buildMonthlyBook({
  entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', counters: { entry: 0, line: 0, documentSequence: 0, reportSequence: 0 }, uuid: () => '11111111-2222-4333-8444-555555555555',
  entries: [{ number: 'YEV-1', date: '2026-04-02', description: 'Tahsilat', enteredBy: 'HotelOS', document: null, lines: [line('100.01', 5000, 0), line('120.01', 0, 5000)] }],
});
const part = book.parts[0];
const options = { signingTime: '2026-05-04T10:00:00+03:00', subject: 'CN=Test' };
const defter = testSeal(part.xml.Y, 'defter', options);
const berat = testSeal(beratFor(part, 'Y', { entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', defterBytes: Buffer.byteLength(defter.xml), signatureValue: defter.signatureValue }), 'berat', options);
const gib = testGibCounterSeal(berat.xml, options);
const expected = { taxNumber: '1234567808', period: '2026-04', parts: [{ part: '000000', entryCount: 1, uniqueIds: part.uniqueIds }] };
const name = 'GIB-1234567808-202604-YB-000000.xml';

describe('GİB onaylı berat yükleme', () => {
  it('doğru dosya kabul edilir', () => {
    assert.deepEqual(inspectGibBerat({ fileName: name, content: gib }, expected), { ok: true, kind: 'YB', part: '000000' });
  });

  it('reddedilenler: başka VKN, başka ay, olmayan parça, imzasız taslak, GİB onayı yok, tür uyuşmuyor, başka defter', () => {
    const reject = (fileName, content, override = {}) => inspectGibBerat({ fileName, content }, { ...expected, ...override });
    assert.match(reject('GIB-9999999999-202604-YB-000000.xml', gib).message, /VKN/);
    assert.match(reject('GIB-1234567808-202605-YB-000000.xml', gib).message, /dönem/);
    assert.match(reject('GIB-1234567808-202604-YB-000001.xml', gib).message, /parça yok/);
    assert.match(reject(name, part.xml.YB).message, /imza değeri/);
    assert.match(reject(name, berat.xml).message, /GİB onayı/);
    assert.match(reject('GIB-1234567808-202604-KB-000000.xml', gib).message, /berat türü/);
    assert.match(reject(name, gib, { parts: [{ part: '000000', entryCount: 1, uniqueIds: { Y: 'YEV202604000009', K: 'KEB202604000009' } }] }).message, /kontrol numarası/);
    assert.match(reject(name, gib, { parts: [{ ...expected.parts[0], entryCount: 3 }] }).message, /madde/);
    assert.match(reject(name, '<root/>').message, /beratı değil/);
  });
});
