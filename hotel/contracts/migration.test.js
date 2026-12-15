import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  newAgencyCard,
  MIGRATION_ENTITIES,
  MIGRATION_FIELDS,
  MIGRATION_LEGACY_ENTITY_ORDER,
  inHouseRemaining,
  migrationContractProblems,
  migrationMappingSaveSchema,
  migrationRowsUploadSchema,
  overlappingContracts,
  parseMigrationRow,
  reconcile,
  reservationChanges,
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

  it('içerideki konaklama: rezervasyon alanları + oda no + eksi olabilen açık bakiye', () => {
    const base = { sourceRef: 'H1', firstName: 'Anna', lastName: 'Schmidt', roomType: 'std', board: 'BB', checkIn: '01.12.2026', checkOut: '06.12.2026', adults: '2', total: '5.000,00', roomNumber: ' 101 ' };
    assert.deepEqual([parseMigrationRow('IN_HOUSE', { ...base, balance: '-1.250,50' }).data.balance, parseMigrationRow('IN_HOUSE', { ...base, balance: '0' }).data.roomNumber], ['-1250.50', '101']);
    assert.equal(parseMigrationRow('IN_HOUSE', { ...base, balance: '-0' }).data.balance, '0');
    assert.deepEqual(parseMigrationRow('IN_HOUSE', { ...base, balance: 'yok', roomNumber: '' }).errors.map((error) => error.field).sort(), ['balance', 'roomNumber']);
    assert.deepEqual(MIGRATION_FIELDS.IN_HOUSE.filter((field) => field.required).map((field) => field.key), ['sourceRef', 'firstName', 'lastName', 'roomNumber', 'balance', 'roomType', 'board', 'checkIn', 'checkOut', 'adults', 'total']);
  });

  it('kalan geceler ve tutar payı: kuruş kaybı yok; içeride değilse null', () => {
    assert.deepEqual(inHouseRemaining({ checkIn: '2026-12-01', checkOut: '2026-12-04', total: '1000' }, '2026-12-02'), { checkIn: '2026-12-02', nights: 2, totalNights: 3, amount: '666.67' });
    assert.equal(inHouseRemaining({ checkIn: '2026-12-04', checkOut: '2026-12-06', total: '900.10' }, '2026-12-04').amount, '900.10', 'bugün giren: tutarın tamamı');
    assert.equal(inHouseRemaining({ checkIn: '2026-12-05', checkOut: '2026-12-06', total: '100' }, '2026-12-04'), null, 'giriş gelecekte');
    assert.equal(inHouseRemaining({ checkIn: '2026-12-01', checkOut: '2026-12-04', total: '100' }, '2026-12-04'), null, 'bugün çıkıyor');
  });

  it('acente cari bakiyesi: ad / kod, işaretli bakiye, vade', () => {
    assert.deepEqual(parseMigrationRow('AGENCY_BALANCES', { sourceRef: ' TUI ', balance: '-12.500,00', dueDate: '31.01.2027' }).data, { sourceRef: 'TUI', balance: '-12500.00', dueDate: '2027-01-31', currency: null });
    assert.deepEqual(parseMigrationRow('AGENCY_BALANCES', { sourceRef: '', balance: 'x' }).errors.map((error) => error.field).sort(), ['balance', 'sourceRef']);
  });

  it('çek / senet: tür ve yön Türkçe ya da İngilizce, çekte banka, verilen çekte ödeme hesabı zorunlu', () => {
    const row = { sourceRef: 'A-1', kind: 'Çek', direction: 'Alınan', account: 'TUI', amount: '5.000,00', dueDate: '15.02.2027', bankName: 'Ziraat' };
    assert.deepEqual(parseMigrationRow('INSTRUMENTS', row).data, { sourceRef: 'A-1', kind: 'CHEQUE', direction: 'RECEIVED', account: 'TUI', amount: '5000.00', dueDate: '2027-02-15', bankName: 'Ziraat', branch: null, drawer: null, treasury: null, currency: null });
    assert.deepEqual([parseMigrationRow('INSTRUMENTS', { ...row, kind: 'SENET', bankName: '' }).data.kind, parseMigrationRow('INSTRUMENTS', { ...row, direction: 'issued', treasury: 'Ziraat TL' }).data.direction], ['NOTE', 'ISSUED']);
    assert.deepEqual(parseMigrationRow('INSTRUMENTS', { ...row, kind: 'Kart', direction: 'x', bankName: '' }).errors.map((error) => error.field).sort(), ['direction', 'kind']);
    assert.deepEqual(parseMigrationRow('INSTRUMENTS', { ...row, bankName: '' }).errors.map((error) => error.field), ['bankName']);
    assert.deepEqual(parseMigrationRow('INSTRUMENTS', { ...row, direction: 'Verilen' }).errors.map((error) => error.field), ['treasury']);
  });

  it('para birimi: eski sistem yazımları ISO koduna, boşsa null, tanınmayan hata', () => {
    const base = { sourceRef: 'R1', firstName: 'A', lastName: 'B', roomType: 'STD', board: 'BB', checkIn: '01.06.2027', checkOut: '02.06.2027', adults: '2', total: '100' };
    assert.deepEqual(['tl', 'Euro', '€', 'usd', ''].map((currency) => parseMigrationRow('RESERVATIONS', { ...base, currency }).data.currency), ['TRY', 'EUR', 'EUR', 'USD', null]);
    assert.deepEqual(parseMigrationRow('RESERVATIONS', { ...base, currency: 'Türk lirası' }).errors.map((error) => error.field), ['currency']);
  });

  it('kontrat satırı: başlık + fiyat satırı; dönem ve fiyat denetimi', () => {
    const row = { sourceRef: ' K-2027 ', agency: 'TUI', startDate: '01.04.2027', endDate: '31.10.2027', roomType: 'dbl std', board: 'hb', rateStart: '01.04.2027', rateEnd: '30.06.2027', price: '2.450,00', currency: 'EUR' };
    assert.deepEqual(parseMigrationRow('CONTRACTS', row).data, { sourceRef: 'K-2027', agency: 'TUI', name: null, startDate: '2027-04-01', endDate: '2027-10-31', roomType: 'DBL_STD', board: 'HB', rateStart: '2027-04-01', rateEnd: '2027-06-30', price: '2450.00', currency: 'EUR' });
    const bad = parseMigrationRow('CONTRACTS', { ...row, endDate: '01.03.2027', rateEnd: '01.03.2027', price: '0' });
    assert.deepEqual(bad.errors.map((error) => error.field).sort(), ['endDate', 'price', 'rateEnd']);
    assert.deepEqual(parseMigrationRow('CONTRACTS', { ...row, endDate: '31.12.2030' }).errors.map((error) => error.field), ['endDate'], 'dönem sınırı (kontrat ekranıyla aynı)');
    assert.deepEqual(suggestMigrationColumns('CONTRACTS', ['Kontrat No', 'Acenta', 'Kontrat Başlangıç', 'Kontrat Bitiş', 'Oda Tipi', 'Pansiyon', 'Başlangıç', 'Bitiş', 'Fiyat', 'Döviz']), {
      sourceRef: 0, agency: 1, name: null, startDate: 2, endDate: 3, roomType: 4, board: 5, rateStart: 6, rateEnd: 7, price: 8, currency: 9,
    });
  });

  it('kontrat bütünlüğü: başlık her satırda aynı, fiyat dönemi kontratın içinde, aynı oda tipi + pansiyonda çakışma yok', () => {
    const head = { agency: 'TUI', name: null, startDate: '2027-04-01', endDate: '2027-10-31', currency: null };
    const line = (key, patch, roomTypeId = 'rt-1', boardType = 'HB') => ({ key, data: { ...head, rateStart: '2027-04-01', rateEnd: '2027-06-30', ...patch }, roomTypeId, boardType });
    assert.deepEqual(migrationContractProblems([line('a', {}), line('b', { rateStart: '2027-07-01', rateEnd: '2027-10-31' }), line('c', {}, 'rt-2')]), []);
    assert.deepEqual(
      migrationContractProblems([line('a', {}), line('b', { rateStart: '2027-06-15', rateEnd: '2027-07-15' }), line('c', { endDate: '2027-09-30', rateStart: '2027-08-01', rateEnd: '2027-11-15' })]).map((problem) => `${problem.key}.${problem.field}`).sort(),
      ['b.rateStart', 'c.endDate', 'c.rateEnd'],
      'farklı bitiş; dönem dışına taşan; çakışan dönem',
    );
    assert.match(migrationContractProblems([line('a', {}), line('b', { agency: 'Jet' })])[0].message, /farklı acente \(ilk satırda: TUI\)/);
    assert.equal(migrationContractProblems([line('a', {}), line('b', {}, 'rt-1', 'HB')])[0].key, 'b', 'iki kaynak kodu aynı oda tipine eşlenince çakışma görünür');
  });

  it('kontrat çakışması: aynı acentede kesişen dönemler (iki yön), başka acente serbest', () => {
    const result = overlappingContracts([
      { ref: 'K1', agencyId: 'a', startDate: '2027-04-01', endDate: '2027-06-30' },
      { ref: 'K2', agencyId: 'a', startDate: '2027-06-30', endDate: '2027-09-30' },
      { ref: 'K3', agencyId: 'a', startDate: '2027-10-01', endDate: '2027-10-31' },
      { ref: 'K4', agencyId: 'b', startDate: '2027-04-01', endDate: '2027-10-31' },
    ]);
    assert.deepEqual([...result.entries()].sort(), [['K1', 'K2'], ['K2', 'K1']]);
  });

  it('delta: aktarılmış rezervasyonun kaynakta değişen alanları okunur', () => {
    const target = { checkIn: '2027-05-10', checkOut: '2027-05-13', roomTypeId: 'rt-1', boardType: 'BB', adults: 2, children: 0, total: '6000.00' };
    assert.deepEqual(reservationChanges({ ...target, total: '6000' }, target), []);
    assert.deepEqual(reservationChanges({ ...target, checkIn: '2027-05-12', adults: 3, total: '6500.5' }, target), ['giriş 10.05.2027 → 12.05.2027', 'kişi 2+0 → 3+0', 'tutar 6000.00 → 6500.50']);
    assert.deepEqual(reservationChanges({ ...target, roomTypeId: null, boardType: 'HB' }, target), ['pansiyon BB → HB'], 'eşlenmemiş oda tipi karşılaştırılmaz');
  });

  it('varlık sırası: kontratlar başta; eski imleç sırası ayrı tutulur', () => {
    assert.equal(MIGRATION_ENTITIES[0], 'CONTRACTS');
    assert.deepEqual(MIGRATION_LEGACY_ENTITY_ORDER, MIGRATION_ENTITIES.slice(1));
  });

  it('yeni acente kartı: kod acente kuralına uyar, ad kaynaktaki yazım', () => {
    assert.deepEqual(newAgencyCard('Yeni Tur A.Ş.'), { code: 'YENI-TUR-A-S', name: 'Yeni Tur A.Ş.' });
    assert.deepEqual(newAgencyCard('  İstanbul   Gezi  '), { code: 'ISTANBUL-GEZI', name: 'İstanbul   Gezi' });
    assert.deepEqual(newAgencyCard('X'), { code: 'AC-X', name: 'Acente AC-X' });
    assert.deepEqual(newAgencyCard('Çok Uzun Adlı Turizm Seyahat Acentesi'), { code: 'COK-UZUN-ADLI-TURIZM', name: 'Çok Uzun Adlı Turizm Seyahat Acentesi' });
    assert.equal(newAgencyCard('Tur ve Seyahat Ltd').code.endsWith('-'), false);
    assert.match(newAgencyCard('***').code, /^AC-/);
  });
});
