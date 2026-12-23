import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCountdown, groupSecret, resetTokenOf } from './security.js';

describe('giriş güvenliği ekran yardımcıları', () => {
  it('şifre yenileme bağlantısının belirteci adresten okunur; eksikse boş', () => {
    assert.equal(resetTokenOf('#token=ab_C-9'), 'ab_C-9');
    for (const hash of ['', '#', '#token=', '#baska=1']) assert.equal(resetTokenOf(hash), '');
  });

  it('geri sayım ve elle yazılacak anahtar okunur biçimde', () => {
    assert.equal(formatCountdown(125), '2:05');
    assert.equal(groupSecret('ABCDEFGHIJ'), 'ABCD EFGH IJ');
  });
});
