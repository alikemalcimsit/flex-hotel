import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { PLATFORM_STORAGE_KEY } from '../lib/platformSession.js';

/** `sessionStorage` bellek içi sahtesi; store içe aktarılmadan ÖNCE kurulur. */
const data = {};
globalThis.sessionStorage = {
  getItem: (key) => (key in data ? data[key] : null),
  setItem: (key, value) => { data[key] = String(value); },
  removeItem: (key) => { delete data[key]; },
};
const { usePlatformAuthStore } = await import('./platformAuth.js');

const HOUR = 3_600_000;
const login = { accessToken: 'tok', expiresInSeconds: 4 * 3600, user: { id: '1', email: 'ekip@flexai.test', name: 'Ekip' } };

describe('platform oturum deposu', () => {
  beforeEach(() => {
    usePlatformAuthStore.getState().logout();
  });

  it('giriş token\'ı sessionStorage\'a yazar (localStorage\'a değil)', () => {
    assert.equal(usePlatformAuthStore.getState().setSession(login, 1000), true);
    const state = usePlatformAuthStore.getState();
    assert.equal(state.accessToken, 'tok');
    assert.equal(state.expiresAt, 1000 + 4 * HOUR);
    assert.ok(JSON.parse(data[PLATFORM_STORAGE_KEY]).accessToken === 'tok');
  });

  it('geçersiz giriş yanıtı oturum açmaz', () => {
    assert.equal(usePlatformAuthStore.getState().setSession({ user: {} }), false);
    assert.equal(usePlatformAuthStore.getState().accessToken, null);
    assert.equal(data[PLATFORM_STORAGE_KEY], undefined);
  });

  it('isActive: süre içinde true; 4 saat dolunca false ve oturum temizlenir', () => {
    const now = Date.now();
    usePlatformAuthStore.getState().setSession(login, now);
    assert.equal(usePlatformAuthStore.getState().isActive(now + 3 * HOUR), true);
    assert.equal(usePlatformAuthStore.getState().isActive(now + 4 * HOUR), false);
    assert.equal(usePlatformAuthStore.getState().accessToken, null);
    assert.equal(data[PLATFORM_STORAGE_KEY], undefined);
  });

  it('logout (401 yolu) belleği ve depoyu boşaltır', () => {
    usePlatformAuthStore.getState().setSession(login, Date.now());
    usePlatformAuthStore.getState().logout();
    const state = usePlatformAuthStore.getState();
    assert.deepEqual([state.accessToken, state.expiresAt, state.user], [null, null, null]);
    assert.equal(usePlatformAuthStore.getState().isActive(), false);
  });
});
