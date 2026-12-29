import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PUSH, keyBytes, pushOwner, pushStateOf, sameKey } from './pushState.js';

const ENDPOINT = 'https://fcm.googleapis.com/x';
const state = (extra = {}) =>
  pushStateOf({ isSupported: true, needsInstall: false, permission: 'granted', deviceEndpoint: ENDPOINT, server: { available: true, endpoint: ENDPOINT }, ...extra });

describe('telefonda bildirimin durumu', () => {
  it('tarayıcı ve sunucu aynı adresi biliyorsa açık', () => {
    assert.equal(state(), PUSH.ON);
    assert.equal(state({ server: { available: true, endpoint: null } }), PUSH.OFF, 'çıkış yapılıp yeniden girilmiş');
    assert.equal(state({ deviceEndpoint: null }), PUSH.OFF);
    assert.equal(state({ permission: 'default' }), PUSH.OFF);
  });
  it('engeller sırayla söylenir', () => {
    assert.equal(state({ server: { available: false, endpoint: null } }), PUSH.UNAVAILABLE);
    assert.equal(state({ needsInstall: true, isSupported: false, permission: null }), PUSH.NEEDS_INSTALL);
    assert.equal(state({ isSupported: false, permission: null }), PUSH.UNSUPPORTED);
    assert.equal(state({ permission: 'denied' }), PUSH.DENIED);
  });
  it('cevap gelmeden karar verilmez', () => {
    assert.equal(state({ server: undefined }), PUSH.LOADING);
    assert.equal(state({ deviceEndpoint: undefined }), PUSH.LOADING);
  });
});

describe('imza anahtarı', () => {
  it('base64url çözülür ve karşılaştırılır', () => {
    const bytes = keyBytes('-_8B');
    assert.deepEqual([...bytes], [251, 255, 1]);
    assert.ok(sameKey(Uint8Array.from([251, 255, 1]).buffer, bytes));
    assert.ok(!sameKey(Uint8Array.from([251, 255, 2]).buffer, bytes));
    assert.ok(!sameKey(null, bytes));
  });
});

it('bildirimin sahibi saklanır; depo kapalıysa hata vermez', () => {
  const memory = new Map();
  const owner = pushOwner({ getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) });
  owner.write('kisi-1');
  assert.equal(owner.read(), 'kisi-1');
  owner.write(null);
  assert.equal(owner.read(), null);
  const closed = pushOwner({ getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } });
  closed.write('x');
  assert.equal(closed.read(), null);
});
