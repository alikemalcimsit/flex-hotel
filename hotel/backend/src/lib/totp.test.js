import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { base32Decode, base32Encode, matchTotpStep, newTotpSecret, totpCode, totpStep, totpUri } from './totp.js';

/** RFC 6238 ek B: sır "12345678901234567890" (SHA-1); tablo 8 haneli, bizim kod son 6 hanesidir. */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const RFC_VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP', () => {
  it('RFC 6238 örnek değerleri', () => {
    for (const [seconds, expected] of RFC_VECTORS) assert.equal(totpCode(RFC_SECRET, totpStep(new Date(seconds * 1000))), expected.slice(-6), String(seconds));
  });

  it('base32 gidiş dönüş ve bilinen değer', () => {
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
    for (const length of [1, 2, 3, 4, 5, 19, 20]) {
      const bytes = Buffer.from(Array.from({ length }, (_, index) => (index * 37 + 201) % 256));
      assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
    }
    assert.throws(() => base32Decode('1'), /base32/);
  });

  it('bir önceki ve bir sonraki kod kabul edilir, daha uzağı edilmez', () => {
    const now = new Date('2026-12-23T12:00:10Z');
    const step = totpStep(now);
    for (const offset of [-1, 0, 1]) assert.equal(matchTotpStep(RFC_SECRET, totpCode(RFC_SECRET, step + offset), now), step + offset);
    for (const offset of [-2, 2]) assert.equal(matchTotpStep(RFC_SECRET, totpCode(RFC_SECRET, step + offset), now), null);
    assert.equal(matchTotpStep(RFC_SECRET, '12345', now), null);
  });

  it('sırlar 160 bit ve tekil; adres uygulamaların okuduğu biçimde', () => {
    const secret = newTotpSecret();
    assert.equal(base32Decode(secret).length, 20);
    assert.notEqual(secret, newTotpSecret());
    const uri = new URL(totpUri(secret, 'mudur+gece@otel.com'));
    assert.equal(uri.protocol, 'otpauth:');
    assert.equal(uri.searchParams.get('secret'), secret);
    assert.equal(uri.searchParams.get('issuer'), 'FlexHotel');
    assert.ok(uri.href.includes('mudur%2Bgece%40otel.com'));
  });
});
