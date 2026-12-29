import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'node:test';
import auth from '../../frontend/src/i18n/tr/auth.js';
import common from '../../frontend/src/i18n/tr/common.js';
import layout from '../../frontend/src/i18n/tr/layout.js';
import mobile from '../../frontend/src/i18n/tr/mobile.js';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Uygulamanın kodundaki metin anahtarları; `${…}` ile kurulanlar ön ekiyle. */
async function usedKeys() {
  const files = (await readdir(HERE, { recursive: true })).filter((name) => /\.jsx?$/.test(name) && !name.endsWith('.test.js'));
  const code = (await Promise.all(files.map((name) => readFile(join(HERE, name), 'utf8')))).join('\n');
  return [...new Set([...code.matchAll(/['"`]((?:auth|common|layout|mobile)\.[a-zA-Z.]+)(\$\{)?/g)].map(([, key, dynamic]) => (dynamic ? `${key}*` : key)))];
}

it('kodda geçen her metin sözlükte var, telefon metinlerinden kullanılmayan yok', async () => {
  const texts = { ...auth, ...common, ...layout, ...mobile };
  const used = await usedKeys();
  const matches = (pattern, key) => (pattern.endsWith('*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern);
  const names = Object.keys(texts);
  assert.ok(used.length > 40);
  assert.deepEqual(used.filter((pattern) => !names.some((key) => matches(pattern, key))), []);
  assert.deepEqual(Object.keys(mobile).filter((key) => !used.some((pattern) => matches(pattern, key))), []);
});
