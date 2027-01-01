import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { STAFF_ALERT_KIND_LABELS } from '@hotelos/hotel-contracts';
import { build, defineConfig, loadEnv } from 'vite';
import enLayout from '../frontend/src/i18n/en/layout.js';

/**
 * Telefon uygulaması (modül 73): panelle aynı alan adında, `/mobil/` altında ayrı ve küçük bir paket. Misafir uygulaması gibi
 * panelin `dist/` klasörünün içine derlenir: yayın adımı ve nginx ayarı değişmez.
 *
 * Giriş, oturum, istek ve çeviri kodu panelden gelir (`@panel`): iki yerde iki ayrı giriş akışı olmaz. Yalnız çeviri sözlüğü
 * değiştirilir; panelin bütün metinleri telefona inmez.
 */

const HERE = import.meta.dirname;
const PANEL = resolve(HERE, '../frontend/src');
const OUT_DIR = resolve(HERE, '../frontend/dist/mobil');
const BASE = '/mobil/';
/** Panelin yayınladığı yazı tipleri: uygulama çevrimdışı açılınca da aynı görünsün. */
const FONTS = ['plus-jakarta-sans-latin-wght', 'plus-jakarta-sans-latin-ext-wght', 'space-grotesk-latin-wght', 'space-grotesk-latin-ext-wght'].map((name) => `/fonts/${name}.woff2`);
const STATIC_FILES = ['manifest.json', 'simge/simge-192.png', 'simge/rozet-96.png'];

/** Uygulamanın sözlüğündeki alanlar (`src/dictionaries.js`). */
const DICTIONARY_AREAS = ['auth', 'common', 'components', 'housekeeping', 'layout', 'mobile', 'nav', 'stay'];
const TEXT_KEY = /\bt(?:Now)?\(\s*['"`]([a-zA-Z]+)\.[a-zA-Z.]/g;

/**
 * Panelin `translate.js`'i sözlüğü göreli yoldan alır; uygulamada küçük sözlükle değişir. Panelden alınan bir parça sözlükte olmayan
 * bir alanın metnini kullanıyorsa derleme durur: yoksa telefonda metin yerine anahtar görünürdü.
 */
const smallDictionary = () => ({
  name: 'hotelos-small-dictionary',
  enforce: 'pre',
  resolveId(source, importer) {
    return source === './dictionaries.js' && importer?.replaceAll('\\', '/').endsWith('/i18n/translate.js') ? resolve(HERE, 'src/dictionaries.js') : null;
  },
  generateBundle(_, bundle) {
    const missing = Object.values(bundle)
      .flatMap((chunk) => Object.entries(/** @type {any} */ (chunk).modules ?? {}))
      .filter(([id]) => !id.includes('node_modules') && !id.replaceAll('\\', '/').includes('/i18n/'))
      .flatMap(([id, module]) => [...(module.code ?? '').matchAll(TEXT_KEY)].filter(([, area]) => !DICTIONARY_AREAS.includes(area)).map(([, area]) => `${area}.… (${id})`));
    if (missing.length > 0) this.error(`Telefon uygulamasının sözlüğünde olmayan metin (src/dictionaries.js):\n${[...new Set(missing)].join('\n')}`);
  },
});

/** Panelden alınan her ekran `mobile.css`'in taradığı klasörlerden olmalı: yoksa sınıfları derlenmez, ekran telefonda biçimsiz çıkar. */
const scannedStyles = () => ({
  name: 'hotelos-scanned-styles',
  generateBundle(_, bundle) {
    const css = resolve(HERE, 'src/mobile.css');
    const scanned = [...readFileSync(css, 'utf8').matchAll(/@source '([^']+)'/g)].map(([, path]) => resolve(HERE, 'src', path).replaceAll('\\', '/'));
    const missing = Object.values(bundle)
      .flatMap((chunk) => Object.keys(/** @type {any} */ (chunk).modules ?? {}))
      .map((id) => id.replaceAll('\\', '/'))
      .filter((id) => id.startsWith(`${PANEL.replaceAll('\\', '/')}/pages/`) && !scanned.some((path) => id.startsWith(path)));
    if (missing.length > 0) this.error(`Stilleri taranmayan ekran (src/mobile.css, @source):\n${missing.join('\n')}`);
  },
});

/** Ayrıntı gizliyken bildirimde yalnız uyarının türü yazar; etiketler derlerken eklenir (arka plan betiği küçük kalsın). */
const alertLabels = {
  tr: STAFF_ALERT_KIND_LABELS,
  en: Object.fromEntries(Object.keys(STAFF_ALERT_KIND_LABELS).map((kind) => [kind, enLayout[`layout.alertKind.${kind}`] ?? 'New alert'])),
};

/**
 * Arka plan betiği (service worker) ayrı ve tek dosya derlenir: her tarayıcı modül biçimini desteklemez. Önbelleğe alınacak
 * dosyalar derlemenin çıktısından okunur. Sürüm hepsinin özetidir ve `surum.json`'a yazılır; uygulama betiği o sürümle kaydeder.
 */
const serviceWorker = () => {
  let files = [];
  return {
    name: 'hotelos-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      files = Object.keys(bundle).filter((name) => !name.endsWith('.map'));
    },
    async writeBundle() {
      const urls = [...new Set(['index.html', ...files, ...STATIC_FILES])].sort().map((name) => BASE + name);
      const precache = [...urls, ...FONTS];
      const workerDir = resolve(HERE, 'src/sw');
      const parts = [
        JSON.stringify([precache, alertLabels]),
        ...['index.html', 'manifest.json'].map((name) => readFileSync(resolve(OUT_DIR, name), 'utf8')),
        ...readdirSync(workerDir).filter((name) => !name.endsWith('.test.js')).sort().map((name) => readFileSync(resolve(workerDir, name), 'utf8')),
      ];
      const version = createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 12);
      await build({
        configFile: false,
        logLevel: 'warn',
        publicDir: false,
        define: { __PRECACHE__: JSON.stringify(precache), __ALERT_LABELS__: JSON.stringify(alertLabels), __VERSION__: JSON.stringify(version) },
        build: {
          outDir: OUT_DIR,
          emptyOutDir: false,
          lib: { entry: resolve(HERE, 'src/sw/sw.js'), formats: ['iife'], name: 'hotelosSw', fileName: () => 'sw.js' },
        },
      });
      writeFileSync(resolve(OUT_DIR, 'surum.json'), JSON.stringify({ version }));
    },
  };
};

export default defineConfig(({ mode }) => {
  const envDir = resolve(HERE, '../..');
  const env = loadEnv(mode, envDir, 'VITE_');
  return {
    root: HERE,
    base: BASE,
    envDir,
    plugins: [smallDictionary(), scannedStyles(), react(), tailwindcss(), serviceWorker()],
    resolve: { alias: { '@panel': PANEL } },
    server: { port: 5177, strictPort: true },
    build: { outDir: OUT_DIR, emptyOutDir: true },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(env.VITE_API_URL ?? 'http://localhost:3000') },
  };
});
