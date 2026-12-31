import assert from 'node:assert/strict';
import { after, beforeEach, describe, it, mock } from 'node:test';

/** Uygulama kilidi (modül 73): süre arka planda geçer, yenileme kilidi aşamaz, kilit açılınca aynı oturum sürer. */

const SEEN_KEY = 'hotelos.lock.seenAt';
const MINUTE = 60_000;
const START = 1_800_000_000_000;
const stored = {};
globalThis.localStorage = {
  getItem: (key) => stored[key] ?? null,
  setItem: (key, value) => {
    stored[key] = String(value);
  },
  removeItem: (key) => {
    delete stored[key];
  },
};
const listeners = {};
const listen = (type, run) => {
  listeners[type] = run;
};
globalThis.document = { visibilityState: 'visible', addEventListener: listen };
globalThis.window = { addEventListener: listen };
mock.timers.enable({ apis: ['Date', 'setInterval'], now: START });

const { useAuthStore } = await import('./auth.js');
const { checkAppLock, isLockDue, lockApp, openApp, startAppLock, useAppLock } = await import('./appLock.js');
const { REFRESH, refreshSession } = await import('../lib/api.js');

const isLocked = () => useAppLock.getState().isLocked;
const session = (lockMinutes, sessionId = 's1') => ({
  user: { id: 'u1', email: 'a@b.c' },
  hotel: { id: 'h1' },
  accessToken: 'erisim',
  refreshToken: 'yenileme',
  security: { sessionId, passkey: { id: 'p1', credentialId: 'c1' }, lockMinutes },
});
const show = (state) => {
  document.visibilityState = state;
  listeners.visibilitychange();
};

startAppLock();
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
});
beforeEach(() => {
  document.visibilityState = 'visible';
  useAuthStore.getState().setSession(session(5));
  openApp();
});

describe('kilidin süresi', () => {
  it('kilidi olmayan oturum kilitlenmez; süre dolunca, kayıt yoksa ve saat geri alındıysa kilitlenir', () => {
    assert.equal(isLockDue({ lockMinutes: null, seenAt: null, now: START }), false);
    assert.equal(isLockDue({ lockMinutes: 5, seenAt: START, now: START + 5 * MINUTE - 1 }), false);
    assert.equal(isLockDue({ lockMinutes: 5, seenAt: START, now: START + 5 * MINUTE }), true);
    assert.equal(isLockDue({ lockMinutes: 5, seenAt: null, now: START }), true);
    assert.equal(isLockDue({ lockMinutes: 5, seenAt: START, now: START - 2 * MINUTE }), true);
  });

  it('ekrandayken süre işlemez, uygulamadan çıkınca işler', () => {
    for (let step = 0; step < 4 * 60; step += 1) mock.timers.tick(15_000);
    assert.equal(isLocked(), false);
    show('hidden');
    mock.timers.setTime(Date.now() + 4 * MINUTE);
    show('visible');
    assert.equal(isLocked(), false);
    show('hidden');
    mock.timers.setTime(Date.now() + 5 * MINUTE);
    show('visible');
    assert.equal(isLocked(), true, 'dönüş anı süreyi baştan başlatmaz');
    mock.timers.tick(MINUTE);
    assert.equal(isLocked(), true);
  });

  it('kilidi kapalı, destek oturumu ve kaydı olmayan oturum etkilenmez', () => {
    for (const extra of [{ security: { sessionId: 's2', passkey: { id: 'p1', credentialId: 'c1' }, lockMinutes: null } }, { security: { sessionId: 's3', passkey: null, lockMinutes: 5 } }]) {
      useAuthStore.getState().setSession({ ...session(5), ...extra });
      delete stored[SEEN_KEY];
      assert.equal(checkAppLock(), false);
    }
  });
});

describe('kilitliyken', () => {
  it('oturum yenilenmez ve kişi atılmaz', async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return { ok: false, status: 500, json: async () => null };
    };
    show('hidden');
    mock.timers.setTime(Date.now() + 5 * MINUTE);
    assert.equal(await refreshSession(), REFRESH.LOCKED);
    assert.equal(calls, 0);
    assert.ok(useAuthStore.getState().user);
  });

  it('sunucu kilitli derse ekran da kilitlenir, sayfa yenilense de kilitli başlar', async () => {
    globalThis.fetch = async () => ({ ok: false, status: 423, json: async () => ({ success: false, code: 'SESSION_LOCKED' }) });
    assert.equal(await refreshSession(), REFRESH.LOCKED);
    assert.equal(isLocked(), true);
    assert.equal(stored[SEEN_KEY], undefined);
    assert.ok(useAuthStore.getState().user);
  });

  it('yeni giriş ve çıkış kilidi kaldırır; anahtar yenilenmesi kaldırmaz', () => {
    lockApp();
    useAuthStore.getState().setSession({ ...session(5), accessToken: 'yeni' });
    assert.equal(isLocked(), true);
    useAuthStore.getState().setSession(session(5, 's9'));
    assert.equal(isLocked(), false);
    lockApp();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: {} }) });
    useAuthStore.getState().logout();
    assert.equal(isLocked(), false);
  });

  it('kilit öteki sekmede açılınca burada da açılır', () => {
    lockApp();
    listeners.storage({ key: 'baska' });
    assert.equal(isLocked(), true);
    stored[SEEN_KEY] = String(Date.now());
    listeners.storage({ key: SEEN_KEY });
    assert.equal(isLocked(), false);
  });
});
