import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PLATFORM_EXPIRY_MARGIN_MS,
  PLATFORM_STORAGE_KEY,
  buildPlatformSession,
  clearPlatformSession,
  isPlatformSessionExpired,
  platformSessionRemainingMs,
  readPlatformSession,
  tokenExpiryMs,
  writePlatformSession,
} from './platformSession.js';

const HOUR = 3_600_000;
const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
};
const jwt = (exp) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;

describe('platform oturumu: bitiş hesabı', () => {
  it('bitiş anı expiresInSeconds\'tan; yoksa token exp\'inden; ikisi de yoksa oturum kurulmaz', () => {
    const now = 1_000_000;
    assert.equal(buildPlatformSession({ accessToken: 'a.b.c', expiresInSeconds: 14400, user: { email: 'x' } }, now).expiresAt, now + 4 * HOUR);
    assert.equal(buildPlatformSession({ accessToken: jwt(2000) }, now).expiresAt, 2_000_000);
    assert.equal(buildPlatformSession({ accessToken: 'bozuk' }, now), null);
    assert.equal(buildPlatformSession({}, now), null);
    assert.equal(buildPlatformSession(null, now), null);
  });

  it('tokenExpiryMs bozuk token\'da null', () => {
    assert.equal(tokenExpiryMs('x'), null);
    assert.equal(tokenExpiryMs(jwt(10)), 10_000);
    assert.equal(tokenExpiryMs(undefined), null);
  });

  it('süresi payı kala bitmiş sayılır; kalan süre negatif olmaz', () => {
    const session = { expiresAt: 10 * HOUR };
    assert.equal(isPlatformSessionExpired(session, 10 * HOUR - PLATFORM_EXPIRY_MARGIN_MS - 1), false);
    assert.equal(isPlatformSessionExpired(session, 10 * HOUR - PLATFORM_EXPIRY_MARGIN_MS), true);
    assert.equal(isPlatformSessionExpired(null), true);
    assert.equal(isPlatformSessionExpired({}), true);
    assert.equal(platformSessionRemainingMs(session, 10 * HOUR - PLATFORM_EXPIRY_MARGIN_MS - 500), 500);
    assert.equal(platformSessionRemainingMs(session, 11 * HOUR), 0);
    assert.equal(platformSessionRemainingMs(null), 0);
  });
});

describe('platform oturumu: depo', () => {
  it('yaz → oku gidiş dönüş; süresi dolmuş kayıt okununca silinir', () => {
    const storage = memoryStorage();
    const session = { accessToken: 't', expiresAt: 5 * HOUR, user: { email: 'a@b.c' } };
    writePlatformSession(storage, session);
    assert.deepEqual(readPlatformSession(storage, HOUR), session);
    assert.equal(readPlatformSession(storage, 6 * HOUR), null);
    assert.equal(storage.getItem(PLATFORM_STORAGE_KEY), null);
  });

  it('bozuk JSON ya da eksik alan → null, çökmez', () => {
    assert.equal(readPlatformSession(memoryStorage({ [PLATFORM_STORAGE_KEY]: '{bozuk' })), null);
    const storage = memoryStorage({ [PLATFORM_STORAGE_KEY]: JSON.stringify({ expiresAt: Date.now() + HOUR }) });
    assert.equal(readPlatformSession(storage), null);
    assert.equal(readPlatformSession(null), null);
  });

  it('depo hata atarsa (gizli sekme) yazma / silme sessizce geçer', () => {
    const broken = { setItem() { throw new Error('kota'); }, removeItem() { throw new Error('kota'); } };
    assert.doesNotThrow(() => writePlatformSession(broken, {}));
    assert.doesNotThrow(() => clearPlatformSession(broken));
    assert.doesNotThrow(() => clearPlatformSession(null));
  });

  it('anahtar otel oturumununkinden ayrı', () => {
    assert.notEqual(PLATFORM_STORAGE_KEY, 'hotelos.auth');
  });
});
