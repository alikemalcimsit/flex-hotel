import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EFFECTIVE_LICENSE_STATES, HOTEL_VERTICALS, LICENSE_STATUSES } from '@hotelos/hotel-contracts';
import { MODULE_CATEGORIES } from '../lib/licenseView.js';
import { DICTIONARIES } from './dictionaries.js';

/** Paketim ve platform ekranlarının sözlük kapsamı: dinamik anahtar aileleri + koddaki her sabit anahtar. */
describe('lisans / platform sözlüğü', () => {
  const both = (key) => assert.ok(DICTIONARIES.tr[key] && DICTIONARIES.en[key], `eksik anahtar: ${key}`);

  it('dinamik anahtar aileleri iki dilde tam', () => {
    for (const category of MODULE_CATEGORIES) both(`license.category.${category}`);
    for (const state of EFFECTIVE_LICENSE_STATES) both(`license.state.${state}`);
    for (const status of LICENSE_STATUSES) both(`platform.sub.statusOption.${status}`);
    for (const vertical of HOTEL_VERTICALS) both(`platform.hotel.vertical.${vertical}`);
    for (const state of ['EXPIRED', 'SUSPENDED', 'CANCELLED', 'NOT_STARTED']) {
      both(`license.my.closed.${state}.title`);
      both(`license.my.closed.${state}.text`);
    }
    for (const filter of ['ALL', ...LICENSE_STATUSES, 'LEGACY']) both(`platform.hotels.filter.${filter}`);
  });

  it('ekran kodundaki her sabit platform.* / license.* anahtarı sözlükte', async () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const dir = `${root}pages/platform/`;
    const files = [...(await readdir(dir)).map((name) => `${dir}${name}`), `${root}pages/settings/MyPackagePage.jsx`];
    const missing = [];
    for (const file of files.filter((name) => /\.(jsx|js)$/.test(name))) {
      const source = await readFile(file, 'utf8');
      for (const [, key] of source.matchAll(/['"`]((?:platform|license)\.[A-Za-z][A-Za-z0-9.]*[A-Za-z0-9])['"`]/g)) {
        if (!DICTIONARIES.tr[key]) missing.push(`${file.replace(root, '')}: ${key}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  it('fiyat kuralı: platform / lisans metinlerinde para, fiyat ya da ücret ifadesi yok', () => {
    const words = /(^|[^\p{L}])(fiyat|ücret|bedel|teklif|price|pricing|fee|quote|currency)([^\p{L}]|$)/iu;
    const codes = /(^|[^\p{L}])(TL|USD|EUR)([^\p{L}]|$)/u;
    const banned = { test: (text) => words.test(text) || codes.test(text) };
    const offenders = Object.entries(DICTIONARIES.en)
      .concat(Object.entries(DICTIONARIES.tr))
      .filter(([key, text]) => /^(platform|license)\./.test(key) && banned.test(text))
      .map(([key]) => key);
    // Yasak sözcüğü olumsuz cümlede ("fiyat tanımlanmaz", "no prices") anan açıklama anahtarları serbest.
    const allowed = new Set(['platform.packages.description', 'platform.usage.description', 'platform.sub.description']);
    assert.deepEqual(offenders.filter((key) => !allowed.has(key)), []);
  });
});
