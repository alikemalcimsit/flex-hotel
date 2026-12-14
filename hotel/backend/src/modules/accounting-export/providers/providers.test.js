import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACCOUNTING_EXPORT_READINESS } from '@hotelos/hotel-contracts';
import { csvCell, exportProvider, lineText, lucaRows, providerReadiness, trAmount, trDay } from './index.js';

/** ZIP'teki dosya adları: yerel başlıklar sırayla (sıkıştırılmış veri boyutu kadar atlanır). @param {Buffer} zip */
function lucaPartNames(zip) {
  const names = [];
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
    const nameLength = zip.readUInt16LE(at + 26);
    names.push(zip.subarray(at + 30, at + 30 + nameLength).toString('utf8'));
    at += 30 + nameLength + zip.readUInt16LE(at + 28) + zip.readUInt32LE(at + 18);
  }
  return names;
}

const sample = () => ({
  hotel: { name: 'Demo Otel', taxNumber: '1000000000' },
  currency: 'TRY',
  batch: { number: 'AKT-2026-00001', cutoff: '2026-11-30' },
  entries: [
    {
      number: 'YEV-2026-00005',
      date: '2026-11-24',
      description: 'Ön büro tahsilatı · 112; "Test" Misafir',
      reference: 'MKB-1',
      lines: [
        { code: '100.01', name: 'Kasa', debit: '4581.43', credit: '0.00', description: 'Nakit', cari: null },
        { code: '120.01.005', name: 'Alıcılar', debit: '0.00', credit: '4581.43', description: null, cari: { code: 'ACN-0003', name: 'Baltic Trips', taxNumber: '9876543210' } },
      ],
    },
  ],
});

describe('ortak biçimler', () => {
  it('Türkçe tutar ve gün', () => {
    assert.equal(trAmount('4581.43'), '4581,43');
    assert.equal(trAmount('0.00'), '0,00');
    assert.equal(trDay('2026-11-24'), '24.11.2026');
  });

  it('CSV hücresi: ayırıcı / tırnak kaçışı; Excel formül enjeksiyonu engellenir', () => {
    assert.equal(csvCell('a;b'), '"a;b"');
    assert.equal(csvCell('5" ekran'), '"5"" ekran"');
    assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
    assert.equal(csvCell('-5'), "'-5");
    assert.equal(csvCell(null), '');
  });

  it('satır açıklaması fişinkini tekrarlamaz', () => {
    assert.equal(lineText('Ön büro tahsilatı · Folyo tahsilatı · 312 · Nakit', 'Folyo tahsilatı · 312 · Nakit'), 'Ön büro tahsilatı · Folyo tahsilatı · 312 · Nakit');
    assert.equal(lineText('Günlük gelir', 'Oda geliri'), 'Günlük gelir · Oda geliri');
    assert.equal(lineText('Günlük gelir', null), 'Günlük gelir');
  });
});

describe('genel tablo (CSV)', () => {
  it('fiş başına satır; BOM, noktalı virgül, Türkçe tutar; cari ve VKN satırda', async () => {
    const file = await exportProvider('GENERIC_CSV').build(sample());
    assert.equal(file.extension, 'csv');
    const text = file.body.toString('utf8');
    assert.ok(text.startsWith('﻿'), 'Excel Türkçe karakteri doğru açsın');
    const lines = text.slice(1).trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[0], 'Fiş No;Tarih;Fiş Açıklaması;Belge No;Sıra;Hesap Kodu;Hesap Adı;Borç;Alacak;Satır Açıklaması;Cari Kodu;Cari Adı;VKN / TCKN');
    assert.equal(lines[1], 'YEV-2026-00005;24.11.2026;"Ön büro tahsilatı · 112; ""Test"" Misafir";MKB-1;1;100.01;Kasa;4581,43;0,00;Nakit;;;');
    assert.ok(lines[2].endsWith(';2;120.01.005;Alıcılar;0,00;4581,43;;ACN-0003;Baltic Trips;9876543210'), lines[2]);
  });
});

describe('Luca (Excel)', () => {
  const many = (count) => ({
    ...sample(),
    entries: Array.from({ length: count }, (_, index) => ({ ...sample().entries[0], number: `YEV-2026-${String(index + 1).padStart(5, '0')}` })),
  });

  it('en çok 50 fiş bir dosyada; fazlası ayrı parça (zip)', async () => {
    const single = await exportProvider('LUCA').build(many(50));
    assert.equal(single.extension, 'xlsx');
    const parted = await exportProvider('LUCA').build(many(51));
    assert.equal(parted.extension, 'zip');
    const names = lucaPartNames(parted.body);
    assert.deepEqual(names, ['AKT-2026-00001-1.xlsx', 'AKT-2026-00001-2.xlsx']);
  });

  it('satırlar: fiş no (sayısal kısım), gün, hesap kodu, açıklama, borç, alacak (sayı)', () => {
    assert.deepEqual(lucaRows(sample().entries)[1], [5, '2026-11-24', '100.01', 'Ön büro tahsilatı · 112; "Test" Misafir · Nakit', 4581.43, 0]);
  });
});

describe('Netsis (Netsis Transfer şablonuyla)', () => {
  it('satır başına borç / alacak işareti ve tutar; fiş türü mahsup', async () => {
    const file = await exportProvider('NETSIS').build(sample());
    const lines = file.body.toString('utf8').slice(1).trim().split('\r\n');
    assert.equal(lines[0], 'Fiş Tarihi;Fiş No;Fiş Türü;Hesap Kodu;Açıklama;Belge No;Belge Tarihi;B/A;Tutar;Borç;Alacak;VKN / TCKN');
    assert.ok(lines[2].endsWith(';120.01.005;"Ön büro tahsilatı · 112; ""Test"" Misafir";MKB-1;24.11.2026;A;4581,43;0,00;4581,43;9876543210'), lines[2]);
  });
});

describe('hazırlık', () => {
  it('sözleşmedeki hazırlık listesiyle adaptörler tutar; doküman bekleyen hedef dosya üretmez', () => {
    assert.deepEqual(providerReadiness(), ACCOUNTING_EXPORT_READINESS);
    assert.equal(exportProvider('LOGO').build, null);
    assert.equal(exportProvider('MIKRO').build, null);
  });
});
