import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

/**
 * Oturum yenileme ve şifre penceresi (modül 71): kişi haksız yere atılmamalı, kapatılan oturum açık kalmamalı, hassas istek
 * şifre doğrulanmadan tekrarlanmamalı.
 */

const STORAGE_KEY = 'hotelos.auth';
const stored = {};
globalThis.localStorage = {
  getItem: (key) => stored[key] ?? null,
  setItem: (key, value) => { stored[key] = String(value); },
  removeItem: (key) => { delete stored[key]; },
};
const { useAuthStore } = await import('../store/auth.js');
const { finishReauth, useReauthStore } = await import('../store/reauth.js');
const { REFRESH, api, apiPost, refreshSession } = await import('./api.js');
const { switchHotel } = await import('./chain.js');

const realFetch = globalThis.fetch;
const session = (n, extra = {}) => ({ user: { id: 'u1', email: 'a@b.c' }, hotel: { id: 'h1' }, permissions: [], accessToken: `erisim-${n}`, refreshToken: `yenileme-${n}`, ...extra });
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const ok = (data) => reply(200, { success: true, data });
const fail = (status, code, error = code) => reply(status, { success: false, code, error });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let calls;
/** @param {(path: string, init: any) => any} handler */
function serve(handler) {
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    calls.push({ path, token: init.headers?.Authorization ?? null, body: init.body ? JSON.parse(init.body) : null });
    return handler(path, init);
  };
}
const countOf = (path) => calls.filter((call) => call.path === path).length;
/** Yalnız yeni token'ı kabul eden sunucu. */
const freshOnly = (n, data = 'veri') => (init) => (init.headers.Authorization === `Bearer erisim-${n}` ? ok(data) : fail(401, 'UNAUTHORIZED'));

beforeEach(() => {
  calls = [];
  useAuthStore.getState().setSession(session(1));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  finishReauth(false);
});

describe('oturum yenileme', () => {
  it('süresi dolan token bir kez yenilenir, eşzamanlı istekler aynı yenilemeyi paylaşır', async () => {
    serve((path, init) => (path === '/auth/refresh' ? ok(session(2)) : freshOnly(2)(init)));
    assert.deepEqual(await Promise.all([api('/a'), api('/b'), api('/c')]), ['veri', 'veri', 'veri']);
    assert.equal(countOf('/auth/refresh'), 1);
    assert.equal(JSON.parse(stored[STORAGE_KEY]).refreshToken, 'yenileme-2', 'öteki sekmeler için saklanır');
  });

  it('sunucu yoğunsa ya da ulaşılamıyorsa kişi atılmaz', async () => {
    for (const refresh of [() => fail(503, 'UNAVAILABLE'), () => fail(429, 'RATE_LIMIT'), () => { throw new TypeError('ağ yok'); }]) {
      serve((path) => (path === '/auth/refresh' ? refresh() : fail(401, 'UNAUTHORIZED')));
      await assert.rejects(api('/a'), (error) => error.code === 'NETWORK');
      assert.equal(useAuthStore.getState().user.id, 'u1');
    }
  });

  it('sunucu oturumu tanımıyorsa çıkılır; giriş ekranı sebebini söyler', async () => {
    serve(() => fail(401, 'UNAUTHORIZED'));
    await assert.rejects(api('/a'), (error) => error.status === 401);
    assert.equal(useAuthStore.getState().user, null);
    assert.equal(useAuthStore.getState().signOutNotice, 'EXPIRED');
    assert.equal(stored[STORAGE_KEY], undefined);
    assert.equal(countOf('/auth/logout'), 0, 'zaten kapalı oturum için çıkış çağrılmaz');
  });

  it('başka sekme yenilemişse onun token\'ı kullanılır, eski anahtar gönderilmez', async () => {
    stored[STORAGE_KEY] = JSON.stringify(session(2));
    serve((path, init) => freshOnly(2)(init));
    assert.equal(await api('/a'), 'veri');
    assert.equal(countOf('/auth/refresh'), 0);
  });

  it('yenileme sürerken çıkış yapılırsa oturum geri açılmaz', async () => {
    serve(async (path) => {
      if (path !== '/auth/refresh') return ok(null);
      useAuthStore.getState().logout();
      return ok(session(2));
    });
    assert.equal(await refreshSession(), REFRESH.ENDED);
    assert.equal(useAuthStore.getState().user, null);
    assert.equal(stored[STORAGE_KEY], undefined);
  });

  it('başka sekmede çıkılmışsa bu sekme de çıkar', () => {
    delete stored[STORAGE_KEY];
    useAuthStore.getState().syncFromStorage();
    assert.equal(useAuthStore.getState().user, null);
    assert.equal(useAuthStore.getState().signedOutByUser, true);
  });

  it('dil tercihi değişince güvenlik durumu oturumda kalır', () => {
    const security = { sessionId: 's1', twoFactor: { setupRequired: false } };
    useAuthStore.getState().setSession(session(1, { security }));
    useAuthStore.getState().updateUser({ locale: 'en' });
    assert.deepEqual(JSON.parse(stored[STORAGE_KEY]).security, security);
  });
});

describe('otel geçişi', () => {
  it('öteki sekmenin yenilediği anahtarla yapılır', async () => {
    stored[STORAGE_KEY] = JSON.stringify(session(2));
    serve((path) => (path === '/auth/switch-hotel' ? ok(session(3, { hotel: { id: 'h2' } })) : ok(session(2))));
    await switchHotel('h2');
    assert.equal(calls.at(-1).path, '/auth/switch-hotel');
    assert.notEqual(calls.at(-1).body.refreshToken, 'yenileme-1');
    assert.equal(useAuthStore.getState().hotel.id, 'h2');
  });
});

describe('hassas işlemde şifre', () => {
  /** Şifre doğrulanana kadar reddeden sunucu. */
  function guarded() {
    let confirmed = false;
    serve(() => (confirmed ? ok('kaydedildi') : fail(403, 'REAUTH_REQUIRED')));
    return () => { confirmed = true; };
  }

  it('doğrulanınca aynı istek bir kez tekrarlanır; eşzamanlı istekler tek pencere açar', async () => {
    const confirm = guarded();
    const results = Promise.all([apiPost('/users', { ad: 'A' }), apiPost('/users', { ad: 'B' })]);
    await tick();
    assert.equal(useReauthStore.getState().isOpen, true);
    confirm();
    finishReauth(true);
    assert.deepEqual(await results, ['kaydedildi', 'kaydedildi']);
    assert.equal(useReauthStore.getState().isOpen, false);
    assert.deepEqual(calls.map((call) => call.body.ad).sort(), ['A', 'A', 'B', 'B']);
  });

  it('vazgeçilirse istek tekrarlanmaz, oturum açık kalır', async () => {
    guarded();
    const request = assert.rejects(apiPost('/users', {}), (error) => error.code === 'REAUTH_CANCELLED');
    await tick();
    finishReauth(false);
    await request;
    assert.equal(calls.length, 1);
    assert.equal(useAuthStore.getState().user.id, 'u1');
  });

  it('doğrulamadan sonra da reddedilirse döngüye girmez', async () => {
    guarded();
    const request = assert.rejects(apiPost('/users', {}), (error) => error.code === 'REAUTH_REQUIRED');
    await tick();
    finishReauth(true);
    await request;
    assert.equal(calls.length, 2);
  });
});
