import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { personTokens, phoneTail, REDACTED, redactJson, redactText } from './redact.js';

describe('kişisel iz temizliği', () => {
  it('telefonu son 10 hanesiyle eşler; kısa numara eşleşmez', () => {
    assert.equal(phoneTail('+90 532 111 22 33'), '5321112233');
    assert.equal(phoneTail('0532 111 22 33'), '5321112233');
    assert.equal(phoneTail('1122'), null);
    assert.equal(phoneTail(null), null);
  });

  it('ad soyadı metnin içinde büyük/küçük harf ayırmadan siler', () => {
    const tokens = personTokens(['Ayşe Yılmaz', 'ayse@example.com', '', null, 'Ayşe Yılmaz']);
    assert.deepEqual(tokens, ['ayse@example.com', 'Ayşe Yılmaz']);
    assert.equal(redactText('İade: ayşe yılmaz, 3 gece', tokens), `İade: ${REDACTED}, 3 gece`);
    assert.equal(redactText('İade: AYŞE YILMAZ, 3 gece', tokens), `İade: ${REDACTED}, 3 gece`);
    assert.equal(redactText('AYSE@EXAMPLE.COM', tokens), REDACTED);
  });

  it('kısa parça başka kelimeyi bozmaz, tek başına yazılmışsa silinir', () => {
    assert.equal(redactText('Alacak kaydı', ['Al']), 'Alacak kaydı');
    assert.equal(redactText('Al', ['Al']), REDACTED);
  });

  it('JSON yapısı, sayı ve null korunur; özel karakterli parça çökertmez', () => {
    const value = { name: 'Ayşe Yılmaz', total: 1250.5, nested: [{ note: 'Tel: +90 (532)' }, null, true] };
    assert.deepEqual(redactJson(value, ['Ayşe Yılmaz', '+90 (532)']), { name: REDACTED, total: 1250.5, nested: [{ note: `Tel: ${REDACTED}` }, null, true] });
  });
});
