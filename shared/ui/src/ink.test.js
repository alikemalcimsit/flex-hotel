import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSigned, refit } from './ink.js';

test('dokunup çekmek imza sayılmaz, çizmek sayılır', () => {
  assert.equal(isSigned([]), false);
  assert.equal(isSigned([[{ x: 10, y: 10 }]]), false);
  assert.equal(isSigned([[{ x: 10, y: 10 }, { x: 14, y: 12 }]]), false);
  assert.equal(isSigned([[{ x: 10, y: 10 }, { x: 60, y: 40 }]]), true);
  assert.equal(isSigned([[{ x: 0, y: 0 }, { x: 16, y: 0 }], [{ x: 40, y: 0 }, { x: 56, y: 0 }]]), true, 'kısa çizgiler toplanır');
});

test('telefon çevrilince imza oranı bozulmadan sığar', () => {
  const strokes = [[{ x: 600, y: 100 }]];
  assert.deepEqual(refit(strokes, { width: 700, height: 160 }, { width: 350, height: 160 }), [[{ x: 300, y: 50 }]]);
  assert.equal(refit(strokes, { width: 350, height: 160 }, { width: 700, height: 160 }), strokes, 'genişleyince olduğu gibi kalır');
});
