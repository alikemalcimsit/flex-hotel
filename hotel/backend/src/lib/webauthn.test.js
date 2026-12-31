import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { describe, it } from 'node:test';
import { createAuthenticator } from '../test-support/authenticator.js';
import { WebAuthnError, verifyAssertion, verifyRegistration } from './webauthn.js';

const SITE = { origin: 'https://panel.ornek.test', rpId: 'panel.ornek.test' };
const EXPECTED = { challenge: 'c29ydQ', origins: [SITE.origin], rpId: SITE.rpId };
const rejects = (run, pattern) => assert.throws(run, (error) => error instanceof WebAuthnError && pattern.test(error.message));

/** Sunucuda duran kayıt. */
const stored = (device) => verifyRegistration(device.create(EXPECTED.challenge), EXPECTED);

describe('yüz / parmak izi imzası', () => {
  for (const type of /** @type {const} */ (['ES256', 'EdDSA', 'RS256'])) {
    it(`${type}: kaydedilen cihazın imzası geçer`, () => {
      const device = createAuthenticator({ ...SITE, type, counts: type === 'RS256' });
      const { publicKey, credentialId, isSynced } = stored(device);
      assert.equal(credentialId, device.id);
      assert.equal(isSynced, true);
      assert.equal(verifyAssertion(device.get(EXPECTED.challenge), { ...EXPECTED, publicKey }).signCount, type === 'RS256' ? 1 : 0);
    });
  }

  it('başka cihazın imzası, oynanmış veri ve bozuk imza geçmez', () => {
    const device = createAuthenticator(SITE);
    const { publicKey } = stored(device);
    const check = (credential) => () => verifyAssertion(credential, { ...EXPECTED, publicKey });
    const good = device.get(EXPECTED.challenge);
    rejects(check(createAuthenticator(SITE).get(EXPECTED.challenge)), /imza/);
    rejects(check({ ...good, signature: Buffer.from('bozuk').toString('base64url') }), /imza/);
    const data = Buffer.from(good.authenticatorData, 'base64url');
    data.writeUInt32BE(9, 33);
    rejects(check({ ...good, authenticatorData: data.toString('base64url') }), /imza/);
  });

  it('başka soru, başka site, iç sayfa ve başka işlem türü geçmez', () => {
    const device = createAuthenticator(SITE);
    const { publicKey } = stored(device);
    const check = (overrides, challenge = EXPECTED.challenge) => () => verifyAssertion(device.get(challenge, overrides), { ...EXPECTED, publicKey });
    rejects(check({}, 'YmFza2E'), /soru/);
    rejects(check({ clientData: { origin: 'https://panel-ornek.test' } }), /adres/);
    rejects(check({ clientData: { crossOrigin: true } }), /başka bir sitenin/);
    rejects(check({ rpId: 'baska.test' }), /alan adı/);
    rejects(check({ clientData: { type: 'webauthn.create' } }), /tür/);
    rejects(() => verifyRegistration(device.create(EXPECTED.challenge, { clientData: { type: 'webauthn.get' } }), EXPECTED), /tür/);
  });

  it('kişiyi doğrulamamış cihaz (yalnız dokunma) geçmez', () => {
    const device = createAuthenticator(SITE);
    const { publicKey } = stored(device);
    rejects(() => verifyAssertion(device.get(EXPECTED.challenge, { flags: 0x01 }), { ...EXPECTED, publicKey }), /doğrulamamış/);
    rejects(() => verifyRegistration(device.create(EXPECTED.challenge, { flags: 0x41 }), EXPECTED), /doğrulamamış/);
  });

  it('kimliği tutmayan ya da zayıf anahtar kaydedilmez', () => {
    const device = createAuthenticator(SITE);
    const credential = device.create(EXPECTED.challenge);
    const spki = (options) => generateKeyPairSync(options.kind, options.value).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    rejects(() => verifyRegistration({ ...credential, id: 'YmFza2E' }, EXPECTED), /kimliği/);
    rejects(() => verifyRegistration({ ...credential, publicKey: spki({ kind: 'rsa', value: { modulusLength: 1024 } }) }, EXPECTED), /anahtar türü/);
    rejects(() => verifyRegistration({ ...credential, publicKey: spki({ kind: 'ec', value: { namedCurve: 'secp256k1' } }) }, EXPECTED), /anahtar türü/);
    rejects(() => verifyRegistration({ ...credential, publicKey: 'YmFza2E' }, EXPECTED), /okunamadı/);
    rejects(() => verifyRegistration({ ...credential, authenticatorData: 'YmFza2E' }, EXPECTED), /kısa/);
    rejects(() => verifyRegistration({ ...credential, clientDataJSON: 'YmFza2E' }, EXPECTED), /okunamadı/);
  });
});
