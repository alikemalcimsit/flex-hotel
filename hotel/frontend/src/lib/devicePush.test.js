import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { dropDevicePush } from './devicePush.js';

const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const withWorker = (serviceWorker) => Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker }, configurable: true });

describe('çıkışta telefonun bildirim kaydı', () => {
  afterEach(() => (original ? Object.defineProperty(globalThis, 'navigator', original) : Reflect.deleteProperty(globalThis, 'navigator')));

  it('kayıt varsa tarayıcıdan silinir, yalnız uygulamanın kaydına bakılır', async () => {
    const seen = [];
    withWorker({ getRegistration: async (scope) => (seen.push(scope), { pushManager: { getSubscription: async () => ({ unsubscribe: async () => seen.push('silindi') }) } }) });
    await dropDevicePush();
    assert.deepEqual(seen, ['/mobil/', 'silindi']);
  });

  it('kayıt yoksa, tarayıcı desteklemiyorsa ya da hata verirse çıkış aksamaz', async () => {
    withWorker({ getRegistration: async () => undefined });
    await dropDevicePush();
    withWorker(undefined);
    await dropDevicePush();
    withWorker({ getRegistration: async () => { throw new Error('kapalı'); } });
    await dropDevicePush();
  });
});
