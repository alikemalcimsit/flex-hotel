import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createFakeIdentityProvider, identityClaims, signIdToken } from '../../test-support/fake-identity-provider.js';
import { SsoFailedError, SsoUnavailableError, clearSsoKeyCache, configuredProviders, lookupTenant, startFlow, verifyIdToken } from './sso-providers.js';

const CLIENT = 'flexhotel-google';
const NONCE = 'bu-girisin-sayisi';
const TENANT = '11111111-2222-4333-8444-555555555555';

describe('kurumsal giriş: sağlayıcı katmanı', () => {
  let idp;
  beforeEach(() => {
    Object.assign(process.env, { SSO_GOOGLE_CLIENT_ID: CLIENT, SSO_GOOGLE_CLIENT_SECRET: 'x', SSO_MICROSOFT_CLIENT_ID: 'flexhotel-ms', SSO_MICROSOFT_CLIENT_SECRET: 'y', PANEL_URL: 'https://panel.ornek.test/' });
    clearSsoKeyCache();
    idp = createFakeIdentityProvider({ tenants: { 'otelim.com': TENANT, 'outlook.com': '9188040d-6c67-4c5b-b112-36a304b66dad' } });
    mock.method(globalThis, 'fetch', idp.fetch);
  });
  afterEach(() => mock.restoreAll());

  const google = (claims = {}, options) => signIdToken(identityClaims('GOOGLE', CLIENT, { nonce: NONCE, email: 'a@otelim.com', ...claims }), options);

  it('geçerli belirteç kabul edilir; anahtar bir kez okunur', async () => {
    assert.equal((await verifyIdToken('GOOGLE', google(), NONCE)).email, 'a@otelim.com');
    await verifyIdToken('GOOGLE', google(), NONCE);
    assert.equal(idp.requests.length, 1);
  });

  it('başka anahtar, algoritma, muhatap, yayınlayan, giriş ya da süre reddedilir', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const seconds = Math.floor(Date.now() / 1000);
    const [head, body] = google().split('.');
    const bad = {
      'yabancı imza': google({}, { key: other }),
      'imzasız': `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'test-anahtari' })).toString('base64url')}.${body}.`,
      'imza yok': `${head}.${body}.`,
      'simetrik imza': google({}, { header: { alg: 'HS256' } }),
      'bilinmeyen anahtar': google({}, { header: { kid: 'baska' } }),
      'başka uygulama': google({ aud: 'baska-uygulama' }),
      'başka yayınlayan': google({ iss: 'https://accounts.google.com.kotu.test' }),
      'başka giriş': google({ nonce: 'eski' }),
      'süresi dolmuş': google({ exp: seconds - 120 }),
      'süresiz': google({ exp: undefined }),
      'gelecekte': google({ iat: seconds + 600 }),
      'bozuk': 'a.b.c',
      'boş': undefined,
    };
    for (const [name, token] of Object.entries(bad)) await assert.rejects(verifyIdToken('GOOGLE', token, NONCE), SsoFailedError, name);
  });

  it('Microsoft: yayınlayan, belirteçteki kurumla aynı olmalı', async () => {
    const claims = (extra) => signIdToken(identityClaims('MICROSOFT', 'flexhotel-ms', { nonce: NONCE, tid: TENANT, ...extra }));
    assert.equal((await verifyIdToken('MICROSOFT', claims({}), NONCE)).tid, TENANT);
    await assert.rejects(verifyIdToken('MICROSOFT', claims({ iss: 'https://login.microsoftonline.com/99999999-2222-4333-8444-555555555555/v2.0' }), NONCE), SsoFailedError);
  });

  it('sağlayıcı düşerse "yanıt vermiyor" denir, giriş reddedilmiş sayılmaz', async () => {
    idp.failWith(500);
    await assert.rejects(verifyIdToken('GOOGLE', google(), NONCE), SsoUnavailableError);
  });

  it('başlangıç adresi: PKCE, tek seferlik sayılar, hesap seçtirme; sır adreste yok', () => {
    const { url, flow } = startFlow('GOOGLE');
    const query = new URL(url).searchParams;
    assert.equal(query.get('redirect_uri'), 'https://panel.ornek.test/giris/kurumsal');
    assert.deepEqual([query.get('state'), query.get('nonce'), query.get('code_challenge_method'), query.get('prompt')], [flow.state, flow.nonce, 'S256', 'select_account']);
    assert.ok(!url.includes(flow.verifier));
    assert.notEqual(startFlow('GOOGLE').flow.state, flow.state);
  });

  it('kurulu yöntemler: ikisi de dolu olmalı; canlıda panel adresi de gerekir', () => {
    assert.deepEqual(configuredProviders(), ['GOOGLE', 'MICROSOFT']);
    delete process.env.SSO_MICROSOFT_CLIENT_SECRET;
    assert.deepEqual(configuredProviders(), ['GOOGLE']);
    assert.throws(() => startFlow('MICROSOFT'), { code: 'SSO_NOT_CONFIGURED' });
    const env = process.env.NODE_ENV;
    delete process.env.PANEL_URL;
    process.env.NODE_ENV = 'production';
    assert.deepEqual(configuredProviders(), []);
    process.env.NODE_ENV = env ?? 'test';
  });

  it('alan adından Microsoft kurumu bulunur; kurumu olmayan ve kişisel hesap alanı reddedilir', async () => {
    assert.equal(await lookupTenant('otelim.com'), TENANT);
    await assert.rejects(lookupTenant('yok.example'), { code: 'VALIDATION' });
    await assert.rejects(lookupTenant('outlook.com'), { code: 'VALIDATION' });
  });
});
