import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { toastError, toastSuccess, useToastStore } from './toast.js';

const shown = () => useToastStore.getState().toasts.map((toast) => `${toast.variant}: ${toast.message}`);

afterEach(() => useToastStore.setState({ toasts: [] }));

test('hata nesnesi yazıya çevrilir (nesne ekrana verilirse sayfa çöker)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  toastError(new Error('Kaydedilemedi'));
  toastError('Bağlantı yok');
  assert.deepEqual(shown(), ['error: Kaydedilemedi', 'error: Bağlantı yok']);
});

test('aynı ileti üst üste dizilmez, süresi yenilenir', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  toastSuccess('Kaydedildi');
  t.mock.timers.tick(3000);
  toastSuccess('Kaydedildi');
  assert.deepEqual(shown(), ['success: Kaydedildi']);
  t.mock.timers.tick(2000);
  assert.deepEqual(shown(), ['success: Kaydedildi'], 'ilkinin süresi yenisini kapatmaz');
  t.mock.timers.tick(2000);
  assert.deepEqual(shown(), []);
});
