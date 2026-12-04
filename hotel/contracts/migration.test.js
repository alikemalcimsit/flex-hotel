import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MIGRATION_FIELDS,
  migrationMappingSaveSchema,
  migrationRowsUploadSchema,
  parseMigrationRow,
  reconcile,
  suggestMigrationColumns,
  suggestMigrationTarget,
} from './index.js';

describe('göç sihirbazı (modül 69)', () => {
  it('dosya başlıklarından sütun önerisi; her başlık bir alana', () => {
    const mapping = suggestMigrationColumns('RESERVATIONS', ['Rez No', 'Adı', 'Soyadı', 'Oda Tipi', 'Konsept', 'Giriş Tarihi', 'Çıkış Tarihi', 'Pax', 'Tutar', 'Acenta']);
    assert.deepEqual(
      [mapping.sourceRef, mapping.firstName, mapping.lastName, mapping.roomType, mapping.board, mapping.checkIn, mapping.checkOut, mapping.adults, mapping.total, mapping.agency, mapping.children],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null],
    );
    assert.ok(MIGRATION_FIELDS.GUESTS.some((field) => field.key === 'sourceRef' && field.required));
  });

  it('rezervasyon satırı: tarih, tutar, kod biçimleri; hatalar alan alan', () => {
    const { data, errors } = parseMigrationRow('RESERVATIONS', {
      sourceRef: 'R-1001', firstName: 'Anna', lastName: 'Schmidt', roomType: 'dbl std', board: 'bb', checkIn: '01.06.2027', checkOut: '05.06.2027', adults: '2', total: '12.500,00', agency: ' TUI ',
    });
    assert.deepEqual(errors, []);
    assert.deepEqual([data.roomType, data.board, data.checkIn, data.checkOut, data.adults, data.children, data.total, data.agency], ['DBL_STD', 'BB', '2027-06-01', '2027-06-05', 2, 0, '12500.00', 'TUI']);

    const bad = parseMigrationRow('RESERVATIONS', { sourceRef: '', firstName: 'A', lastName: 'B', roomType: 'X', board: 'BB', checkIn: '05.06.2027', checkOut: '01.06.2027', adults: '', total: 'abc' });
    assert.deepEqual(bad.errors.map((error) => error.field).sort(), ['adults', 'checkOut', 'sourceRef', 'total']);
    assert.equal(bad.data, null);
  });

  it('misafir satırı: misafir yüklemesinin kuralları + kaynak no', () => {
    const ok = parseMigrationRow('GUESTS', { sourceRef: 'G-7', firstName: 'Ali', lastName: 'Veli', email: 'ali@ornek.com', nationality: 'tr' });
    assert.deepEqual([ok.errors, ok.data.sourceRef, ok.data.nationality], [[], 'G-7', 'TR']);
    const bad = parseMigrationRow('GUESTS', { firstName: 'Ali', lastName: '', email: 'bozuk' });
    assert.deepEqual(bad.errors.map((error) => error.field).sort(), ['email', 'lastName', 'sourceRef']);
  });

  it('kod eşleşme önerisi: oda tipi / acente kod ya da adla, pansiyon kod ya da adla', () => {
    const roomTypes = [{ id: 'rt-1', code: 'STD', name: 'Standart Oda' }, { id: 'rt-2', code: 'DLX', name: 'Deluxe' }];
    assert.equal(suggestMigrationTarget('ROOM_TYPE', 'std', roomTypes), 'rt-1');
    assert.equal(suggestMigrationTarget('ROOM_TYPE', 'DELUXE', roomTypes), 'rt-2');
    assert.equal(suggestMigrationTarget('ROOM_TYPE', 'SUIT', roomTypes), null);
    assert.equal(suggestMigrationTarget('BOARD', 'Yarım pansiyon'), 'HB');
    assert.equal(suggestMigrationTarget('BOARD', 'ai'), 'AI');
    assert.equal(suggestMigrationTarget('BOARD', 'YARIM_PANSIYON'), 'HB', 'büyük harfe çevrilmiş Türkçe ad');
    assert.equal(suggestMigrationTarget('BOARD', 'ODA_KAHVALTI'), 'BB');
    assert.equal(suggestMigrationTarget('BOARD', 'HER_SEY_DAHIL'), 'AI');
    assert.equal(suggestMigrationTarget('AGENCY', 'tui', [{ id: 'ag-1', code: null, name: 'TUI' }]), 'ag-1');
    assert.equal(suggestMigrationTarget('AGENCY', 'ISTANBUL TUR', [{ id: 'ag-2', code: null, name: 'İstanbul Tur' }]), 'ag-2');
    assert.equal(suggestMigrationTarget('ROOM_TYPE', 'çift kişilik', [{ id: 'rt-3', code: 'DBL', name: 'Çift Kişilik' }]), 'rt-3');
  });

  it('mutabakat kuruşu kuruşuna; fark varsa dengesiz', () => {
    assert.deepEqual(reconcile({ count: 3, nights: 9, total: '1500.10' }, { count: 3, nights: 9, total: '1500.10' }), { diff: { count: 0, nights: 0, totalMinor: 0 }, balanced: true });
    assert.equal(reconcile({ count: 3, nights: 9, total: '1500.10' }, { count: 3, nights: 9, total: '1500.09' }).balanced, false);
    assert.equal(reconcile({ count: 3, nights: 9, total: '0.1' }, { count: 3, nights: 9, total: '0.10' }).balanced, true, 'kayan nokta farkı yok');
  });

  it('istek şemaları: parti sınırı, eşleme', () => {
    assert.equal(migrationRowsUploadSchema.safeParse({ offset: 0, rows: [] }).success, false);
    assert.equal(migrationRowsUploadSchema.parse({ offset: 0, rows: [{ a: '1' }] }).replace, false);
    assert.equal(migrationMappingSaveSchema.safeParse({ mappings: [{ domain: 'AGENCY', sourceCode: 'TUI', target: null }] }).success, true);
  });
});
