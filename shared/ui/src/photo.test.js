import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_ERROR, fitWithin, preparePhoto } from './photo.js';

const LIMITS = { maxEdge: 1600, maxBytes: 1_500_000, thumbEdge: 320, thumbBytes: 60_000 };

test('uzun kenar sınıra iner, oran korunur, küçük fotoğraf büyütülmez', () => {
  assert.deepEqual(fitWithin({ width: 4000, height: 3000 }, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin({ width: 3000, height: 4000 }, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin({ width: 200, height: 100 }, 1600), { width: 200, height: 100 });
  assert.deepEqual(fitWithin({ width: 5000, height: 1 }, 320), { width: 320, height: 1 });
});

test('fotoğraf olmayan ve çok büyük dosya nedeniyle geri çevrilir', async () => {
  await assert.rejects(preparePhoto(/** @type {any} */ ({ type: 'application/pdf', size: 10 }), LIMITS), { code: PHOTO_ERROR.NOT_IMAGE });
  await assert.rejects(preparePhoto(/** @type {any} */ ({ type: 'image/jpeg', size: 41_000_000 }), LIMITS), { code: PHOTO_ERROR.TOO_LARGE });
});
