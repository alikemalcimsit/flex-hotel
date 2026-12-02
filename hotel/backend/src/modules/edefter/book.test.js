import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { buildMonthlyBook, beratFor, coverageOf, numberEntries } from './book.js';
import { checkEntity, checkEntries, checkPeriod, checkReport } from './checks.js';
import { testGibCounterSeal, testSeal } from './test-seal.js';
import { createZip } from './zip.js';

/**
 * e-Defter üreticileri (modül 49): GİB örnek dosyalarının yapısı (öğe sırası, bağlam, numaralar), Schematron karşılığı
 * kurallar, aylar arası müteselsil numara, parçalara bölme, test mührü ve GİB şemasıyla (xmllint, varsa) doğrulama.
 */

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema');
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;

/** @type {import('./xbrl.js').BookEntity} */
const ENTITY = Object.freeze({
  taxNumber: '1234567808',
  title: 'Deniz Turizm Otelcilik Anonim Şirketi',
  phone: '02421234567',
  fax: null,
  email: 'muhasebe@denizotel.com.tr',
  website: 'www.denizotel.com.tr',
  buildingNumber: '12',
  street: 'Konyaaltı Caddesi',
  street2: 'Liman Mahallesi',
  city: 'Antalya',
  postalCode: '07070',
  country: 'Türkiye',
  naceCode: '55.10.02',
  creatorName: 'Ayşe Muhasebe',
  sourceApplication: 'HotelOS e-Defter##1.0',
  accountants: [{ name: 'SMMM Ali Can', engagement: 'SMMM sözleşmesi, 2026-01-01, M10120', city: 'Antalya', country: 'Türkiye', phone: '02420000000', email: 'alican@smmm.com.tr' }],
});

const C = (text) => BigInt(Math.round(Number(text) * 100));
const line = (code, name, mainName, debit, credit, description = null) => ({
  code,
  name,
  mainCode: code.split('.')[0],
  mainName,
  debitCents: C(debit),
  creditCents: C(credit),
  description,
});

/** Nisan 2026: devir yok, üç gün: nakit tahsilat, gün kapanışı geliri (KDV ayrımlı), fatura belgeli tedarikçi alımı. */
function aprilEntries() {
  return [
    {
      number: 'YEV-2026-00412',
      date: '2026-04-01',
      description: 'Ön büro nakit tahsilatı',
      enteredBy: 'HotelOS otomatik fiş',
      document: null,
      lines: [line('100.01', 'Ön büro kasası', 'KASA', '1100.00', '0'), line('120.01', 'Misafir ve adisyon alacakları', 'ALICILAR', '0', '1100.00')],
    },
    {
      number: 'YEV-2026-00413',
      date: '2026-04-01',
      description: 'Günlük gelir 2026-04-01',
      enteredBy: 'HotelOS otomatik fiş',
      document: null,
      lines: [
        line('120.01', 'Misafir ve adisyon alacakları', 'ALICILAR', '1100.00', '0'),
        line('600.01', 'Oda geliri', 'YURT İÇİ SATIŞLAR', '0', '1000.00'),
        line('391.01', 'Hesaplanan KDV %10', 'HESAPLANAN KDV', '0', '100.00'),
      ],
    },
    {
      number: 'YEV-2026-00431',
      date: '2026-04-15',
      description: 'Mal kabul — Akdeniz Gıda',
      enteredBy: 'Ayşe Muhasebe',
      document: { type: 'invoice', description: null, number: 'AKD2026000000123', date: '2026-04-14' },
      lines: [line('150', 'İLK MADDE VE MALZEME', 'İLK MADDE VE MALZEME', '500.00', '0'), line('191', 'İNDİRİLECEK KDV', 'İNDİRİLECEK KDV', '50.00', '0'), line('320', 'SATICILAR', 'SATICILAR', '0', '550.00')],
    },
    {
      number: 'YEV-2026-00440',
      date: '2026-04-30',
      description: 'Banka masrafı',
      enteredBy: 'Ayşe Muhasebe',
      document: { type: 'other', description: 'Banka dekontu', number: 'DK-778', date: '2026-04-30' },
      lines: [line('780', 'FİNANSMAN GİDERLERİ', 'FİNANSMAN GİDERLERİ', '25.50', '0'), line('102.01', 'Ziraat TL', 'BANKALAR', '0', '25.50')],
    },
  ];
}

const counters = (overrides = {}) => ({ entry: 0, line: 0, documentSequence: 0, reportSequence: 0, ...overrides });
let uuidCounter = 0;
const uuid = () => `00000000-0000-4000-8000-${String((uuidCounter += 1)).padStart(12, '0')}`;
const april = (options = {}) => buildMonthlyBook({ entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', entries: aprilEntries(), counters: counters(), uuid, ...options });
const all = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'g'))].map((match) => match[1]);

/** xmllint ile GİB şemasına karşı doğrular (çevrimdışı katalog). @param {string} xml @param {string} fileName */
function validateXsd(xml, fileName) {
  const directory = mkdtempSync(path.join(tmpdir(), 'edefter-'));
  try {
    const file = path.join(directory, fileName);
    writeFileSync(file, xml);
    const result = spawnSync('xmllint', ['--nonet', '--noout', '--schema', path.join(SCHEMA_DIR, 'edefter.xsd'), file], { env: { ...process.env, XML_CATALOG_FILES: path.join(SCHEMA_DIR, 'catalog.xml') }, encoding: 'utf8' });
    const errors = result.stderr.split('\n').filter((row) => row && !/warning|validates/.test(row));
    return { ok: result.status === 0, errors };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('e-Defter yevmiye (Y)', () => {
  const book = april();
  const y = book.parts[0].xml.Y;

  it('tek parça, ayın tamamı, dosya kimliği YEV + dönem + sıra', () => {
    assert.equal(book.parts.length, 1);
    assert.deepEqual([book.parts[0].part, book.parts[0].start, book.parts[0].end], ['000000', '2026-04-01', '2026-04-30']);
    assert.deepEqual(all(y, 'gl-cor:uniqueID'), ['YEV202604000001']);
    assert.deepEqual(all(y, 'gl-cor:entriesType'), ['journal']);
    assert.match(y, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<\?xml-stylesheet type="text\/xsl" href="yevmiye.xslt"\?>\n<edefter:defter /);
    assert.match(y, /<xbrli:context id="journal_context"><xbrli:entity><xbrli:identifier scheme="http:\/\/www.gib.gov.tr">1234567808<\/xbrli:identifier><\/xbrli:entity><xbrli:period><xbrli:instant>2026-05-04</);
  });

  it('documentInfo ve entityInformation öğe sırası GİB örneğindeki gibi', () => {
    const info = y.slice(y.indexOf('<gl-cor:documentInfo>'), y.indexOf('</gl-cor:documentInfo>'));
    const order = [...info.matchAll(/<(gl-(?:cor|bus):\w+) /g)].map((match) => match[1]);
    assert.deepEqual(order, ['gl-cor:entriesType', 'gl-cor:uniqueID', 'gl-cor:language', 'gl-cor:creationDate', 'gl-bus:creator', 'gl-cor:entriesComment', 'gl-cor:periodCoveredStart', 'gl-cor:periodCoveredEnd', 'gl-bus:sourceApplication']);
    assert.match(y, /<gl-bus:organizationIdentifier contextRef="journal_context">Deniz Turizm Otelcilik Anonim Şirketi<\/gl-bus:organizationIdentifier><gl-bus:organizationDescription contextRef="journal_context">Kurum Unvanı</);
    assert.deepEqual([all(y, 'gl-bus:fiscalYearStart')[0], all(y, 'gl-bus:fiscalYearEnd')[0]], ['2026-01-01', '2026-12-31']);
    assert.deepEqual(all(y, 'gl-bus:businessDescription'), ['55.10.02']);
  });

  it('madde no, satır no, fiş no ve belge referansı', () => {
    assert.deepEqual(all(y, 'gl-cor:entryNumberCounter'), ['1', '2', '3', '4']);
    assert.deepEqual(all(y, 'gl-cor:lineNumber'), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    assert.deepEqual(all(y, 'gl-cor:lineNumberCounter'), ['1', '1', '2', '2', '2', '3', '3', '3', '4', '4']);
    assert.deepEqual(all(y, 'gl-cor:entryNumber'), ['YEV-2026-00412', 'YEV-2026-00413', 'YEV-2026-00431', 'YEV-2026-00440']);
    assert.equal(all(y, 'gl-cor:documentReference').filter((value) => value === 'YEV-2026-00413').length, 3);
  });

  it('satır: ana / alt hesap, tutar, borç-alacak kodu, belge bilgisi (fatura, diğer + açıklama)', () => {
    assert.match(y, /<gl-cor:accountMainID contextRef="journal_context">100<\/gl-cor:accountMainID><gl-cor:accountMainDescription contextRef="journal_context">KASA<\/gl-cor:accountMainDescription><gl-cor:accountSub><gl-cor:accountSubDescription contextRef="journal_context">Ön büro kasası<\/gl-cor:accountSubDescription><gl-cor:accountSubID contextRef="journal_context">100.01</);
    assert.match(y, /<gl-cor:accountMainID contextRef="journal_context">320<\/gl-cor:accountMainID><gl-cor:accountMainDescription contextRef="journal_context">SATICILAR<\/gl-cor:accountMainDescription><\/gl-cor:account>/, 'alt hesabı olmayan hesapta accountSub yok');
    assert.match(y, /<gl-cor:amount contextRef="journal_context" decimals="INF" unitRef="try">1100.00<\/gl-cor:amount><gl-cor:debitCreditCode contextRef="journal_context">D</);
    assert.match(y, /<gl-cor:documentType contextRef="journal_context">invoice<\/gl-cor:documentType><gl-cor:documentNumber contextRef="journal_context">AKD2026000000123<\/gl-cor:documentNumber><gl-cor:documentReference contextRef="journal_context">YEV-2026-00431<\/gl-cor:documentReference><gl-cor:documentDate contextRef="journal_context">2026-04-14</);
    assert.match(y, /<gl-cor:documentType contextRef="journal_context">other<\/gl-cor:documentType><gl-cor:documentTypeDescription contextRef="journal_context">Banka dekontu</);
    assert.deepEqual(all(y, 'gl-bus:totalDebit'), ['1100.00', '1100.00', '550.00', '25.50']);
  });
});

describe('e-Defter büyük defter (K)', () => {
  const k = april().parts[0].xml.K;

  it('her yaprak hesap bir başlık, ana hesap koduna göre sıralı', () => {
    const headers = k.split('<gl-cor:entryHeader>').slice(1);
    const accounts = headers.map((header) => all(header, 'gl-cor:accountSubID')[0] ?? all(header, 'gl-cor:accountMainID')[0]);
    assert.deepEqual(accounts, ['100.01', '102.01', '120.01', '150', '191', '320', '391.01', '600.01', '780']);
    assert.deepEqual(all(k, 'gl-cor:uniqueID'), ['KEB202604000001']);
    assert.deepEqual(all(k, 'gl-cor:entriesType'), ['ledger']);
  });

  it('toplam: borç − alacak farkı pozitif tarafta (Büyük Defter Kılavuzu 2.1.1.3); satırlar yevmiye numaralarıyla', () => {
    const header = k.split('<gl-cor:entryHeader>').find((part) => part.includes('>120.01<'));
    assert.deepEqual([all(header, 'gl-bus:totalDebit')[0], all(header, 'gl-bus:totalCredit')[0]], ['0.00', '0.00']);
    assert.deepEqual(all(header, 'gl-cor:lineNumber'), ['2', '3']);
    assert.deepEqual(all(header, 'gl-cor:lineNumberCounter'), ['1', '2']);
    const bank = k.split('<gl-cor:entryHeader>').find((part) => part.includes('>102.01<'));
    assert.deepEqual([all(bank, 'gl-bus:totalDebit')[0], all(bank, 'gl-bus:totalCredit')[0]], ['0.00', '25.50']);
  });
});

describe('e-Defter beratı ve defter raporu', () => {
  const book = april();
  const part = book.parts[0];

  it('YB: madde sayısı, UUID, defter boyutu (MB) ve 10 satırlık vergi detayı', () => {
    const yb = part.xml.YB;
    assert.match(yb, /<xbrli:segment><gl-bus:numberOfEntries contextRef="journal_context" unitRef="countable">4<\/gl-bus:numberOfEntries><gl-cor:uniqueID contextRef="journal_context">[0-9a-f-]{36}<\/gl-cor:uniqueID><gl-bus:measurableQuantity contextRef="journal_context" unitRef="countable">0.02</);
    assert.deepEqual(all(yb, 'gl-cor:accountMainID'), ['391', '391', '191', '191', '600', '600', '601', '601', '602', '602']);
    assert.deepEqual(all(yb, 'gl-cor:amount'), ['0.00', '100.00', '50.00', '0.00', '0.00', '1000.00', '0.00', '0.00', '0.00', '0.00']);
    assert.deepEqual(all(yb, 'gl-cor:lineNumber'), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    assert.ok(all(yb, 'gl-cor:xbrlInclude').every((value) => value === 'period_change'));
    assert.ok(!yb.includes('<gl-cor:entryNumberCounter'), 'beratta yevmiye maddesi yok');
    assert.deepEqual(all(yb, 'gl-cor:uniqueID').slice(1), ['YEV202604000001'], 'documentInfo defterinkiyle aynı');
  });

  it('KB: madde sayısı yok, kebir kimliği', () => {
    assert.ok(!part.xml.KB.includes('numberOfEntries'));
    assert.deepEqual(all(part.xml.KB, 'gl-cor:uniqueID').slice(1), ['KEB202604000001']);
  });

  it('DR: her ana hesap için borç ve alacak toplamı ve işlem sayısı', () => {
    const dr = book.report.xml;
    assert.match(dr, /href="defterraporu.xslt"/);
    assert.deepEqual(all(dr, 'gl-cor:entriesType'), ['trialbalance']);
    assert.deepEqual(all(dr, 'gl-cor:uniqueID').slice(1), ['EDR202604000001']);
    assert.deepEqual(all(dr, 'gl-cor:accountMainID'), ['100', '100', '102', '102', '120', '120', '150', '150', '191', '191', '320', '320', '391', '391', '600', '600', '780', '780']);
    const amounts = all(dr, 'gl-cor:amount');
    const counts = all(dr, 'gl-cor:documentApplyToNumber');
    assert.deepEqual([amounts[4], amounts[5], counts[4], counts[5]], ['1100.00', '1100.00', '1', '1'], '120: borç 1100 (1 işlem), alacak 1100 (1 işlem)');
    assert.match(dr, /<xbrli:context id="now">/);
  });
});

describe('e-Defter numaralar ve parçalar', () => {
  it('aylar arası: madde, satır, belge ve rapor sırası önceki aydan devam eder', () => {
    const first = april();
    const may = buildMonthlyBook({ entity: ENTITY, period: '2026-05', creationDate: '2026-06-02', entries: aprilEntries().map((entry) => ({ ...entry, date: entry.date.replace('2026-04', '2026-05') })), counters: first.counters, uuid });
    assert.deepEqual(first.counters, { entry: 4, line: 10, documentSequence: 1, reportSequence: 1 });
    assert.deepEqual(all(may.parts[0].xml.Y, 'gl-cor:entryNumberCounter'), ['5', '6', '7', '8']);
    assert.equal(all(may.parts[0].xml.Y, 'gl-cor:lineNumber')[0], '11');
    assert.equal(all(may.parts[0].xml.Y, 'gl-cor:uniqueID')[0], 'YEV202605000002');
    assert.equal(all(may.report.xml, 'gl-cor:uniqueID')[1], 'EDR202605000002');
    assert.deepEqual(may.counters, { entry: 8, line: 20, documentSequence: 2, reportSequence: 2 });
  });

  it('bölme: fiş bölünmez, parçalar 000001den, günler arasında boşluk yok, ilk / son parça ayın başı / sonu', () => {
    const entries = Array.from({ length: 30 }, (_, index) => ({ ...aprilEntries()[2], number: `YEV-2026-${String(index + 1).padStart(5, '0')}`, date: `2026-04-${String(2 + Math.floor(index / 2)).padStart(2, '0')}` }));
    const book = buildMonthlyBook({ entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', entries, counters: counters(), uuid, maxPartBytes: 64 * 1024 + 30_000 });
    assert.ok(book.parts.length > 1, `${book.parts.length} parça`);
    assert.deepEqual(book.parts.map((part) => part.part).slice(0, 2), ['000001', '000002']);
    assert.equal(book.parts[0].start, '2026-04-01');
    assert.equal(book.parts.at(-1).end, '2026-04-30');
    for (let index = 1; index < book.parts.length; index += 1) {
      const previous = book.parts[index - 1];
      const next = book.parts[index];
      assert.equal(next.entryFrom, previous.entryTo + 1);
      assert.equal(next.lineFrom, previous.lineTo + 1);
      const gap = (Date.parse(next.start) - Date.parse(previous.end)) / 86_400_000;
      assert.ok(gap === 0 || gap === 1, `${previous.end} → ${next.start}`);
      assert.equal(all(next.xml.Y, 'gl-cor:uniqueID')[0], `YEV202604${String(index + 1).padStart(6, '0')}`);
    }
    assert.equal(book.parts.reduce((sum, part) => sum + part.entryCount, 0), 30);
    assert.equal(book.counters.documentSequence, book.parts.length);
  });

  it('kapsam: Teknik Kılavuz örneği (Şubat, 5 parça)', () => {
    const days = [['02-02', '02-10'], ['02-10', '02-15'], ['02-17', '02-21'], ['02-22', '02-25'], ['02-25', '02-28']];
    const parts = days.map(([from, to]) => [{ date: `2012-${from}` }, { date: `2012-${to}` }]);
    assert.deepEqual(
      coverageOf(/** @type {any} */ (parts), '2012-02').map(({ start, end }) => `${start.slice(5)}..${end.slice(5)}`),
      ['02-01..02-10', '02-10..02-15', '02-16..02-21', '02-22..02-25', '02-25..02-29'],
    );
  });

  it('numberEntries yılın devreden numarasından başlar', () => {
    const numbered = numberEntries(aprilEntries().slice(0, 2), counters({ entry: 1200, line: 5400 }));
    assert.deepEqual(numbered.map((entry) => [entry.counter, entry.lineNumbers]), [
      [1201, [5401, 5402]],
      [1202, [5403, 5404, 5405]],
    ]);
  });
});

describe('e-Defter kontrol raporu', () => {
  it('eksik defter sahibi bilgileri hata, web sitesi uyarı', () => {
    const items = checkEntity({ ...ENTITY, taxNumber: '123', phone: null, buildingNumber: null, naceCode: null, accountants: [], website: null });
    assert.deepEqual(items.filter((row) => row.level === 'ERROR').map((row) => row.code), ['ENTITY_TAX_NUMBER', 'ENTITY_PHONE', 'ENTITY_ADDRESS', 'ENTITY_NACE', 'ENTITY_ACCOUNTANT']);
    assert.deepEqual(items.filter((row) => row.level === 'WARNING').map((row) => row.code), ['ENTITY_WEBSITE']);
    assert.match(checkEntity({ ...ENTITY, taxNumber: '12345678901', title: '' })[0].message, /adı soyadı/);
  });

  it('ay: bitmemiş, kilitsiz, önceki ay beratsız, gönderilmiş, boş', () => {
    const base = { period: '2026-04', today: '2026-05-04', lockedThrough: '2026-04-30', startPeriod: '2026-01', previousStatus: 'BERAT_RECEIVED', currentStatus: null, entryCount: 4, unposted: 0 };
    assert.deepEqual(checkPeriod(base), []);
    const codes = (input) => checkPeriod({ ...base, ...input }).map((row) => row.code);
    assert.deepEqual(codes({ today: '2026-04-30' }), ['MONTH_OPEN']);
    assert.deepEqual(codes({ lockedThrough: '2026-04-29' }), ['PERIOD_NOT_LOCKED']);
    assert.deepEqual(codes({ previousStatus: 'SENT' }), ['PREVIOUS_MONTH']);
    assert.deepEqual(codes({ startPeriod: '2026-04', previousStatus: null }), [], 'başlangıç ayında önceki ay aranmaz');
    assert.deepEqual(codes({ currentStatus: 'BERAT_RECEIVED' }), ['ALREADY_SENT']);
    assert.deepEqual(codes({ currentStatus: 'FAILED' }), []);
    assert.deepEqual(codes({ entryCount: 0 }), ['EMPTY_MONTH']);
    assert.deepEqual(codes({ startPeriod: null }), ['START_PERIOD']);
    assert.deepEqual(codes({ unposted: 3 }), ['UNPOSTED']);
  });

  it('fiş: tek satır, dengesiz, sıfır tutar, dönem dışı, ana hesap kodu, "other" belge açıklaması', () => {
    const [first, second] = aprilEntries();
    const bad = [
      { ...first, lines: [first.lines[0]] },
      { ...second, date: '2026-05-01', lines: [{ ...second.lines[0], debitCents: 0n }, ...second.lines.slice(1)] },
      { ...first, number: 'YEV-X', lines: [{ ...first.lines[0], mainCode: '10', code: '10' }, first.lines[1]], document: { type: 'other', description: '', number: '1', date: '2026-04-01' } },
    ];
    const codes = checkEntries(/** @type {any} */ (bad), '2026-04').map((row) => row.code);
    assert.deepEqual(codes, ['ENTRY_LINES', 'ENTRY_BALANCE', 'ENTRY_DATE', 'LINE_SIDE', 'ENTRY_BALANCE', 'ENTRY_ORDER', 'ACCOUNT_MAIN', 'DOCUMENT']);
    assert.equal(checkReport(checkEntries(aprilEntries(), '2026-04')).ok, true);
  });
});

describe('e-Defter test mührü, paket ve GİB şeması', () => {
  const book = april();
  const part = book.parts[0];
  const signingTime = '2026-05-04T10:00:00+03:00';
  const subject = 'CN=Deniz Turizm (TEST)';
  const y = testSeal(part.xml.Y, 'defter', { signingTime, subject });
  const k = testSeal(part.xml.K, 'defter', { signingTime, subject });
  const yb = testSeal(beratFor(part, 'Y', { entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', defterBytes: Buffer.byteLength(y.xml), signatureValue: y.signatureValue }), 'berat', { signingTime, subject });
  const kb = testSeal(beratFor(part, 'K', { entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', defterBytes: Buffer.byteLength(k.xml), signatureValue: k.signatureValue }), 'berat', { signingTime, subject });
  const gibYb = testGibCounterSeal(yb.xml, { signingTime });
  const dr = testSeal(book.report.xml, 'defterraporu', { signingTime, subject });

  it('imza kökün son öğesi; berat defterin imza değerini taşır; GİB onayı karşı imza', () => {
    assert.match(y.xml, /<\/xbrli:xbrl><ds:Signature Id="Signature_[0-9a-f]{16}">.*<\/ds:Signature><\/edefter:defter>$/s);
    assert.ok(yb.xml.includes(`</xbrli:xbrl><ds:SignatureValue>${y.signatureValue}</ds:SignatureValue><ds:Signature `));
    assert.match(gibYb, /<xades:CounterSignature><ds:Signature Id="Signature_gib_/);
    assert.match(gibYb, /Gelir İdaresi Başkanlığı \(TEST SİMÜLASYONU\)/);
  });

  it('zip: ad, içerik ve CRC', () => {
    const zip = createZip([{ name: '1234567808-202604-YB-000000.xml', data: yb.xml }, { name: '1234567808-202604-Y-000000.xml', data: y.xml }]);
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    const nameLength = zip.readUInt16LE(26);
    assert.equal(zip.subarray(30, 30 + nameLength).toString(), '1234567808-202604-YB-000000.xml');
    const compressed = zip.subarray(30 + nameLength, 30 + nameLength + zip.readUInt32LE(18));
    assert.equal(inflateRawSync(compressed).toString(), yb.xml);
    if (spawnSync('unzip', ['-v']).status === 0) {
      const directory = mkdtempSync(path.join(tmpdir(), 'edefter-zip-'));
      try {
        writeFileSync(path.join(directory, 'p.zip'), zip);
        assert.match(execFileSync('unzip', ['-t', path.join(directory, 'p.zip')], { encoding: 'utf8' }), /No errors detected/);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });

  const documents = [
    ['1234567808-202604-Y-000000.xml', () => y.xml],
    ['1234567808-202604-K-000000.xml', () => k.xml],
    ['1234567808-202604-YB-000000.xml', () => yb.xml],
    ['1234567808-202604-KB-000000.xml', () => kb.xml],
    ['GIB-1234567808-202604-YB-000000.xml', () => gibYb],
    ['1234567808-202604-DR-000000.xml', () => dr.xml],
  ];
  for (const [name, xml] of documents) {
    it(`GİB şeması (edefter.xsd + XBRL GL 2006-10-25): ${name}`, { skip: hasXmllint ? false : 'xmllint yok' }, () => {
      const result = validateXsd(xml(), name);
      assert.ok(result.ok, result.errors.join('\n'));
    });
  }

  it('bölünmüş defterin parçaları da şemadan geçer', { skip: hasXmllint ? false : 'xmllint yok' }, () => {
    const entries = Array.from({ length: 20 }, (_, index) => ({ ...aprilEntries()[1], number: `YEV-2026-${randomUUID().slice(0, 5)}`, date: `2026-04-${String(1 + index).padStart(2, '0')}` }));
    const split = buildMonthlyBook({ entity: ENTITY, period: '2026-04', creationDate: '2026-05-04', entries, counters: counters(), uuid, maxPartBytes: 64 * 1024 + 20_000 });
    assert.ok(split.parts.length > 1);
    const last = split.parts.at(-1);
    const result = validateXsd(testSeal(last.xml.K, 'defter', { signingTime, subject }).xml, `1234567808-202604-K-${last.part}.xml`);
    assert.ok(result.ok, result.errors.join('\n'));
  });
});
