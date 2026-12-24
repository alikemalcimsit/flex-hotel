import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const store = {};
globalThis.sessionStorage = {
  getItem: (key) => store[key] ?? null,
  setItem: (key, value) => { store[key] = String(value); },
  removeItem: (key) => { delete store[key]; },
};
const { usePlatformAuthStore } = await import('../store/platformAuth.js');
const { platformApi, platformLogin, platformLoginCode, platformPut } = await import('./platformApi.js');

const realFetch = globalThis.fetch;
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const signIn = () => usePlatformAuthStore.getState().setSession({ accessToken: 'platform-token', expiresInSeconds: 14400, user: { email: 'a@b.c' } });

afterEach(() => {
  globalThis.fetch = realFetch;
  usePlatformAuthStore.getState().logout();
});

describe('platform API istemcisi', () => {
  it('yalnız platform token\'ını gönderir; gövde varsa içerik tipi', async () => {
    signIn();
    let seen;
    globalThis.fetch = async (url, init) => { seen = { url, init }; return reply(200, { success: true, data: { ok: 1 } }); };
    assert.deepEqual(await platformPut('/platform/packages/1', { name: 'A' }), { ok: 1 });
    assert.equal(seen.init.headers.Authorization, 'Bearer platform-token');
    assert.equal(seen.init.headers['Content-Type'], 'application/json');
    assert.ok(seen.url.endsWith('/platform/packages/1'));
  });

  it('oturum yokken ağa hiç çıkmaz', async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return reply(200, { success: true, data: null }); };
    await assert.rejects(platformApi('/platform/me'), (error) => error.code === 'UNAUTHORIZED' && error.status === 401);
    assert.equal(called, false);
  });

  it('401 oturumu kapatır (girişe dönüş), yenileme denemez', async () => {
    signIn();
    let calls = 0;
    globalThis.fetch = async () => { calls += 1; return reply(401, { success: false, error: 'Geçersiz token' }); };
    await assert.rejects(platformApi('/platform/me'), (error) => error.status === 401);
    assert.equal(calls, 1);
    assert.equal(usePlatformAuthStore.getState().accessToken, null);
  });

  it('422 hatası details.problems ile gelir', async () => {
    signIn();
    globalThis.fetch = async () => reply(422, { success: false, error: 'Eksik bağımlılık', code: 'VALIDATION', details: { problems: [{ module: 'ledger' }] } });
    await assert.rejects(platformApi('/platform/hotels/1/subscription', { method: 'PUT', body: '{}' }), (error) => error.status === 422 && error.details.problems[0].module === 'ledger');
    assert.equal(usePlatformAuthStore.getState().accessToken, 'platform-token', '422 oturumu kapatmaz');
  });

  it('giriş başarılıysa oturumu yazar, başarısızsa yazmaz', async () => {
    globalThis.fetch = async () => reply(200, { success: true, data: { accessToken: 'yeni', expiresInSeconds: 14400, user: { email: 'x@y.z' } } });
    assert.equal(await platformLogin('x@y.z', 'gizli'), null);
    assert.equal(usePlatformAuthStore.getState().accessToken, 'yeni');
    assert.equal(usePlatformAuthStore.getState().user.email, 'x@y.z');
    usePlatformAuthStore.getState().logout();
    globalThis.fetch = async () => reply(401, { success: false, error: 'E-posta ya da şifre hatalı' });
    await assert.rejects(platformLogin('x@y.z', 'yanlış'), /hatalı/);
    assert.equal(usePlatformAuthStore.getState().accessToken, null);
  });

  it('iki adımlı giriş açıksa oturum ancak kod doğrulanınca yazılır (modül 71)', async () => {
    globalThis.fetch = async () => reply(200, { success: true, data: { twoFactorRequired: true, challengeToken: 'soru' } });
    assert.equal(await platformLogin('x@y.z', 'gizli'), 'soru');
    assert.equal(usePlatformAuthStore.getState().accessToken, null);
    let sent;
    globalThis.fetch = async (_url, options) => {
      sent = JSON.parse(options.body);
      return reply(200, { success: true, data: { accessToken: 'kodlu', expiresInSeconds: 14400, user: { email: 'x@y.z' } } });
    };
    await platformLoginCode('soru', '123456');
    assert.deepEqual(sent, { challengeToken: 'soru', code: '123456' });
    assert.equal(usePlatformAuthStore.getState().accessToken, 'kodlu');
  });

  it('sunucu "önce kurun" derse kurulum ekranı açılır, oturum kapanmaz', async () => {
    usePlatformAuthStore.getState().setSession({ accessToken: 'jeton', expiresInSeconds: 14400, user: { email: 'x@y.z' } });
    globalThis.fetch = async () => reply(403, { success: false, error: 'Önce kurun', code: 'TWO_FACTOR_SETUP_REQUIRED' });
    await assert.rejects(platformApi('/platform/hotels'), { code: 'TWO_FACTOR_SETUP_REQUIRED' });
    assert.equal(usePlatformAuthStore.getState().accessToken, 'jeton');
    assert.equal(usePlatformAuthStore.getState().user.twoFactor.setupRequired, true);
  });
});

describe('otel ve platform istemcileri birbirinin token\'ını görmez', () => {
  const read = (name) => readFile(fileURLToPath(new URL(name, import.meta.url)), 'utf8');

  it('otel istemcisi platform deposunu, platform istemcisi otel deposunu içe aktarmaz', async () => {
    const hotel = await read('./api.js');
    const platform = await read('./platformApi.js');
    assert.ok(!/platformAuth|platformSession/.test(hotel), 'api.js platform oturumuna bakıyor');
    assert.ok(!/store\/auth\.js/.test(platform), 'platformApi.js otel oturumuna bakıyor');
  });
});
