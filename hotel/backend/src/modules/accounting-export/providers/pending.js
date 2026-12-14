/**
 * Doküman bekleyen hedefler (modül 96). Dosya üretilmez; ekran "doküman bekliyor" der ve "Genel tablo"yu önerir.
 *
 * - Logo (Tiger / Go): Logo Objects alan adları biliniyor (fiş başlığı TYPE, NUMBER, DATE, DOC_NUMBER, NOTES1;
 *   satırlar TRANSACTIONS: GL_CODE, SIGN, DEBIT, CREDIT, LINENO, DESCRIPTION, TAX_NR, TCKNO) ama XML dosyasının kök /
 *   kayıt elemanları, fiş türü (TYPE) ve SIGN kodları doğrulanamadı → programdan dışa aktarılmış örnek fiş XML'i gerekli.
 * - Mikro: veri modeli biliniyor (fis_tur 0 mahsup … 3 açılış; işaretli tutar fis_meblag0: + borç, − alacak) ama Excel /
 *   metin aktarım şablonu yayınlanmamış → müşterinin aktarım ekranı şablonu (ya da REST API yetkisi) gerekli.
 */

/** @param {string} target @returns {import('./index.js').ExportProvider} */
const pending = (target) => Object.freeze({ target, readiness: 'DOCS_PENDING', build: null });

export const logoProvider = pending('LOGO');
export const mikroProvider = pending('MIKRO');
