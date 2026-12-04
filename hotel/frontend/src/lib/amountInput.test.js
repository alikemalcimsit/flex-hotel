import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatAmountInput, parseAmountInput } from './amountInput.js';

describe('parseAmountInput', () => {
  it('Türkçe yazımı (binlik nokta, ondalık virgül) sunucu biçimine çevirir', () => {
    assert.equal(parseAmountInput('11.496,25'), '11496.25');
    assert.equal(parseAmountInput('11496,25'), '11496.25');
    assert.equal(parseAmountInput('1.250.000'), '1250000.00');
    assert.equal(parseAmountInput(' 500 '), '500.00');
  });

  it('noktalı ondalığı (sunucu biçimi, yer tutucu) da kabul eder', () => {
    assert.equal(parseAmountInput('11496.25'), '11496.25');
    assert.equal(parseAmountInput('0.5'), '0.50');
  });

  it('boş girişte boş, okunamayan girişte null döner', () => {
    assert.equal(parseAmountInput(''), '');
    assert.equal(parseAmountInput('   '), '');
    assert.equal(parseAmountInput('11,496,25'), null);
    assert.equal(parseAmountInput('12,345'), null);
    assert.equal(parseAmountInput('-5'), null);
    assert.equal(parseAmountInput('abc'), null);
  });
});

describe('tutar alanının ön dolumu', () => {
  it('Türkçede binlik nokta + ondalık virgül; okununca aynı tutar', () => {
    assert.equal(formatAmountInput('3934', 'tr'), '3.934,00');
    assert.equal(formatAmountInput('83.3', 'tr'), '83,30');
    assert.equal(parseAmountInput(formatAmountInput('1234567.5', 'tr')), '1234567.50');
  });

  it('İngilizcede düz ondalık (virgül ondalık sanılmasın); boş değer boş kalır', () => {
    assert.equal(formatAmountInput('3934', 'en'), '3934.00');
    assert.equal(formatAmountInput(null, 'tr'), '');
  });
});
