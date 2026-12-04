import { BOARD_TYPE_LABELS, BOARD_TYPES } from './constants.js';
import { IMPORT_CELLS, IMPORT_FIELDS, guestImportRowSchema, normalizeHeader } from './data-import.js';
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

/** Aktarım sırası: misafir → gelecek rezervasyon → içerideki konaklama. */
export const MIGRATION_ENTITIES = Object.freeze(['GUESTS', 'RESERVATIONS', 'IN_HOUSE', 'AGENCY_BALANCES', 'INSTRUMENTS']);
export const MIGRATION_ENTITY_LABELS = Object.freeze({
  GUESTS: 'Misafirler',
  RESERVATIONS: 'Gelecek rezervasyonlar',
  IN_HOUSE: 'İçerideki konaklamalar',
  AGENCY_BALANCES: 'Acente cari bakiyeleri',
  INSTRUMENTS: 'Çek ve senetler',
});
/** Rezervasyon biçimindeki varlıklar (oda tipi / pansiyon / acente eşlemesi, rezervasyon servisinden aktarım). */
export const MIGRATION_STAY_ENTITIES = Object.freeze(['RESERVATIONS', 'IN_HOUSE']);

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

export const MIGRATION_MAPPING_DOMAINS = Object.freeze(['ROOM_TYPE', 'BOARD', 'AGENCY', 'ACCOUNT', 'TREASURY']);
export const MIGRATION_MAPPING_DOMAIN_LABELS = Object.freeze({ ROOM_TYPE: 'Oda tipi', BOARD: 'Pansiyon', AGENCY: 'Acente', ACCOUNT: 'Cari (çek / senet)', TREASURY: 'Banka hesabı (verilen çek)' });

/** Bir yükleme isteğinde en çok satır (tarayıcı dosyayı bu partilerle gönderir). */
export const MIGRATION_UPLOAD_BATCH = 2_000;
/** Aktarım / prova partisi (uzun işin bir partisi). */
export const MIGRATION_BATCH = 500;
/** Rezervasyon aktarım partisi: her satır rezervasyon servisinden geçer (kilit + denetim); küçük parti = sık ilerleme haberi. */
export const MIGRATION_RESERVATION_BATCH = 20;
/** Proje başına en çok satır (varlık başına). */
export const MIGRATION_MAX_ROWS = 300_000;
/** Kapanan projenin yüklenen satırları bu kadar gün sonra silinir (kişisel veri). */
export const MIGRATION_ROW_RETENTION_DAYS = 30;

const { cell, optionalText, requiredText, requiredDay, amount, integer, codeOf, boardOf } = IMPORT_CELLS;

/** Gelecek rezervasyonun alanları (içerideki konaklama bunları + oda no + açık bakiye taşır). */
const RESERVATION_FIELDS = Object.freeze([
  { key: 'sourceRef', label: 'Kaynak rezervasyon no', required: true, aliases: ['rezervasyon no', 'rez no', 'voucher', 'voucher no', 'reservation no', 'confirmation', 'onay no'] },
  { key: 'firstName', label: 'Misafir adı', required: true, aliases: ['ad', 'adı', 'misafir adı', 'first name', 'name'] },
  { key: 'lastName', label: 'Misafir soyadı', required: true, aliases: ['soyad', 'soyadı', 'misafir soyadı', 'last name', 'surname'] },
  ...IMPORT_FIELDS.GUESTS.filter((field) => ['phone', 'email', 'nationality'].includes(field.key)),
  { key: 'roomType', label: 'Oda tipi', required: true, hint: 'Eski sistemin kodu; kod eşleştirmede bizdeki oda tipine bağlanır', aliases: ['oda tipi', 'oda tipi kodu', 'room type', 'roomtype'] },
  { key: 'board', label: 'Pansiyon', required: true, hint: 'Eski sistemin kodu (BB, HB…)', aliases: ['pansiyon', 'pansiyon tipi', 'board', 'board type', 'konsept'] },
  { key: 'checkIn', label: 'Giriş', required: true, hint: 'GG.AA.YYYY', aliases: ['giriş', 'giris', 'giriş tarihi', 'check in', 'checkin', 'arrival'] },
  { key: 'checkOut', label: 'Çıkış', required: true, hint: 'GG.AA.YYYY', aliases: ['çıkış', 'cikis', 'çıkış tarihi', 'check out', 'checkout', 'departure'] },
  { key: 'adults', label: 'Yetişkin', required: true, aliases: ['yetişkin', 'yetiskin', 'yetişkin sayısı', 'adult', 'adults', 'pax'] },
  { key: 'children', label: 'Çocuk', aliases: ['çocuk', 'cocuk', 'çocuk sayısı', 'child', 'children'] },
  { key: 'total', label: 'Toplam tutar', required: true, hint: 'Konaklamanın toplam fiyatı (eski sistemdeki gibi)', aliases: ['tutar', 'toplam', 'toplam tutar', 'fiyat', 'total', 'amount', 'price'] },
  { key: 'agency', label: 'Acente', hint: 'Boşsa doğrudan satış', aliases: ['acente', 'acenta', 'agency', 'tour operator', 'kaynak'] },
  { key: 'notes', label: 'Not', aliases: ['not', 'notlar', 'açıklama', 'notes'] },
]);

/**
 * Alanlar ve dosya başlığı eş anlamlıları (26'nın sihirbazıyla aynı biçim: `{ key, label, required, aliases, hint }`).
 * Misafir alanları misafir yüklemesiyle aynı; rezervasyonda misafir bilgisi satırın içinde.
 */
export const MIGRATION_FIELDS = Object.freeze({
  // Misafir alanları misafir yüklemesinin (26) alanlarıdır (eş anlamlılar dahil; etiketler göçte yok) + kaynak no.
  GUESTS: Object.freeze([
    { key: 'sourceRef', label: 'Kaynak misafir no', required: true, hint: 'Eski sistemdeki misafir / kart numarası', aliases: ['misafir no', 'kart no', 'müşteri no', 'guest id', 'guest no', 'id'] },
    ...IMPORT_FIELDS.GUESTS.filter((field) => field.key !== 'tags'),
  ]),
  RESERVATIONS: RESERVATION_FIELDS,
  IN_HOUSE: Object.freeze([
    ...RESERVATION_FIELDS.slice(0, 6),
    { key: 'roomNumber', label: 'Oda no', required: true, hint: 'Misafirin şu an kaldığı oda (bizdeki oda numarası)', aliases: ['oda', 'oda no', 'oda numarası', 'room', 'room no', 'room number'] },
    { key: 'balance', label: 'Açık bakiye', required: true, hint: 'Eski sistemde folyonun kesme günündeki bakiyesi (harcama − ödeme; fazla ödeme eksi)', aliases: ['bakiye', 'açık bakiye', 'folyo bakiyesi', 'kalan', 'balance', 'open balance'] },
    ...RESERVATION_FIELDS.slice(6),
  ]),
  // Acente cari bakiyesi (kesme günü): muhasebeye cari açılış fişi olarak. Kaynak no = eski sistemdeki acente adı / kodu.
  AGENCY_BALANCES: Object.freeze([
    { key: 'sourceRef', label: 'Acente', required: true, hint: 'Eski sistemdeki acente adı ya da kodu; kod eşleştirmede bizdeki acenteye bağlanır', aliases: ['acente', 'acenta', 'acente adı', 'acente kodu', 'agency', 'cari', 'cari adı', 'firma'] },
    { key: 'balance', label: 'Bakiye', required: true, hint: 'Artı: acente bize borçlu (alacağımız); eksi: biz borçluyuz', aliases: ['bakiye', 'cari bakiye', 'borç', 'balance', 'tutar'] },
    { key: 'dueDate', label: 'Vade', hint: 'GG.AA.YYYY (boşsa vadesiz)', aliases: ['vade', 'vade tarihi', 'due date'] },
  ]),
  // Portföydeki alınan / ödenmemiş verilen çek ve senetler (kesme günü). Cari, ön muhasebedeki cariye eşlenir.
  INSTRUMENTS: Object.freeze([
    { key: 'sourceRef', label: 'Çek / senet no', required: true, aliases: ['çek no', 'senet no', 'seri no', 'belge no', 'cheque no', 'number', 'no'] },
    { key: 'kind', label: 'Tür', required: true, hint: 'Çek ya da Senet', aliases: ['tür', 'tip', 'çek / senet', 'kind', 'type'] },
    { key: 'direction', label: 'Yön', required: true, hint: 'Alınan ya da Verilen', aliases: ['yön', 'alınan / verilen', 'direction'] },
    { key: 'account', label: 'Cari', required: true, hint: 'Alınan: kimden; verilen: kime (eski sistemdeki ad / kod)', aliases: ['cari', 'cari adı', 'firma', 'müşteri', 'acente', 'tedarikçi', 'account'] },
    { key: 'amount', label: 'Tutar', required: true, aliases: ['tutar', 'meblağ', 'amount'] },
    { key: 'dueDate', label: 'Vade', required: true, hint: 'GG.AA.YYYY', aliases: ['vade', 'vade tarihi', 'due date'] },
    { key: 'bankName', label: 'Banka', hint: 'Çekte zorunlu', aliases: ['banka', 'çek bankası', 'bank'] },
    { key: 'branch', label: 'Şube', aliases: ['şube', 'branch'] },
    { key: 'drawer', label: 'Keşideci / borçlu', aliases: ['keşideci', 'borçlu', 'drawer'] },
    { key: 'treasury', label: 'Ödeneceği banka hesabı', hint: 'Verilen çekte zorunlu (eski sistemdeki banka hesabı adı)', aliases: ['banka hesabı', 'ödeme hesabı', 'hesap'] },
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

/** Eksi olabilen tutar ("-1.250,50" → "-1250.50"): fazla ödenmiş folyonun bakiyesi eksidir. */
const signedAmount = (label) =>
  cell
    .transform((value) => {
      const negative = value.startsWith('-');
      const text = IMPORT_CELLS.amount(label).safeParse(negative ? value.slice(1) : value);
      return { negative, ok: text.success, value: text.success ? text.data : null };
    })
    .refine((parsed) => parsed.ok && parsed.value !== null, { message: `${label} geçersiz (ör. 1250,50 ya da -300)` })
    .transform((parsed) => (parsed.negative && Number(parsed.value) !== 0 ? `-${parsed.value}` : parsed.value));

/** Acente bakiyesinin satırı. */
const agencyBalanceSchema = z.object({
  sourceRef: requiredText(120, 'Acente').transform((value) => value.trim()),
  balance: signedAmount('Bakiye'),
  dueDate: IMPORT_CELLS.optionalDay('Vade'),
});

const INSTRUMENT_KIND_WORDS = Object.freeze({ CEK: 'CHEQUE', CHEQUE: 'CHEQUE', SENET: 'NOTE', NOTE: 'NOTE' });
const INSTRUMENT_DIRECTION_WORDS = Object.freeze({ ALINAN: 'RECEIVED', ALINDI: 'RECEIVED', RECEIVED: 'RECEIVED', VERILEN: 'ISSUED', VERILDI: 'ISSUED', ISSUED: 'ISSUED' });

/** Çek / senet satırı. */
const instrumentSchema = z
  .object({
    sourceRef: requiredText(40, 'Çek / senet no').transform((value) => value.trim()),
    kind: cell.transform((value) => INSTRUMENT_KIND_WORDS[foldName(value)] ?? null).refine((value) => value !== null, { message: 'Tür Çek ya da Senet olmalı' }),
    direction: cell.transform((value) => INSTRUMENT_DIRECTION_WORDS[foldName(value)] ?? null).refine((value) => value !== null, { message: 'Yön Alınan ya da Verilen olmalı' }),
    account: requiredText(120, 'Cari').transform((value) => value.trim()),
    amount: amount('Tutar', { required: true, min: 0.01 }),
    dueDate: requiredDay('Vade'),
    bankName: optionalText(80, 'Banka'),
    branch: optionalText(80, 'Şube'),
    drawer: optionalText(120, 'Keşideci / borçlu'),
    treasury: optionalText(120, 'Ödeneceği banka hesabı').transform((value) => (value ? value.trim() : null)),
  })
  .superRefine((row, ctx) => {
    if (row.amount === null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Tutar boş' });
    if (row.kind === 'CHEQUE' && !row.bankName) ctx.addIssue({ code: 'custom', path: ['bankName'], message: 'Çekin bankası zorunlu' });
    if (row.kind === 'CHEQUE' && row.direction === 'ISSUED' && !row.treasury) ctx.addIssue({ code: 'custom', path: ['treasury'], message: 'Verilen çekin ödeneceği banka hesabı zorunlu' });
  });

/** İçerideki konaklamanın ek alanları. */
const inHouseExtraSchema = z.object({
  roomNumber: requiredText(20, 'Oda no').transform((value) => value.trim()),
  balance: signedAmount('Açık bakiye'),
});

/** @param {import('zod').ZodError} error */
const issuesOf = (error) => error.issues.map((issue) => ({ field: String(issue.path[0] ?? ''), message: issue.message }));

/**
 * Yüklenen satırı denetler. Misafir satırı misafir yüklemesinin şemasıyla (26) + kaynak no; rezervasyon kendi şemasıyla.
 * Aynı alana birden çok mesaj gelirse ilki kalır.
 * @param {string} entity @param {Record<string, unknown>} raw
 * @returns {{ data: any, errors: Array<{ field: string, message: string }> }}
 */
export function parseMigrationRow(entity, raw) {
  const schemas = { GUESTS: [refSchema, guestImportRowSchema], RESERVATIONS: [migrationReservationRowSchema], IN_HOUSE: [migrationReservationRowSchema, inHouseExtraSchema], AGENCY_BALANCES: [agencyBalanceSchema], INSTRUMENTS: [instrumentSchema] }[entity];
  const parts = schemas.map((schema) => schema.safeParse(raw));
  const errors = parts.flatMap((part) => (part.success ? [] : issuesOf(part.error)));
  const fields = new Set();
  const unique = errors.filter((error) => !fields.has(error.field) && fields.add(error.field));
  if (unique.length) return { data: null, errors: unique };
  return { data: Object.assign({}, ...parts.map((part) => part.data)), errors: [] };
}

/** Satırın hangi alanı hangi eşleme alanına bağlı. */
const STAY_MAPPED_FIELDS = Object.freeze({ roomType: 'ROOM_TYPE', board: 'BOARD', agency: 'AGENCY' });
export const MIGRATION_MAPPED_FIELDS = Object.freeze({ RESERVATIONS: STAY_MAPPED_FIELDS, IN_HOUSE: STAY_MAPPED_FIELDS, AGENCY_BALANCES: Object.freeze({ sourceRef: 'AGENCY' }), INSTRUMENTS: Object.freeze({ account: 'ACCOUNT', treasury: 'TREASURY' }) });

const DAY_MS = 86_400_000;
const nightsBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * İçerideki konaklamanın bizdeki kısmı: kesme gününden çıkışa kalan geceler ve toplam tutarın bu gecelere düşen payı
 * (gece başı eşit; kuruş yuvarlaması son geceye kalır gibi toplamda kayıp olmaz). Kesme günü girişten önceyse ya da
 * çıkış kesme gününden sonra değilse null (içeride değil).
 * @param {{ checkIn: string, checkOut: string, total: string }} stay @param {string} cutover "YYYY-AA-GG" (otelin bugünü)
 * @returns {{ checkIn: string, nights: number, totalNights: number, amount: string } | null}
 */
export function inHouseRemaining(stay, cutover) {
  if (stay.checkIn > cutover || stay.checkOut <= cutover) return null;
  const totalNights = nightsBetween(stay.checkIn, stay.checkOut);
  const nights = nightsBetween(cutover, stay.checkOut);
  const totalMinor = Math.round(Number(stay.total) * 100);
  const minor = nights === totalNights ? totalMinor : Math.round((totalMinor * nights) / totalNights);
  return { checkIn: cutover, nights, totalNights, amount: (minor / 100).toFixed(2) };
}

/**
 * Kaynak kodu için eşleşme önerisi: oda tipi / acente kod ya da adla (büyük-küçük harf, Türkçe karakter duyarsız),
 * pansiyon kod ya da adla. Bulunamazsa null (kullanıcı seçer).
 * @param {string} domain
 * @param {string} sourceCode
 * @param {Array<{ id: string, code?: string | null, name: string }>} targets oda tipleri ya da acenteler (pansiyonda boş)
 * @returns {string | null} oda tipi / acente kimliği ya da pansiyon kodu
 */
export function suggestMigrationTarget(domain, sourceCode, targets = []) {
  if (domain === 'BOARD') {
    // Kaynak kod büyük harfe çevrilmiş olabilir ("YARIM_PANSIYON"): ad karşılaştırması dil bağımsız anahtarla.
    const folded = foldName(sourceCode);
    return boardOf(sourceCode) ?? BOARD_TYPES.find((code) => foldName(BOARD_TYPE_LABELS[code].split('—').at(-1)) === folded) ?? null;
  }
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
