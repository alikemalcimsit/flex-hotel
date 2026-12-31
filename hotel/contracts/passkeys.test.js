import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_LOCK_MINUTES, DEFAULT_APP_LOCK_MINUTES, appLockSchema, passkeyLoginSchema, passkeyReauthSchema, unlockSchema } from './index.js';

const proof = { challengeToken: 'x.y.z', credential: { id: 'a-_1', clientDataJSON: 'YQ', authenticatorData: 'YQ', signature: 'YQ' } };

describe('yüz / parmak iziyle giriş şemaları', () => {
  it('kilit süresi listeden seçilir ya da kapalıdır; önerilen süre listededir', () => {
    assert.ok(APP_LOCK_MINUTES.includes(DEFAULT_APP_LOCK_MINUTES));
    for (const minutes of [...APP_LOCK_MINUTES, null]) assert.equal(appLockSchema.parse({ minutes }).minutes, minutes);
    for (const minutes of [0, 7, -5, '5', undefined]) assert.equal(appLockSchema.safeParse({ minutes }).success, false);
  });

  it('girişte kilit yazılmazsa kapalı sayılır, hassas işlemde yazılmazsa dokunulmaz', () => {
    assert.equal(passkeyLoginSchema.parse(proof).lockMinutes, null);
    assert.equal('lockMinutes' in passkeyReauthSchema.parse(proof), false);
  });

  it('cihazın cevabı yalnız base64url karakterleridir', () => {
    for (const signature of ['', 'a+b', 'a/b', 'YQ==', 'a b']) assert.equal(passkeyLoginSchema.safeParse({ ...proof, credential: { ...proof.credential, signature } }).success, false);
  });

  it('kilit imzayla ya da şifreyle açılır; ikisi de yoksa açılmaz', () => {
    assert.equal(unlockSchema.safeParse({ refreshToken: 'r', ...proof }).success, true);
    assert.equal(unlockSchema.safeParse({ refreshToken: 'r', password: 'p' }).success, true);
    assert.equal(unlockSchema.safeParse({ refreshToken: 'r' }).success, false);
    assert.equal(unlockSchema.safeParse({ password: 'p' }).success, false);
  });
});
