import writeXlsxFile from 'write-excel-file/node';
import { createZip } from '../../edefter/zip.js';
import { lineText } from './format.js';

/**
 * Luca (Excel veri aktarımı). Belgelenen kurallar (Luca destek: "Excel veri aktarımı"): zorunlu sütunlar Fiş No, Fiş
 * Tarihi, Hesap Kodu, Borç, Alacak; Fiş No ve Fiş Tarihi aynı satırlar aynı fiştir; bir yüklemede en çok 50 fiş,
 * mahsup fişinde en çok 400 satır. Fiş türü (mahsup / açılış / kapanış) dosyada değil, yükleme ekranında seçilir.
 * Hesap kodu Luca'da önceden açılmış olmalı. Sütun sırası ve açıklama sütunu Luca'nın "Şablon indir"iyle bir kez
 * doğrulanmalı (hazırlık CHECK).
 */
const MAX_ENTRIES_PER_FILE = 50;
const HEADER = ['Fiş No', 'Fiş Tarihi', 'Hesap Kodu', 'Açıklama', 'Borç', 'Alacak'];

/** "YEV-2026-00005" → 5 (Luca fiş numarası sayı; yıl içinde tekil). @param {string} number */
const fisNo = (number) => Number(/(\d+)$/.exec(number)?.[1] ?? 0);

/**
 * Tablo satırları (başlık dahil); gün "YYYY-AA-GG" metni (dosyada tarih hücresine çevrilir).
 * @param {import('./index.js').ExportEntry[]} entries
 */
export function lucaRows(entries) {
  const rows = [HEADER];
  for (const entry of entries) {
    for (const line of entry.lines) {
      rows.push([fisNo(entry.number), entry.date, line.code, lineText(entry.description, line.description), Number(line.debit), Number(line.credit)]);
    }
  }
  return rows;
}

/** @param {(string | number)[][]} rows */
async function workbook(rows) {
  const cells = rows.map((row, index) =>
    index === 0
      ? row.map((value) => ({ value, fontWeight: 'bold' }))
      : [
          { value: row[0], type: Number },
          { value: new Date(`${row[1]}T00:00:00.000Z`), type: Date, format: 'dd.mm.yyyy' },
          { value: row[2], type: String },
          { value: row[3], type: String },
          { value: row[4], type: Number, format: '0.00' },
          { value: row[5], type: Number, format: '0.00' },
        ],
  );
  return writeXlsxFile(cells).toBuffer();
}

/** @type {import('./index.js').ExportProvider} */
export const lucaProvider = Object.freeze({
  target: 'LUCA',
  readiness: 'CHECK',
  async build(data) {
    const parts = [];
    for (let start = 0; start < data.entries.length; start += MAX_ENTRIES_PER_FILE) parts.push(data.entries.slice(start, start + MAX_ENTRIES_PER_FILE));
    if (parts.length <= 1) return { extension: 'xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: await workbook(lucaRows(parts[0] ?? [])) };
    const files = [];
    for (const [index, part] of parts.entries()) files.push({ name: `${data.batch.number}-${index + 1}.xlsx`, data: await workbook(lucaRows(part)) });
    return { extension: 'zip', contentType: 'application/zip', body: createZip(files) };
  },
});
