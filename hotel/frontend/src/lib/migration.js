import { MIGRATION_FIELDS, MIGRATION_MAX_ROWS, MIGRATION_UPLOAD_BATCH } from '@hotelos/hotel-contracts';
import { importCellText, mapImportRows } from './dataImport.js';

/**
 * Göç sihirbazı (modül 69) ekranının saf yardımcıları: dosya okuma (Excel ya da CSV, büyük dosya), CSV ayrıştırma,
 * yükleme partileri, zorunlu alan denetimi. Satır denetimi ve aktarım sunucuda.
 */

export const migrationKeys = Object.freeze({
  all: ['migration'],
  projects: ['migration', 'projects'],
  project: (id) => ['migration', 'project', id],
  mappings: (id) => ['migration', 'mappings', id],
  rows: (id, query) => ['migration', 'rows', id, query],
});

export const MIGRATION_PATH = '/goc';
/** Okunan dosyanın üst sınırı (göç dosyaları büyük olur). */
export const MIGRATION_MAX_BYTES = 40 * 1024 * 1024;

/** CSV'nin ayırıcısı: ilk satırda en çok geçen (; , sekme). @param {string} line */
export function detectDelimiter(line) {
  const counts = [';', ',', '\t'].map((delimiter) => [delimiter, line.split(delimiter).length - 1]);
  return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ',';
}

/**
 * CSV metni → satırlar (tırnaklı hücre, hücre içinde ayırıcı / satır sonu, "" kaçışı). BOM atılır.
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
  const source = text.replace(/^﻿/, '');
  const delimiter = detectDelimiter(source.slice(0, source.search(/\r?\n/) >>> 0 || source.length));
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows;
}

/**
 * Sayfa → başlıklar ve dolu satırlar (göç sınırıyla).
 * @param {unknown[][]} sheet
 * @returns {{ headers: string[], rows: unknown[][], errors: string[] }}
 */
export function splitMigrationSheet(sheet) {
  if (!sheet?.length) return { headers: [], rows: [], errors: ['Dosya boş.'] };
  const headers = sheet[0].map((cell, index) => importCellText(cell) || `Sütun ${index + 1}`);
  const rows = sheet.slice(1).filter((row) => row.some((cell) => importCellText(cell) !== ''));
  if (rows.length === 0) return { headers, rows: [], errors: ['Dosyada başlıktan sonra satır yok.'] };
  if (rows.length > MIGRATION_MAX_ROWS) return { headers, rows: [], errors: [`Bir dosyada en fazla ${MIGRATION_MAX_ROWS} satır (dosyada ${rows.length}).`] };
  return { headers, rows, errors: [] };
}

/**
 * Excel (.xlsx) ya da CSV dosyasını okur.
 * @param {File} file
 */
export async function readMigrationFile(file) {
  if (file.size > MIGRATION_MAX_BYTES) return { headers: [], rows: [], errors: [`Dosya çok büyük (en fazla ${MIGRATION_MAX_BYTES / 1024 / 1024} MB); dosyayı bölün.`] };
  if (/\.(csv|txt)$/i.test(file.name)) return splitMigrationSheet(parseCsv(await file.text()));
  const { readSheet } = await import('read-excel-file/browser');
  return splitMigrationSheet(await readSheet(file));
}

/** Eşlenmemiş zorunlu alanlar. @param {string} entity @param {Record<string, number | null>} mapping */
export const missingMigrationFields = (entity, mapping) =>
  MIGRATION_FIELDS[entity].filter((field) => field.required && (mapping[field.key] === null || mapping[field.key] === undefined)).map((field) => field.label);

/**
 * Eşleştirmeye göre satırlar yükleme partilerine (ilk parti eski satırları siler).
 * @param {unknown[][]} rows @param {Record<string, number | null>} mapping @param {string} fileName
 * @returns {Array<{ fileName: string, replace: boolean, offset: number, rows: Array<Record<string, string>> }>}
 */
export function uploadBatches(rows, mapping, fileName) {
  const mapped = mapImportRows(rows, mapping);
  const batches = [];
  for (let offset = 0; offset < mapped.length; offset += MIGRATION_UPLOAD_BATCH) {
    batches.push({ fileName, replace: offset === 0, offset, rows: mapped.slice(offset, offset + MIGRATION_UPLOAD_BATCH) });
  }
  return batches;
}

/**
 * Sorunlu satırların Excel çıktısı: satır no, kaynak no, sorun ve yüklenen hücreler (düzeltip yeniden yüklemek için).
 * @param {string} entity @param {Array<{ rowIndex: number, sourceRef: string | null, data: Record<string, unknown>, errors?: any[] | null, note?: string | null }>} rows
 * @returns {string[][]} başlık + satırlar
 */
export function problemSheet(entity, rows) {
  const fields = MIGRATION_FIELDS[entity];
  const header = ['Satır', 'Sorun', ...fields.map((field) => field.label)];
  return [header, ...rows.map((row) => [String(row.rowIndex + 2), migrationErrorText(entity, row) || row.note || '', ...fields.map((field) => importCellText(row.data?.[field.key]))])];
}

/** @param {string} entity @param {any[]} rows @param {string} fileName */
export async function downloadProblemRows(entity, rows, fileName) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const [header, ...body] = problemSheet(entity, rows);
  await writeXlsxFile(
    [header.map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#eef2f7' })), ...body.map((line) => line.map((value) => ({ value, type: String })))],
    { sheet: 'Sorunlu satırlar', columns: header.map((label) => ({ width: Math.max(14, label.length + 4) })), stickyRowsCount: 1 },
  ).toFile(fileName);
}

/** Satırın hataları okunur metin. @param {string} entity @param {{ errors?: Array<{ field: string, message: string }> | null }} row */
export function migrationErrorText(entity, row) {
  const labels = new Map(MIGRATION_FIELDS[entity].map((field) => [field.key, field.label]));
  return (row.errors ?? []).map((error) => (labels.has(error.field) ? `${labels.get(error.field)}: ${error.message}` : error.message)).join(' · ');
}

/**
 * Prova / aktarım raporunun varlık sayıları. Sonradan eklenen bir tür (ör. içerideki konaklamalar) eski projenin raporunda
 * yoktur; o tür atlanır. "Daha önce aktarıldı" (kesme günü delta) eski raporlarda yoktur: 0. Satırı olmayan tür gösterilmez.
 * @param {{ counts?: Record<string, { OK: number, SKIP: number, ERROR: number, IMPORTED?: number }> }} report @param {readonly string[]} entities
 */
export const reportCounts = (report, entities) =>
  entities
    .filter((entity) => report.counts?.[entity])
    .map((entity) => ({ entity, ok: report.counts[entity].OK, skip: report.counts[entity].SKIP, error: report.counts[entity].ERROR, imported: report.counts[entity].IMPORTED ?? 0 }))
    .filter((row) => row.ok + row.skip + row.error + row.imported > 0);

/** Sorunlu satır Excel'inin dosya adındaki tür. */
export const MIGRATION_FILE_SLUGS = Object.freeze({ CONTRACTS: 'kontrat', GUESTS: 'misafir', RESERVATIONS: 'rezervasyon', IN_HOUSE: 'iceridekiler', AGENCY_BALANCES: 'acente-bakiye', INSTRUMENTS: 'cek-senet' });
