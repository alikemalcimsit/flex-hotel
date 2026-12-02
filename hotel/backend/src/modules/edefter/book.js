import { edefterMonthBounds, edefterPartNumber, EDEFTER_MAX_PART_BYTES } from '@hotelos/hotel-contracts';
import { beratXml, bookXml, journalEntryXml, ledgerDetailXml, ledgerHeaders, reportXml, taxDetail, uniqueIdOf } from './xbrl.js';
import { megabytes } from './xml.js';

/**
 * Aylık defter planı (modül 49): yevmiye fişlerini numaralar, parçalara böler, her parçanın Y / K defterini ve YB / KB
 * berat taslağını, ayın defter raporunu (DR) kurar. Saf (UUID üretici dışarıdan).
 *
 * Numara kuralları (Yevmiye Defteri Kılavuzu 2.1.1.9, 2.1.1.10.1; Genel Açıklamalar 4.1.2):
 * - madde no (`entryNumberCounter`) ve satır no (`lineNumber`) hesap dönemi başından müteselsil; önceki ayın son
 *   numarasından devam eder (yeni yılda 1'den);
 * - belge kontrol no (`uniqueID`) yıl içinde her parçada bir artar; Y ile K aynı sırayı paylaşır (parçaları eşleşir);
 *   defter raporu (EDR) ayda bir.
 *
 * Bölme (Teknik Kılavuz 2.2): fiş bölünmez; ilk parçanın başlangıcı ayın ilk günü, son parçanın sonu ayın son günü,
 * aradaki parçaların kapsadığı günler arasında boşluk yok (önceki parçanın son günü ya da ertesi gün).
 *
 * @typedef {import('./xbrl.js').BookEntity} BookEntity
 * @typedef {import('./xbrl.js').BookEntry} BookEntry
 * @typedef {import('./xbrl.js').NumberedEntry} NumberedEntry
 * @typedef {{ entry: number, line: number, documentSequence: number, reportSequence: number }} BookCounters
 */

/** Kebir hesap başlığının (toplam borç / alacak) yaklaşık boyu; bölme hesabında yeni hesap başına eklenir. */
const LEDGER_HEADER_ESTIMATE = 400;

/** "2026-04-10" + 1 gün. @param {string} day */
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Fişlere madde ve satır numarası verir. @param {BookEntry[]} entries @param {BookCounters} counters
 * @returns {NumberedEntry[]}
 */
export function numberEntries(entries, counters) {
  let line = counters.line;
  return entries.map((entry, index) => ({
    ...entry,
    counter: counters.entry + index + 1,
    lineNumbers: entry.lines.map(() => {
      line += 1;
      return line;
    }),
  }));
}

/**
 * Fişleri bayt bütçesine göre parçalara ayırır (her fiş yevmiyedeki ve kebirdeki payının büyüğü kadar yer tutar).
 * @param {NumberedEntry[]} entries @param {number} budget
 * @returns {NumberedEntry[][]}
 */
export function splitEntries(entries, budget) {
  /** @type {NumberedEntry[][]} */
  const parts = [];
  let current = /** @type {NumberedEntry[]} */ ([]);
  let used = 0;
  let accounts = new Set();
  for (const entry of entries) {
    const journalBytes = Buffer.byteLength(journalEntryXml(entry));
    let ledgerBytes = 0;
    const fresh = new Set();
    entry.lines.forEach((line, index) => {
      ledgerBytes += Buffer.byteLength(ledgerDetailXml(entry, index));
      if (!accounts.has(line.code)) fresh.add(line.code);
    });
    const cost = Math.max(journalBytes, ledgerBytes + fresh.size * LEDGER_HEADER_ESTIMATE);
    if (current.length > 0 && used + cost > budget) {
      parts.push(current);
      current = [];
      used = 0;
      accounts = new Set();
      fresh.clear();
      entry.lines.forEach((line) => fresh.add(line.code));
    }
    current.push(entry);
    used += Math.max(journalBytes, ledgerBytes + fresh.size * LEDGER_HEADER_ESTIMATE);
    fresh.forEach((code) => accounts.add(code));
  }
  if (current.length) parts.push(current);
  return parts;
}

/**
 * Parçaların kapsadığı günler. @param {NumberedEntry[][]} parts @param {string} period
 * @returns {Array<{ start: string, end: string }>}
 */
export function coverageOf(parts, period) {
  const { first, last } = edefterMonthBounds(period);
  /** @type {Array<{ start: string, end: string }>} */
  const result = [];
  parts.forEach((entries, index) => {
    const firstDate = entries[0].date;
    const lastDate = entries[entries.length - 1].date;
    const previousEnd = index === 0 ? null : result[index - 1].end;
    const start = previousEnd === null ? first : firstDate === previousEnd ? firstDate : nextDay(previousEnd);
    const end = index === parts.length - 1 ? last : lastDate;
    result.push({ start, end });
  });
  return result;
}

/**
 * Ayın defter dosyaları (imzasız taslak).
 * @param {{ entity: BookEntity, period: string, creationDate: string, entries: BookEntry[], counters: BookCounters,
 *   maxPartBytes?: number, uuid: () => string }} input
 */
export function buildMonthlyBook(input) {
  const { entity, period, creationDate } = input;
  const numbered = numberEntries(input.entries, input.counters);
  const shell = (kind) => Buffer.byteLength(bookXml(kind, { entity, period, uniqueId: uniqueIdOf(kind, period, 0), creationDate, start: period, end: period, body: [] }));
  const overhead = Math.max(shell('Y'), shell('K')) + 64 * 1024; // imza (XAdES) payı
  const budget = Math.max(64 * 1024, (input.maxPartBytes ?? EDEFTER_MAX_PART_BYTES) - overhead);
  const groups = numbered.length ? splitEntries(numbered, budget) : [];
  const coverage = coverageOf(groups, period);
  const parts = groups.map((entries, index) => {
    const part = edefterPartNumber(index, groups.length);
    const sequence = input.counters.documentSequence + index + 1;
    const { start, end } = coverage[index];
    const common = { entity, period, creationDate, start, end };
    const xml = {
      Y: bookXml('Y', { ...common, uniqueId: uniqueIdOf('Y', period, sequence), body: entries.map(journalEntryXml) }),
      K: bookXml('K', { ...common, uniqueId: uniqueIdOf('K', period, sequence), body: ledgerHeaders(entries) }),
    };
    const lineNumbers = entries.flatMap((entry) => entry.lineNumbers);
    const meta = {
      part,
      start,
      end,
      sequence,
      entryFrom: entries[0].counter,
      entryTo: entries[entries.length - 1].counter,
      lineFrom: lineNumbers[0],
      lineTo: lineNumbers[lineNumbers.length - 1],
      entryCount: entries.length,
      uniqueIds: { Y: uniqueIdOf('Y', period, sequence), K: uniqueIdOf('K', period, sequence) },
      uuids: { YB: input.uuid(), KB: input.uuid() },
      tax: taxDetail(entries),
    };
    return { ...meta, xml: { ...xml, YB: beratFor(meta, 'Y', { entity, period, creationDate, defterBytes: Buffer.byteLength(xml.Y), signatureValue: null }), KB: beratFor(meta, 'K', { entity, period, creationDate, defterBytes: Buffer.byteLength(xml.K), signatureValue: null }) } };
  });
  const reportSequence = input.counters.reportSequence + 1;
  const report = { uniqueId: uniqueIdOf('DR', period, reportSequence), uuid: input.uuid() };
  const totals = numbered.reduce(
    (sum, entry) => {
      for (const line of entry.lines) {
        sum.debit += line.debitCents;
        sum.credit += line.creditCents;
      }
      sum.lines += entry.lines.length;
      return sum;
    },
    { debit: 0n, credit: 0n, lines: 0, entries: numbered.length },
  );
  const lastLine = numbered.length ? numbered[numbered.length - 1].lineNumbers.at(-1) : input.counters.line;
  return {
    numbered,
    parts,
    report: { ...report, xml: numbered.length ? reportXml({ entity, period, creationDate, uniqueId: report.uniqueId, uuid: report.uuid, entries: numbered }) : null },
    counters: {
      entry: input.counters.entry + numbered.length,
      line: /** @type {number} */ (lastLine),
      documentSequence: input.counters.documentSequence + parts.length,
      reportSequence,
    },
    totals,
  };
}

/**
 * Bir parçanın berat taslağı (imzalanınca defterin boyutu ve imza değeriyle yeniden kurulur).
 * @param {{ start: string, end: string, entryCount: number, uniqueIds: { Y: string, K: string }, uuids: { YB: string, KB: string }, tax: any[] }} part
 * @param {'Y' | 'K'} kind
 * @param {{ entity: BookEntity, period: string, creationDate: string, defterBytes: number, signatureValue: string | null }} options
 */
export function beratFor(part, kind, options) {
  return beratXml(kind, {
    entity: options.entity,
    period: options.period,
    creationDate: options.creationDate,
    start: part.start,
    end: part.end,
    uniqueId: part.uniqueIds[kind],
    uuid: kind === 'Y' ? part.uuids.YB : part.uuids.KB,
    numberOfEntries: part.entryCount,
    megabytes: megabytes(options.defterBytes),
    tax: part.tax,
    signatureValue: options.signatureValue,
  });
}
