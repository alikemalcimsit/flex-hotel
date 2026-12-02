import { cleanField, wallParts } from './text.js';

/**
 * Oracle Hospitality FIAS (Fidelio Interface Application Specification) kayıt biçimi (modül 62).
 *
 * Kaynak: "Oracle Hospitality Hotel Property Interface IFC8 FIAS Specification", sürüm 2.20.25 (Mayıs 2022), herkese açık:
 * https://docs.oracle.com/cd/E94145_01/docs/HGBU-HPI-IFC8-FIAS-Specification2.25.pdf
 *
 * - Kayıt: `<STX>` + kayıt kimliği + `|` + alanlar (`<iki harfli alan kimliği><değer>|`) + `<ETX>` (bölüm 3 "Data Bytes
 *   Format", bölüm 4 "Field types"). Örnek: `GI|RN103|GNMr. Rogers|`.
 * - TCP/IP'de de STX / ETX çerçevesi zorunlu; düşük seviyeli ACK / NAK ve LRC yalnız seri bağlantıda (bölüm 7 "TCP/IP",
 *   "Framing"; bölüm 3 "Other Notes"). Bu yüzden burada LRC yok.
 * - Tarih `YYMMDD`, saat `HHMMSS` (bölüm 3 "Data Types"); veri 0x20–0x7E (denetim karakteri yok). Alan sırası anlamsız.
 *
 * Sahada doğrulanmalı: karakter kümesi (varsayılan ASCII'ye katlama), alan uzunlukları sistemden sisteme değişebilir.
 */

export const STX = 0x02;
export const ETX = 0x03;
export const FIAS_SEPARATOR = '|';

/** Bir alanın en fazla uzunluğu (spesifikasyondaki "max"; tanımsızsa 200). */
const FIELD_MAX = Object.freeze({ RN: 8, KC: 8, WS: 16, 'G#': 10, GN: 200, GL: 10, KT: 2, 'K#': 2, CS: 1, DN: 1, GS: 1, CT: 40, ID: 16, AS: 2 });

/**
 * Kayıt metni kurar. Boş (null / undefined) değerli alan yazılmaz; değer boş metinse alan kimliği tek başına yazılır (ör. `SF`).
 * @param {string} recordId iki harf (ör. "GI") @param {Array<[string, unknown]>} fields
 * @returns {string}
 */
export function encodeFiasRecord(recordId, fields) {
  if (!/^[A-Z0-9]{2}$/.test(recordId)) throw new Error(`Geçersiz FIAS kayıt kimliği: ${recordId}`);
  const parts = [recordId];
  for (const [id, value] of fields) {
    if (value === null || value === undefined) continue;
    parts.push(`${id}${cleanField(value, { separator: FIAS_SEPARATOR, max: FIELD_MAX[id] ?? 200 })}`);
  }
  return `${parts.join(FIAS_SEPARATOR)}${FIAS_SEPARATOR}`;
}

/** Kaydı TCP çerçevesine koyar (`<STX>kayıt<ETX>`). @param {string} record */
export function frameFiasRecord(record) {
  return Buffer.concat([Buffer.from([STX]), Buffer.from(record, 'latin1'), Buffer.from([ETX])]);
}

/**
 * Kayıt metnini çözer. Aynı alan iki kez gelebilir (ör. oda taşımada iki `GS`): `fields` ilkini, `list` hepsini taşır.
 * @param {string} record
 * @returns {{ id: string, fields: Record<string, string>, list: Array<[string, string]> }}
 */
export function parseFiasRecord(record) {
  const parts = String(record).split(FIAS_SEPARATOR);
  const id = parts[0];
  /** @type {Array<[string, string]>} */
  const list = parts
    .slice(1)
    .filter((part) => part.length >= 2)
    .map((part) => [part.slice(0, 2), part.slice(2)]);
  /** @type {Record<string, string>} */
  const fields = {};
  for (const [key, value] of list) if (!(key in fields)) fields[key] = value;
  return { id, fields, list };
}

/**
 * TCP akışından tam kayıtları ayıklar: bir okuma birden çok kaydı ya da yarım kaydı taşıyabilir (spesifikasyon bunu
 * açıkça söyler). STX'ten önceki baytlar (ör. seri köprüden kalan ACK) atılır.
 */
export class FiasStreamParser {
  constructor() {
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0);
  }

  /** @param {Buffer} chunk @returns {string[]} tamamlanan kayıtlar */
  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const records = [];
    for (;;) {
      const start = this.buffer.indexOf(STX);
      if (start < 0) {
        this.buffer = Buffer.alloc(0);
        break;
      }
      const end = this.buffer.indexOf(ETX, start + 1);
      if (end < 0) {
        this.buffer = this.buffer.subarray(start);
        break;
      }
      records.push(this.buffer.subarray(start + 1, end).toString('latin1'));
      this.buffer = this.buffer.subarray(end + 1);
    }
    return records;
  }
}

/** Duvar saatinden FIAS tarihi (YYMMDD). @param {string} wallTime */
export function fiasDate(wallTime) {
  const { year, month, day } = wallParts(wallTime);
  return `${year.slice(2)}${month}${day}`;
}

/** Duvar saatinden FIAS saati (HHMMSS). @param {string} wallTime */
export function fiasTime(wallTime) {
  const { hour, minute, second } = wallParts(wallTime);
  return `${hour}${minute}${second}`;
}

/** Duvar saatinden çıkış saati alanı `DT` (HH:MM). @param {string} wallTime */
export function fiasClock(wallTime) {
  const { hour, minute } = wallParts(wallTime);
  return `${hour}:${minute}`;
}

/** FIAS `DA` + `TI` (YYMMDD, HHMMSS) → duvar saati. @param {string} da @param {string} [ti] */
export function fromFiasDateTime(da, ti = '000000') {
  if (!/^\d{6}$/.test(da ?? '')) return null;
  const time = /^\d{6}$/.test(ti ?? '') ? ti : '000000';
  return `20${da.slice(0, 2)}-${da.slice(2, 4)}-${da.slice(4, 6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}`;
}

/**
 * Rezervasyon numarası `G#` sayısal ve en çok 10 hane. Bizim konaklama referansımız (UUID / onay kodu) sayısal değilse
 * kararlı bir 32 bit özet (FNV-1a) kullanılır: aynı konaklama her kayıtta aynı numarayı taşır (KM / KD aynı kartları bulsun).
 * @param {string} ref
 */
export function fiasReservationNumber(ref) {
  const text = String(ref ?? '');
  if (/^\d{1,10}$/.test(text)) return text;
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return String(hash);
}

/**
 * Misafir dili → FIAS `GL`. Spesifikasyonun ISO dışı altı kodu (EA, GE, FR, IT, JA, SP); diğerleri ISO kodu (karşı
 * sistemde ayrıca tanımlanması gerekebilir).
 * @param {string | null | undefined} language ISO 639-1 (ör. "tr", "en")
 */
export function fiasLanguage(language) {
  const code = String(language ?? '').slice(0, 2).toLowerCase();
  const special = { en: 'EA', de: 'GE', fr: 'FR', it: 'IT', ja: 'JA', es: 'SP' };
  return special[code] ?? (code ? code.toUpperCase() : null);
}

/** Link Record'daki alan listesi ("RNG#GNGL") → alan kimlikleri. @param {string} list */
export function splitFieldList(list) {
  const ids = [];
  for (let index = 0; index + 2 <= String(list ?? '').length; index += 2) ids.push(list.slice(index, index + 2));
  return ids;
}

/**
 * FIAS cevap durumu (`AS`) → geçici mi? `BY` (meşgul), `RY` (tekrar dene), `NA` (gece kapanışı) geçicidir; diğerleri
 * (UR, DN, NG…) kalıcı.
 * @param {string} status
 */
export const fiasRetryable = (status) => ['BY', 'RY', 'NA'].includes(status);

/** Spesifikasyonun cevap durumları (Ek B "AS - Answer Statuses"), Türkçe. */
export const FIAS_ANSWER_TEXT = Object.freeze({
  OK: 'Tamam',
  BY: 'Telefon / kodlayıcı meşgul',
  DE: 'Silindi',
  DN: 'İstek reddedildi',
  NA: 'Gece kapanışı sürüyor',
  NG: 'Misafir bulunamadı',
  NR: 'Cevap yok',
  RY: 'Tekrar deneyin',
  UR: 'İşlenemeyen istek (tekrar denenmez)',
});
