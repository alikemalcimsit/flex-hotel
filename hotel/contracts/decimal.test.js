import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeDecimalInput, normalizeDecimalString } from './decimal.js';

describe('normalizeDecimalString', () => {
  it('baştaki ve sondaki gereksiz sıfırları atar', () => {
    assert.equal(normalizeDecimalString('05.500'), '5.5');
  });

  it('tam sayıyı olduğu gibi bırakır', () => {
    assert.equal(normalizeDecimalString('7'), '7');
  });

  it('sadece sıfırlardan oluşan ondalığı tam sayıya indirger', () => {
    assert.equal(normalizeDecimalString('1.000'), '1');
  });

  it('başında rakam olmayan ondalığı tamamlar', () => {
    assert.equal(normalizeDecimalString('.5'), '0.5');
  });

  it('eksi işaretli sıfırı sadeleştirir', () => {
    assert.equal(normalizeDecimalString('-0.000'), '0');
  });

  it('sıfırı korur', () => {
    assert.equal(normalizeDecimalString('0'), '0');
  });

  it('hassasiyeti float yuvarlamasına kurban etmez', () => {
    // Number('0.1') + Number('0.2') !== 0.3 dünyasında bu değerin bozulmadan geçmesi şart.
    assert.equal(normalizeDecimalString('12345678901234.99'), '12345678901234.99');
  });

  it('sayı olmayanı reddeder', () => {
    assert.throws(() => normalizeDecimalString('abc'), /Geçersiz sayı/);
  });

  it('boş metni reddeder', () => {
    assert.throws(() => normalizeDecimalString(''), /Geçersiz sayı/);
  });
});

describe('normalizeDecimalInput — elle yazılan Türkçe sayı', () => {
  it('virgül ondalıktır, noktalar binlik ayırıcıdır', () => {
    assert.equal(normalizeDecimalInput('250,50'), '250.50');
    assert.equal(normalizeDecimalInput('1.250,50'), '1250.50');
    assert.equal(normalizeDecimalInput(' 11.496,25 '), '11496.25');
    assert.equal(normalizeDecimalInput('1.250,125', 3), '1250.125');
  });

  it('virgülsüz "1.000" en fazla 2 ondalıklı alanda binliktir (orada ondalık olarak zaten geçersizdi)', () => {
    assert.equal(normalizeDecimalInput('1.000'), '1000');
    assert.equal(normalizeDecimalInput('1.250.000'), '1250000');
  });

  it('3+ ondalıklı alanda ve geçerli noktalı ondalıkta yorum değişmez', () => {
    assert.equal(normalizeDecimalInput('1.250', 3), '1.250');
    assert.equal(normalizeDecimalInput('0.180', 3), '0.180');
    assert.equal(normalizeDecimalInput('1250.50'), '1250.50');
    assert.equal(normalizeDecimalInput('0.5'), '0.5');
    assert.equal(normalizeDecimalInput('12'), '12');
  });

  it('sayı olmayan girdi olduğu gibi döner (doğrulama hatasını şema verir)', () => {
    assert.equal(normalizeDecimalInput('abc'), 'abc');
    assert.equal(normalizeDecimalInput(''), '');
    assert.equal(normalizeDecimalInput(12.5), '12.5');
    assert.equal(normalizeDecimalInput('-1.000'), '-1000');
  });
});
