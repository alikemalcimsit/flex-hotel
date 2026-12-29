import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeDomain, ssoSettingsSchema } from './sso.js';

const input = (extra = {}) => ({ googleEnabled: false, microsoftEnabled: true, microsoftDomain: 'otelim.com', trusted: false, expectedUpdatedAt: null, ...extra });

describe('kurumsal giriş ayarı', () => {
  it('alan adı nasıl yapıştırılırsa yapıştırılsın aynı yazıma iner', () => {
    for (const text of ['otelim.com', ' Otelim.COM ', 'https://www.otelim.com/iletisim?x=1', 'ad@otelim.com', 'www.otelim.com']) assert.equal(normalizeDomain(text), 'otelim.com', text);
    assert.equal(normalizeDomain('müller.de'), 'xn--mller-kva.de');
    assert.equal(normalizeDomain(undefined), '');
  });

  it('Microsoft açıkken geçerli bir alan adı gerekir; istek adresini bozacak yazım geçmez', () => {
    for (const microsoftDomain of ['', 'otelim', 'otelim.com:8080@kotu.test/..', '127.0.0.1', '../common', 'otelim .com']) {
      const result = ssoSettingsSchema.safeParse(input({ microsoftDomain }));
      if (result.success) assert.match(result.data.microsoftDomain, /^[a-z0-9.-]+\.[a-z]+$/, microsoftDomain);
      else assert.deepEqual(result.error.issues[0].path, ['microsoftDomain'], microsoftDomain);
    }
    assert.equal(ssoSettingsSchema.safeParse(input({ microsoftDomain: 'otelim' })).success, false);
    assert.equal(ssoSettingsSchema.safeParse(input({ microsoftDomain: '127.0.0.1' })).success, false);
  });

  it('kapalı yöntemin alan adı saklanmaz; açık yöntem yoksa "kod sorulmasın" da düşer', () => {
    const off = ssoSettingsSchema.parse(input({ microsoftEnabled: false, trusted: true }));
    assert.deepEqual([off.microsoftDomain, off.trusted], ['', false]);
    assert.equal(ssoSettingsSchema.parse(input({ googleEnabled: true, microsoftEnabled: false, trusted: true })).trusted, true);
  });
});
