import { BOARD_TYPES } from './constants.js';
import { IMPORT_CELLS, guestImportRowSchema, normalizeHeader } from './data-import.js';
import { z } from './locale.js';

/**
 * Göç sihirbazı (modül 69): başka bir PMS'ten (genel Excel / CSV şablonu; Elektraweb dışa aktarımı örnek dosya gelince
 * eşleme tablosu olarak eklenir) misafir ve gelecek rezervasyonların aktarımı.
 *
 * Akış: proje → dosyalar (tarayıcıda okunur, sütunlar eşleştirilir, satırlar parti parti yüklenir) → kod eşleştirme
 * (kaynağın oda tipi / pansiyon / acente kodu → bizdeki kayıt) → **prova** (hiçbir şey yazmadan doğrulama raporu) →
 * **aktarım** (uzun iş; rezervasyonlar rezervasyon servisinden, envanter kilidiyle) → **mutabakat** (kaynak / hedef toplamları
 * kuruşu kuruşuna) → canlıya al. Tekrar çalıştırmada aynı kaynak kaydı ikinci kez açılmaz (`MigrationRecord`).
 */

export const MIGRATION_SOURCES = Object.freeze(['GENERIC', 'ELEKTRAWEB']);
export const MIGRATION_SOURCE_LABELS = Object.freeze({ GENERIC: 'Genel Excel / CSV şablonu', ELEKTRAWEB: 'Elektraweb dışa aktarımı' });
/** Bugün seçilebilen kaynaklar (Elektraweb dosya biçimi örnek dosya gelince eklenir). */
export const MIGRATION_SELECTABLE_SOURCES = Object.freeze(['GENERIC']);

export const MIGRATION_ENTITIES = Object.freeze(['GUESTS', 'RESERVATIONS']);
export const MIGRATION_ENTITY_LABELS = Object.freeze({ GUESTS: 'Misafirler', RESERVATIONS: 'Gelecek rezervasyonlar' });

export const MIGRATION_STATUSES = Object.freeze(['DRAFT', 'VALIDATING', 'VALIDATED', 'IMPORTING', 'IMPORTED', 'COMMITTED', 'CANCELLED']);
export const MIGRATION_STATUS_LABELS = Object.freeze({
  DRAFT: 'Hazırlanıyor',
  VALIDATING: 'Prova yapılıyor',
  VALIDATED: 'Prova bitti',
  IMPORTING: 'Aktarılıyor',
  IMPORTED: 'Aktarıldı (mutabakat)',
  COMMITTED: 'Canlıda',
  CANCELLED: 'İptal edildi',
});
/** Dosya / eşleme değiştirilebilen durumlar. */
export const MIGRATION_EDITABLE_STATUSES = Object.freeze(['DRAFT', 'VALIDATED']);

export const MIGRATION_MAPPING_DOMAINS = Object.freeze(['ROOM_TYPE', 'BOARD', 'AGENCY']);
export const MIGRATION_MAPPING_DOMAIN_LABELS = Object.freeze({ ROOM_TYPE: 'Oda tipi', BOARD: 'Pansiyon', AGENCY: 'Acente' });

/** Bir yükleme isteğinde en çok satır (tarayıcı dosyayı bu partilerle gönderir). */
export const MIGRATION_UPLOAD_BATCH = 2_000;
/** Aktarım / prova partisi (uzun işin bir partisi). */
export const MIGRATION_BATCH = 500;
/** Proje başına en çok satır (varlık başına). */
export const MIGRATION_MAX_ROWS = 300_000;
/** Kapanan projenin yüklenen satırları bu kadar gün sonra silinir (kişisel veri). */
export const MIGRATION_ROW_RETENTION_DAYS = 30;

const { cell, optionalText, requiredText, requiredDay, amount, integer, codeOf, boardOf } = IMPORT_CELLS;

/**
 * Alanlar ve dosya başlığı eş anlamlıları (26'nın sihirbazıyla aynı biçim: `{ key, label, required, aliases, hint }`).
 * Misafir alanları misafir yüklemesiyle aynı; rezervasyonda misafir bilgisi satırın içinde.
 */
export const MIGRATION_FIELDS = Object.freeze({
  GUESTS: Object.freeze([
    { key: 'sourceRef', label: 'Kaynak misafir no', required: true, hint: 'Eski sistemdeki misafir / kart numarası', aliases: ['misafir no', 'kart no', 'müşteri no', 'guest id', 'guest no', 'id'] },
    { key: 'firstName', label: 'Ad', required: true, aliases: ['ad', 'adı', 'isim', 'first name', 'firstname', 'name'] },
    { key: 'lastName', label: 'Soyad', required: true, aliases: ['soyad', 'soyadı', 'soyisim', 'last name', 'lastname', 'surname'] },
    { key: 'phone', label: 'Telefon', aliases: ['telefon', 'tel', 'cep', 'gsm', 'phone', 'mobile'] },
    { key: 'email', label: 'E-posta', aliases: ['e-posta', 'eposta', 'email', 'e-mail', 'mail'] },
    { key: 'nationality', label: 'Uyruk', hint: 'İki harfli ülke kodu (TR, DE…)', aliases: ['uyruk', 'ülke', 'nationality', 'country'] },
    { key: 'idType', label: 'Belge türü', aliases: ['belge türü', 'kimlik türü', 'id type'] },
    { key: 'idNumber', label: 'Belge no', aliases: ['belge no', 'kimlik no', 'tc', 'tc no', 'tckn', 'pasaport no', 'passport no', 'id number'] },
    { key: 'birthDate', label: 'Doğum tarihi', hint: 'GG.AA.YYYY', aliases: ['doğum tarihi', 'dogum tarihi', 'birth date', 'dob'] },
    { key: 'notes', label: 'Not', aliases: ['not', 'notlar', 'açıklama', 'notes'] },
  ]),
  RESERVATIONS: Object.freeze([
    { key: 'sourceRef', label: 'Kaynak rezervasyon no', required: true, aliases: ['rezervasyon no', 'rez no', 'voucher', 'voucher no', 'reservation no', 'confirmation', 'onay no'] },
    { key: 'firstName', label: 'Misafir adı', required: true, aliases: ['ad', 'adı', 'misafir adı', 'first name', 'name'] },
    { key: 'lastName', label: 'Misafir soyadı', required: true, aliases: ['soyad', 'soyadı', 'misafir soyadı', 'last name', 'surname'] },
    { key: 'phone', label: 'Telefon', aliases: ['telefon', 'tel', 'cep', 'gsm', 'phone'] },
    { key: 'email', label: 'E-posta', aliases: ['e-posta', 'eposta', 'email', 'mail'] },
    { key: 'nationality', label: 'Uyruk', aliases: ['uyruk', 'ülke', 'nationality'] },
    { key: 'roomType', label: 'Oda tipi', required: true, hint: 'Eski sistemin kodu; kod eşleştirmede bizdeki oda tipine bağlanır', aliases: ['oda tipi', 'oda tipi kodu', 'room type', 'roomtype'] },
    { key: 'board', label: 'Pansiyon', required: true, hint: 'Eski sistemin kodu (BB, HB…)', aliases: ['pansiyon', 'pansiyon tipi', 'board', 'board type', 'konsept'] },
    { key: 'checkIn', label: 'Giriş', required: true, hint: 'GG.AA.YYYY', aliases: ['giriş', 'giris', 'giriş tarihi', 'check in', 'checkin', 'arrival'] },
    { key: 'checkOut', label: 'Çıkış', required: true, hint: 'GG.AA.YYYY', aliases: ['çıkış', 'cikis', 'çıkış tarihi', 'check out', 'checkout', 'departure'] },
    { key: 'adults', label: 'Yetişkin', required: true, aliases: ['yetişkin', 'yetiskin', 'yetişkin sayısı', 'adult', 'adults', 'pax'] },
    { key: 'children', label: 'Çocuk', aliases: ['çocuk', 'cocuk', 'çocuk sayısı', 'child', 'children'] },
    { key: 'total', label: 'Toplam tutar', required: true, hint: 'Konaklamanın toplam fiyatı (eski sistemdeki gibi)', aliases: ['tutar', 'toplam', 'toplam tutar', 'fiyat', 'total', 'amount', 'price'] },
    { key: 'agency', label: 'Acente', hint: 'Boşsa doğrudan satış', aliases: ['acente', 'acenta', 'agency', 'tour operator', 'kaynak'] },
    { key: 'notes', label: 'Not', aliases: ['not', 'notlar', 'açıklama', 'notes'] },
  ]),
});

/**
 * Dosya başlıklarından alan eşleşmesi önerisi (her başlık en çok bir alana).
 * @param {string} entity @param {unknown[]} headers
 * @returns {Record<string, number | null>}
 */
export function suggestMigrationColumns(entity, headers) {
  const normalized = headers.map(normalizeHeader);
  const used = new Set();
  return Object.fromEntries(
    MIGRATION_FIELDS[entity].map((field) => {
      const names = [field.label, ...field.aliases].map(normalizeHeader);
      const index = normalized.findIndex((header, position) => !used.has(position) && names.includes(header));
      if (index >= 0) used.add(index);
      return [field.key, index >= 0 ? index : null];
    }),
  );
}

const sourceRef = requiredText(60, 'Kaynak no');


export const migrationReservationRowSchema = z
  .object({
    sourceRef,
    firstName: requiredText(80, 'Misafir adı'),
    lastName: requiredText(80, 'Misafir soyadı'),
    phone: optionalText(40, 'Telefon'),
    email: optionalText(120, 'E-posta'),
    nationality: cell.transform((value) => value.toLocaleUpperCase('en-US') || null),
    roomType: requiredText(40, 'Oda tipi').transform((value) => codeOf(value)),
    board: requiredText(40, 'Pansiyon').transform((value) => codeOf(value)),
    checkIn: requiredDay('Giriş'),
    checkOut: requiredDay('Çıkış'),
    adults: integer('Yetişkin', 1, 20),
    children: integer('Çocuk', 0, 20).transform((value) => value ?? 0),
    total: amount('Toplam tutar', { required: true }),
    agency: optionalText(120, 'Acente').transform((value) => (value ? value.trim() : null)),
    notes: optionalText(300, 'Not'),
  })
  .superRefine((row, ctx) => {
    if (row.adults === null) ctx.addIssue({ code: 'custom', path: ['adults'], message: 'Yetişkin sayısı boş' });
    if (row.total === null) ctx.addIssue({ code: 'custom', path: ['total'], message: 'Toplam tutar boş' });
    if (row.checkIn && row.checkOut && row.checkOut <= row.checkIn) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Çıkış girişten sonra olmalı' });
  });

const refSchema = z.object({ sourceRef });

/** @param {import('zod').ZodError} error */
const issuesOf = (error) => error.issues.map((issue) => ({ field: String(issue.path[0] ?? ''), message: issue.message }));

/**
 * Yüklenen satırı denetler. Misafir satırı misafir yüklemesinin şemasıyla (26) + kaynak no; rezervasyon kendi şemasıyla.
 * Aynı alana birden çok mesaj gelirse ilki kalır.
 * @param {string} entity @param {Record<string, unknown>} raw
 * @returns {{ data: any, errors: Array<{ field: string, message: string }> }}
 */
export function parseMigrationRow(entity, raw) {
  const parts = entity === 'GUESTS' ? [refSchema.safeParse(raw), guestImportRowSchema.safeParse(raw)] : [migrationReservationRowSchema.safeParse(raw)];
  const errors = parts.flatMap((part) => (part.success ? [] : issuesOf(part.error)));
  const fields = new Set();
  const unique = errors.filter((error) => !fields.has(error.field) && fields.add(error.field));
  if (unique.length) return { data: null, errors: unique };
  return { data: Object.assign({}, ...parts.map((part) => part.data)), errors: [] };
}

/** Satırın hangi alanı hangi eşleme alanına bağlı. */
export const MIGRATION_MAPPED_FIELDS = Object.freeze({ RESERVATIONS: Object.freeze({ roomType: 'ROOM_TYPE', board: 'BOARD', agency: 'AGENCY' }) });

/**
 * Kaynak kodu için eşleşme önerisi: oda tipi / acente kod ya da adla (büyük-küçük harf, Türkçe karakter duyarsız),
 * pansiyon kod ya da adla. Bulunamazsa null (kullanıcı seçer).
 * @param {string} domain
 * @param {string} sourceCode
 * @param {Array<{ id: string, code?: string | null, name: string }>} targets oda tipleri ya da acenteler (pansiyonda boş)
 * @returns {string | null} oda tipi / acente kimliği ya da pansiyon kodu
 */
export function suggestMigrationTarget(domain, sourceCode, targets = []) {
  if (domain === 'BOARD') return boardOf(sourceCode) ?? null;
  const key = foldName(sourceCode);
  const match = targets.find((target) => (target.code && foldName(target.code) === key) || foldName(target.name) === key);
  return match?.id ?? null;
}

/**
 * Dil bağımsız karşılaştırma anahtarı: "TUI" = "tui" = "Tuı", "İstanbul" = "istanbul" = "ISTANBUL". Türkçe küçük harf
 * "I"yı noktasız "ı" yapar, İngilizce büyük harf "i"yi "I" ama "İ"yi olduğu gibi bırakır; ikisi de tek başına yetmez.
 * @param {unknown} text
 */
export function foldName(text) {
  return String(text ?? '')
    .replace(/[ıİ]/g, (letter) => (letter === 'ı' ? 'i' : 'I'))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleUpperCase('en-US')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

/**
 * Mutabakat: kaynak (yüklenen geçerli satırlar) ile hedef (aktarılan kayıtlar) toplamları — para birimi bazında. Fark
 * sıfır değilse canlıya alma kapalı.
 * @param {{ count: number, nights: number, total: string }} source
 * @param {{ count: number, nights: number, total: string }} target
 */
export function reconcile(source, target) {
  const toMinor = (value) => Math.round(Number(value) * 100);
  const diff = {
    count: target.count - source.count,
    nights: target.nights - source.nights,
    totalMinor: toMinor(target.total) - toMinor(source.total),
  };
  return { diff, balanced: diff.count === 0 && diff.nights === 0 && diff.totalMinor === 0 };
}

/** Pansiyon eşleşmesinin hedefi geçerli mi. @param {string} code */
export const isBoardTarget = (code) => BOARD_TYPES.includes(code);

/* ─────────────── İstek şemaları ─────────────── */

export const migrationProjectCreateSchema = z.object({
  name: z.string({ error: 'Proje adı yazın' }).trim().min(2, 'Proje adı en az 2 karakter').max(120, 'Proje adı en fazla 120 karakter'),
  source: z.enum(MIGRATION_SELECTABLE_SOURCES, { error: 'Kaynak sistemi seçin' }).default('GENERIC'),
});

export const migrationProjectParamSchema = z.object({ projectId: z.string().uuid('Geçersiz proje') });
export const migrationEntityParamSchema = migrationProjectParamSchema.extend({ entity: z.enum(MIGRATION_ENTITIES, { error: 'Geçersiz veri türü' }) });

/** Satır partisi: alan anahtarı → hücre (eşleştirme tarayıcıda yapıldı). `offset` dosyadaki ilk satırın sırası. */
const rawRow = z.record(z.string().max(40), z.union([z.string().max(600), z.number(), z.null()]));
export const migrationRowsUploadSchema = z.object({
  fileName: z.string().trim().max(200).nullish().transform((value) => value ?? null),
  /** İlk parti mevcut satırları siler (dosya yeniden yükleniyor). */
  replace: z.boolean().default(false),
  offset: z.number().int().min(0).max(MIGRATION_MAX_ROWS),
  rows: z.array(rawRow).min(1, 'Partide satır yok').max(MIGRATION_UPLOAD_BATCH, `Bir partide en fazla ${MIGRATION_UPLOAD_BATCH} satır`),
});

export const migrationMappingSaveSchema = z.object({
  mappings: z
    .array(
      z.object({
        domain: z.enum(MIGRATION_MAPPING_DOMAINS),
        sourceCode: z.string().trim().min(1).max(120),
        /** Oda tipi / acente kimliği, pansiyon kodu; acentede null = doğrudan satış. */
        target: z.string().trim().max(60).nullable(),
      }),
    )
    .max(2_000),
});

export const migrationRowListQuerySchema = z.object({
  entity: z.enum(MIGRATION_ENTITIES),
  status: z.enum(['ERROR', 'SKIP', 'OK', 'IMPORTED', 'FAILED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
