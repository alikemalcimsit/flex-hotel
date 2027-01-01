import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { DECODER_FORMATS, PRODUCT_FORMATS, createRepeatGuard } from './codeReader.js';

test('etiket kamerada dururken bir kez bildirilir, görüntüden çıkıp girince yeniden', () => {
  const isNew = createRepeatGuard();
  assert.equal(isNew('A', 0), true);
  for (let now = 250; now <= 10_000; now += 250) assert.equal(isNew('A', now), false, `${now} ms: hâlâ aynı etiket`);
  assert.equal(isNew('A', 12_000), false, 'kısa kayma yeni okutma değildir');
  assert.equal(isNew('A', 15_000), true, 'çıkıp yeniden girdi');
  assert.equal(isNew('B', 15_250), true);
  assert.equal(isNew('A', 15_500), true, 'başka koddan sonra aynı kod yeni sayılır');
});

/** Siyah-beyaz kareyi (satır başına '0' / '1') kamera karesi biçiminde büyütür; çevresinde boşluk bırakır. */
function picture(rows, scale, margin) {
  const width = (rows[0].length + margin * 2) * scale;
  const height = (rows.length + margin * 2) * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      if (rows[Math.floor(y / scale) - margin]?.[Math.floor(x / scale) - margin] === '1') data.set([0, 0, 0], (y * width + x) * 4);
  return /** @type {any} */ ({ data, width, height, colorSpace: 'srgb' });
}

/** EAN-13 çubukları. */
function ean13(digits) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const flip = (bits) => [...bits].map((bit) => (bit === '1' ? '0' : '1')).join('');
  const parity = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'][Number(digits[0])];
  const left = [...digits.slice(1, 7)].map((digit, i) => (parity[i] === 'L' ? L[Number(digit)] : [...flip(L[Number(digit)])].reverse().join(''))).join('');
  const right = [...digits.slice(7)].map((digit) => flip(L[Number(digit)])).join('');
  return `101${left}01010${right}101`;
}

test('iPhone ve Windows okuyucusu etiketimizin karesini ve ürün barkodunu okur', async () => {
  const wasm = fileURLToPath(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'));
  await prepareZXingModule({ overrides: { wasmBinary: /** @type {any} */ (readFileSync(wasm).buffer) }, fireImmediately: true });
  const formats = /** @type {any} */ (PRODUCT_FORMATS.map((format) => DECODER_FORMATS[format]));
  assert.ok(formats.every(Boolean), 'her türün çözücüde karşılığı var');
  const read = async (image) => (await readBarcodes(image, { formats, maxNumberOfSymbols: 1 }))[0]?.text ?? null;

  const link = 'https://hotel.ornek.test/demirbas/etiket/DMB-000412';
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const count = qr.getModuleCount();
  assert.equal(await read(picture(Array.from({ length: count }, (_, y) => Array.from({ length: count }, (__, x) => (qr.isDark(y, x) ? '1' : '0')).join('')), 6, 4)), link);

  assert.equal(await read(picture(Array.from({ length: 40 }, () => ean13('8690504000013')), 3, 12)), '8690504000013');
  assert.equal(await read(picture(Array.from({ length: 40 }, () => '0'.repeat(80)), 3, 4)), null, 'boş karede kod yok');
});
