import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { safeReturnTo } from './returnTo.js';

describe('girişten sonra dönülecek sayfa', () => {
  it('site içi yol korunur (sorgu dahil)', () => {
    assert.equal(safeReturnTo('/rezervasyonlar?durum=GELECEK'), '/rezervasyonlar?durum=GELECEK');
    assert.equal(safeReturnTo('/folyolar/abc'), '/folyolar/abc');
  });

  it('dış adres, giriş sayfası, platform ve boş değer panele düşer', () => {
    for (const bad of ['//kotu.site', '/\\kotu.site', 'https://kotu.site', '/login', '/login?x=1', '/platform/oteller', undefined, null, 42]) assert.equal(safeReturnTo(bad), '/');
  });
});
