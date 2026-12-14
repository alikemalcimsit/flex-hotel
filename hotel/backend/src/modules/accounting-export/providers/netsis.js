import { csvBody, lineText, trAmount, trDay } from './format.js';

/**
 * Netsis (Netsis Transfer). Netsis sabit bir fiş şablonu dayatmaz: "Yardımcı Programlar → Kayıt → Netsis Transfer →
 * Şablon Hazırlama"da kullanıcı dosyanın sütunlarını muhasebe fişi alanlarına bir kez bağlar (ondalık ayracı, başlangıç
 * satırı şablonda). Bu dosya o şablona uygun düz tablodur: satır başına borç / alacak işareti ve tutar (ayrıca borç ve
 * alacak sütunları — şablon hangisini istiyorsa). Fiş türü mahsup. Hazırlık CHECK: ilk aktarımda şablonla doğrulanır.
 */
const HEADER = ['Fiş Tarihi', 'Fiş No', 'Fiş Türü', 'Hesap Kodu', 'Açıklama', 'Belge No', 'Belge Tarihi', 'B/A', 'Tutar', 'Borç', 'Alacak', 'VKN / TCKN'];

/** @type {import('./index.js').ExportProvider} */
export const netsisProvider = Object.freeze({
  target: 'NETSIS',
  readiness: 'CHECK',
  async build(data) {
    const rows = [HEADER];
    for (const entry of data.entries) {
      for (const line of entry.lines) {
        const debit = Number(line.debit) > 0;
        rows.push([
          trDay(entry.date),
          entry.number,
          'Mahsup',
          line.code,
          lineText(entry.description, line.description),
          entry.reference,
          trDay(entry.date),
          debit ? 'B' : 'A',
          trAmount(debit ? line.debit : line.credit),
          trAmount(line.debit),
          trAmount(line.credit),
          line.cari?.taxNumber,
        ]);
      }
    }
    return { extension: 'csv', contentType: 'text/csv; charset=utf-8', body: csvBody(rows) };
  },
});
