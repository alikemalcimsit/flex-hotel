/**
 * Aktarım dosyalarının ortak biçimleri (modül 96): Türkçe tutar / gün, CSV hücresi.
 */

/** "4581.43" → "4581,43" (binlik ayırıcı yok: muhasebe programları içe aktarımda binliği okumaz). @param {string} value */
export const trAmount = (value) => String(value).replace('.', ',');

/** "2026-11-24" → "24.11.2026". @param {string} day */
export const trDay = (day) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

/**
 * Satırın açıklaması: fiş açıklaması + satırınki — fiş açıklaması satırınkini zaten içeriyorsa tekrar edilmez
 * (ön muhasebenin fişlerinde fiş açıklaması satırınkini kapsar: "Ön büro tahsilatı · Folyo tahsilatı · 312 · Nakit").
 * @param {string} entryText @param {string | null | undefined} lineDescription
 */
export const lineText = (entryText, lineDescription) => (lineDescription && !entryText.includes(lineDescription) ? `${entryText} · ${lineDescription}` : entryText);

/** Excel'in formül sandığı başlangıçlar: dosya açılınca hücre komut çalıştırmasın (CSV enjeksiyonu). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * CSV hücresi (ayırıcı `;`): formül başlangıcı tek tırnakla etkisizleşir; ayırıcı / tırnak / satır sonu varsa tırnaklanır.
 * @param {unknown} value
 */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Satırlar → CSV (UTF-8 BOM, CRLF). @param {unknown[][]} rows */
export const csvBody = (rows) => Buffer.from(`﻿${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`, 'utf8');
