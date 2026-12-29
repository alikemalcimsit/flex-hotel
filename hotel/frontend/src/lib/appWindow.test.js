import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isAppWindow } from './appWindow.js';

const view = (standalone, matches) => /** @type {any} */ ({ navigator: { standalone }, matchMedia: (query) => ({ matches: matches && query === '(display-mode: standalone)' }) });

it('telefona kurulan uygulamanın penceresi: iPhone kendi işaretiyle, ötekiler görünüm kipiyle tanınır', () => {
  assert.equal(isAppWindow(view(true, false)), true);
  assert.equal(isAppWindow(view(undefined, true)), true);
  assert.equal(isAppWindow(view(false, false)), false);
  assert.equal(isAppWindow(/** @type {any} */ ({})), false);
});
