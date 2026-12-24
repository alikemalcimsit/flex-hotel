import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SUPPORT_STORAGE_KEY, clearSupportSession, readSupportSession, supportRemainingMs, writeSupportSession } from './supportSession.js';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const session = (minutes) => ({ accessToken: 'jeton', support: { accessId: 'a', hotelId: 'h', expiresAt: new Date(NOW + minutes * 60_000).toISOString() } });
const memory = () => {
  const data = new Map();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
};

describe('destek oturumu', () => {
  it('süresi içinde okunur, dolunca silinir', () => {
    const storage = memory();
    writeSupportSession(storage, session(30));
    assert.equal(readSupportSession(storage, NOW).support.hotelId, 'h');
    assert.equal(supportRemainingMs(session(30), NOW), 30 * 60_000);
    assert.equal(readSupportSession(storage, NOW + 30 * 60_000), null);
    assert.equal(storage.data.has(SUPPORT_STORAGE_KEY), false);
  });

  it('bozuk, eksik ya da kapalı depo oturum açmaz', () => {
    const storage = memory();
    storage.setItem(SUPPORT_STORAGE_KEY, '{bozuk');
    assert.equal(readSupportSession(storage, NOW), null);
    storage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify({ support: session(5).support }));
    assert.equal(readSupportSession(storage, NOW), null, 'jetonsuz kayıt');
    storage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify({ accessToken: 'jeton' }));
    assert.equal(readSupportSession(storage, NOW), null, 'bitişsiz kayıt');
    assert.equal(readSupportSession(null, NOW), null);
    assert.doesNotThrow(() => clearSupportSession(null));
  });
});
