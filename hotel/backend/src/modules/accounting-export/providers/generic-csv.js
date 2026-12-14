import { csvBody, trAmount, trDay } from './format.js';

/**
 * Genel tablo (CSV): her yevmiye satırı bir satır; fiş no tekrar eder. Her programın "Excel'den fiş aktarımı"
 * ekranında sütun eşlenerek yüklenir (Mikro, Netsis, Luca); test ve yedek amaçlı da kullanılır.
 */
const HEADER = ['Fiş No', 'Tarih', 'Fiş Açıklaması', 'Belge No', 'Sıra', 'Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak', 'Satır Açıklaması', 'Cari Kodu', 'Cari Adı', 'VKN / TCKN'];

/** @type {import('./index.js').ExportProvider} */
export const genericCsvProvider = Object.freeze({
  target: 'GENERIC_CSV',
  readiness: 'READY',
  async build(data) {
    const rows = [HEADER];
    for (const entry of data.entries) {
      entry.lines.forEach((line, index) => {
        rows.push([entry.number, trDay(entry.date), entry.description, entry.reference, index + 1, line.code, line.name, trAmount(line.debit), trAmount(line.credit), line.description, line.cari?.code, line.cari?.name, line.cari?.taxNumber]);
      });
    }
    return { extension: 'csv', contentType: 'text/csv; charset=utf-8', body: csvBody(rows) };
  },
});
