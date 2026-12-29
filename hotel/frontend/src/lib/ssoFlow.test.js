import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { translate } from '../i18n/translate.js';
import { saveSsoFlow, ssoAnswerOf, ssoErrorText, takeSsoFlow } from './ssoFlow.js';

const FLOW = Object.freeze({ state: 's-1', flowToken: 'belirtec', from: '/rezervasyonlar', isLocalePicked: true });

describe('kurumsal girişin tarayıcıdaki izi', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const define = (value) => Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, ...value });
  beforeEach(() => {
    const items = new Map();
    define({ value: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) } });
  });
  afterEach(() => (original ? Object.defineProperty(globalThis, 'sessionStorage', original) : delete globalThis.sessionStorage));

  it('yalnız kendi dönüşünde ve bir kez okunur', () => {
    assert.equal(saveSsoFlow(FLOW), true);
    assert.equal(takeSsoFlow('baska'), null);
    assert.equal(takeSsoFlow(null), null);
    assert.deepEqual(takeSsoFlow('s-1'), FLOW);
    assert.equal(takeSsoFlow('s-1'), null);
  });

  it('adresteki yanıt: kod, vazgeçme, başka hata, boş', () => {
    assert.deepEqual(ssoAnswerOf('?code=k&state=s'), { state: 's', code: 'k', isDone: false, failure: null });
    assert.equal(ssoAnswerOf('?error=access_denied&state=s').failure, 'CANCELLED');
    assert.equal(ssoAnswerOf('?error=server_error&state=s&code=k').failure, 'UNAUTHORIZED');
    assert.equal(ssoAnswerOf('').failure, 'EXPIRED');
    assert.deepEqual(ssoAnswerOf('', true), { state: null, code: null, isDone: true, failure: null }, 'giriş bitti, sayfa kişinin dilinde yeniden kuruldu');
    assert.equal(ssoAnswerOf('?error=access_denied&state=s', true).failure, 'CANCELLED');
  });

  it('tarayıcı saklamaya izin vermiyorsa çökmez', () => {
    define({ get: () => { throw new Error('SecurityError'); } });
    assert.equal(saveSsoFlow(FLOW), false);
    assert.equal(takeSsoFlow('s-1'), null);
  });

  it('bilinen hata iki dilde de kendi cümlesiyle, bilinmeyen sunucunun iletisiyle gösterilir', () => {
    for (const locale of ['tr', 'en']) {
      const t = (key, vars) => translate(locale, key, vars);
      const text = ssoErrorText(t, { code: 'SSO_NOT_ALLOWED', message: 'x', details: { provider: 'GOOGLE', email: 'a@b.com' } }, SSO_PROVIDER_LABELS);
      assert.match(text, /a@b\.com/);
      assert.match(text, /Google/);
      assert.doesNotMatch(ssoErrorText(t, { code: 'SSO_NOT_ALLOWED', message: 'x', details: { provider: 'GOOGLE', email: null } }, SSO_PROVIDER_LABELS), /null|\{/);
      assert.equal(ssoErrorText(t, { code: 'RATE_LIMITED', message: 'Çok deneme' }, SSO_PROVIDER_LABELS), 'Çok deneme');
    }
  });
});
