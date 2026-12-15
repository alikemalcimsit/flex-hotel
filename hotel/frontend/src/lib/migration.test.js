import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectDelimiter, migrationErrorText, missingMigrationFields, parseCsv, reportCounts, splitMigrationSheet, uploadBatches } from './migration.js';

describe('göç sihirbazı ekranı (modül 69)', () => {
  it('CSV: ayırıcı tespiti, tırnaklı hücre, hücre içi satır sonu, "" kaçışı, BOM', () => {
    assert.equal(detectDelimiter('a;b;c'), ';');
    assert.equal(detectDelimiter('a,b'), ',');
    assert.equal(detectDelimiter('a\tb'), '\t');
    assert.deepEqual(parseCsv('﻿Ad;Not\r\nAyşe;"evde; ""VIP""\nikinci satır"\nAli;\n'), [['Ad', 'Not'], ['Ayşe', 'evde; "VIP"\nikinci satır'], ['Ali', '']]);
    assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']], 'son satır sonu olmadan');
  });

  it('sayfa bölme: boş satırlar atlanır, boş dosya hata', () => {
    assert.deepEqual(splitMigrationSheet([['Ad'], ['Ayşe'], ['', null], ['Ali']]).rows, [['Ayşe'], ['Ali']]);
    assert.deepEqual(splitMigrationSheet([]).errors, ['Dosya boş.']);
  });

  it('yükleme partileri: 2000 satırlık, ilk parti eskileri siler, sıra korunur', () => {
    const rows = Array.from({ length: 4_500 }, (_, index) => [`R${index}`]);
    const batches = uploadBatches(rows, { sourceRef: 0 }, 'rez.csv');
    assert.deepEqual(batches.map((batch) => [batch.replace, batch.offset, batch.rows.length]), [[true, 0, 2000], [false, 2000, 2000], [false, 4000, 500]]);
    assert.equal(batches[2].rows[0].sourceRef, 'R4000');
  });

  it('zorunlu alan ve hata metni', () => {
    assert.deepEqual(missingMigrationFields('GUESTS', { sourceRef: 0, firstName: 1, lastName: null }), ['Soyad']);
    assert.equal(migrationErrorText('RESERVATIONS', { errors: [{ field: 'checkIn', message: 'geçersiz' }, { field: '', message: 'Yer yok' }] }), 'Giriş: geçersiz · Yer yok');
  });
});

describe('sorunlu satır çıktısı', () => {
  it('satır no dosyadaki satır (başlık + 1), sorun metni, yüklenen hücreler alan sırasıyla', async () => {
    const { problemSheet } = await import('./migration.js');
    const [header, row] = problemSheet('GUESTS', [{ rowIndex: 4, sourceRef: 'G5', data: { sourceRef: 'G5', firstName: 'Ali', email: 'bozuk' }, errors: [{ field: 'email', message: 'E-posta geçersiz' }] }]);
    assert.deepEqual(header.slice(0, 5), ['Satır', 'Sorun', 'Kaynak misafir no', 'Ad', 'Soyad']);
    assert.deepEqual(row.slice(0, 5), ['6', 'E-posta: E-posta geçersiz', 'G5', 'Ali', '']);
  });
});

describe('rapor sayıları', () => {
  it('raporda olmayan varlık (sonradan eklenen tür) atlanır; ekran çökmez', () => {
    const report = { counts: { CONTRACTS: { OK: 0, SKIP: 0, ERROR: 0, IMPORTED: 0 }, GUESTS: { OK: 3, SKIP: 1, ERROR: 0 }, RESERVATIONS: { OK: 2, SKIP: 0, ERROR: 1, IMPORTED: 4 } } };
    assert.deepEqual(reportCounts(report, ['CONTRACTS', 'GUESTS', 'RESERVATIONS', 'IN_HOUSE']), [
      { entity: 'GUESTS', ok: 3, skip: 1, error: 0, imported: 0 },
      { entity: 'RESERVATIONS', ok: 2, skip: 0, error: 1, imported: 4 },
    ], 'satırı olmayan tür (kontrat) yazılmaz; eski raporda aktarılmış sayısı 0');
    assert.deepEqual(reportCounts({}, ['GUESTS']), []);
  });
});
