import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderPdf, writePageFooters } from './pdf-writer.js';

/** Sayfa nesnesi sayısı (pdfkit sözlükleri sıkıştırmaz). @param {Buffer} buffer */
const pageCount = (buffer) => (buffer.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('PDF altlığı', () => {
  it('tek sayfalık belgenin altlığı yeni sayfa açmaz', async () => {
    const buffer = await renderPdf({
      info: { Title: 'Deneme' },
      draw: (w) => w.paragraph('Kısa içerik.'),
      footer: (doc) => writePageFooters(doc, (page, total) => `Deneme · sayfa ${page} / ${total}`),
    });
    assert.equal(pageCount(buffer), 1);
  });

  it('çok sayfalı belgede her sayfaya altlık yazılır, sayfa sayısı değişmez', async () => {
    const pages = [];
    const buffer = await renderPdf({
      info: { Title: 'Deneme' },
      draw: (w) => {
        for (let index = 0; index < 120; index += 1) w.paragraph(`Satır ${index}`);
      },
      footer: (doc) =>
        writePageFooters(doc, (page, total) => {
          pages.push([page, total]);
          return `sayfa ${page} / ${total}`;
        }),
    });
    assert.ok(pages.length >= 2);
    assert.equal(pageCount(buffer), pages.length);
    assert.deepEqual(pages.at(-1), [pages.length, pages.length]);
  });
});
