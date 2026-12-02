#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createBridge, httpTransport } from './bridge.js';

/**
 * Köprüyü başlatır (modül 62). Ayar ortam değişkeninden ya da JSON dosyasından:
 *
 *   FLEXHOTEL_URL=https://otel.example.com/api FLEXHOTEL_BRIDGE_TOKEN=fdb_… node cli.js
 *   node cli.js kopru.json        # { "url": "https://…/api", "token": "fdb_…" }
 *
 * Anahtar FlexHotel → Donanım → Köprüler ekranında bir kez gösterilir. Günlük satırları JSON olarak standart çıktıya yazılır.
 */

/** @param {'info' | 'warn' | 'error'} level */
const write = (level) => (context, message) => {
  const err = context?.err;
  const line = { time: new Date().toISOString(), level, msg: message ?? '', ...(context ?? {}), ...(err ? { err: String(err?.message ?? err) } : {}) };
  (level === 'info' ? process.stdout : process.stderr).write(`${JSON.stringify(line)}\n`);
};
const logger = { info: write('info'), warn: write('warn'), error: write('error') };

function settings() {
  const file = process.argv[2];
  const fromFile = file ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const url = fromFile.url ?? process.env.FLEXHOTEL_URL;
  const token = fromFile.token ?? process.env.FLEXHOTEL_BRIDGE_TOKEN;
  if (!url || !token) {
    logger.error({}, 'Adres ve anahtar gerekli: FLEXHOTEL_URL ve FLEXHOTEL_BRIDGE_TOKEN ortam değişkenleri ya da { "url", "token" } içeren JSON dosyası');
    process.exit(2);
  }
  return { url, token };
}

const { url, token } = settings();
const bridge = createBridge({ transport: httpTransport({ baseUrl: url, token }), logger });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    logger.info({}, 'Köprü kapatılıyor');
    await bridge.stop();
    process.exit(0);
  });
}
logger.info({ url }, 'FlexHotel donanım köprüsü başladı');
await bridge.start();
process.exit(1);
