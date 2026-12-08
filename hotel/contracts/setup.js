import { z } from 'zod';
import { MODULE_KEYS, effectiveModules, getModule, isModuleKey, missingDependencies, moduleName } from './modules.js';
import { TIME_PATTERN, dateField, decimalField } from './fields.js';
import { ROLES } from './permissions.js';
import { roomTypeInputSchema } from './settings.js';

/**
 * İlk kurulum sihirbazı (modül 105): tesis türü şablonları, oda aralığı çözücü ve modül seçimi denetimi.
 *
 * Şablonlar kodda sürümlüdür (veri değil; olay kataloğu ve modül kataloğu gibi) — sihirbaz bunları başlangıç değeri olarak
 * doldurur, kullanıcı her adımda değiştirir. Fiyatlar ve vergi oranları ÖRNEKTİR: kurulumdan sonra otelin kendi
 * rakamlarıyla değişir, yasal oranlar kurulumda mali müşavirle teyit edilmelidir. Bu dosya tarayıcıda da çalışır.
 */

/** Sihirbazın adımları (sırayla). Oda tipi ve odalar tek adımda: oda grubu bir oda tipine bağlanır. */
export const SETUP_STEPS = Object.freeze(['TYPE', 'HOTEL', 'ROOMS', 'SEASONS', 'USERS', 'MODULES', 'SUMMARY']);

/** Girdi alan adımlar (özet yalnız okunur). */
export const SETUP_INPUT_STEPS = Object.freeze(SETUP_STEPS.filter((step) => step !== 'SUMMARY'));

/** Sihirbazda bir seferde kurulacak en çok oda (daha büyüğü Excel yüklemesiyle ya da sonradan eklenir). */
export const SETUP_MAX_ROOMS = 500;

const KDV = Object.freeze({ name: 'KDV', rate: 10, isIncluded: true, appliesTo: Object.freeze(['ROOM', 'FNB']) });
const freezeAll = (list) => Object.freeze(list.map((item) => Object.freeze(item)));

/**
 * @typedef {{
 *   key: string, label: string, description: string, vertical: string, checkInTime: string, checkOutTime: string,
 *   roomTypes: readonly { code: string, name: string, capacityAdults: number, capacityChildren: number, basePrice: number, description?: string }[],
 *   seasons: readonly { name: string, from: string, to: string, multiplier: number }[],
 *   taxes: readonly { name: string, rate: number, isIncluded: boolean, appliesTo: readonly string[] }[],
 *   suggestedModules: readonly string[],
 * }} SetupTemplate
 */

/** @type {readonly SetupTemplate[]} */
export const SETUP_TEMPLATES = Object.freeze(
  freezeAll([
    {
      key: 'BOUTIQUE',
      label: 'Butik otel',
      description: 'Az odalı, kişisel hizmetli otel: online satış, temassız check-in ve temel işletme.',
      vertical: 'HOTEL',
      checkInTime: '14:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: 'STD', name: 'Standart oda', capacityAdults: 2, capacityChildren: 1, basePrice: 2200 },
        { code: 'DLX', name: 'Deluxe oda', capacityAdults: 2, capacityChildren: 1, basePrice: 3000 },
        { code: 'SUITE', name: 'Süit', capacityAdults: 3, capacityChildren: 1, basePrice: 4500 },
      ]),
      seasons: freezeAll([
        { name: 'Yaz', from: '06-15', to: '09-15', multiplier: 1.4 },
        { name: 'Yılbaşı', from: '12-20', to: '01-05', multiplier: 1.6 },
      ]),
      taxes: freezeAll([KDV]),
      suggestedModules: ['messaging', 'housekeeping', 'reports', 'kbs', 'invoicing', 'guest-portal', 'channel-manager', 'payment-gateway'],
    },
    {
      key: 'CITY',
      label: 'Şehir oteli',
      description: 'İş ve kısa konaklama ağırlıklı otel: acente, kanal yönetimi, restoran ve gün içi operasyon.',
      vertical: 'HOTEL',
      checkInTime: '14:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: 'STD', name: 'Standart oda', capacityAdults: 2, capacityChildren: 1, basePrice: 2000 },
        { code: 'TWIN', name: 'İki yataklı oda', capacityAdults: 2, capacityChildren: 0, basePrice: 2000 },
        { code: 'DLX', name: 'Deluxe oda', capacityAdults: 2, capacityChildren: 1, basePrice: 2800 },
        { code: 'JSUITE', name: 'Junior süit', capacityAdults: 3, capacityChildren: 1, basePrice: 3800 },
      ]),
      seasons: freezeAll([{ name: 'Fuar ve yoğun dönem', from: '09-15', to: '11-15', multiplier: 1.25 }]),
      taxes: freezeAll([KDV]),
      suggestedModules: [
        'messaging', 'conversational-booking', 'booking-engine', 'housekeeping', 'maintenance', 'reports', 'kbs', 'invoicing',
        'guest-portal', 'channel-manager', 'payment-gateway', 'agencies', 'pos',
      ],
    },
    {
      key: 'RESORT',
      label: 'Resort / tatil köyü',
      description: 'Büyük, her şey dahil tesis: mutfak, stok, spa, etkinlik, dinamik fiyat ve geniş acente ağı.',
      vertical: 'HOTEL',
      checkInTime: '14:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: 'STD', name: 'Standart oda', capacityAdults: 2, capacityChildren: 2, basePrice: 3500 },
        { code: 'FAM', name: 'Aile odası', capacityAdults: 4, capacityChildren: 2, basePrice: 5200 },
        { code: 'SEA', name: 'Deniz manzaralı oda', capacityAdults: 2, capacityChildren: 1, basePrice: 4200 },
        { code: 'SUITE', name: 'Süit', capacityAdults: 4, capacityChildren: 2, basePrice: 7500 },
      ]),
      seasons: freezeAll([
        { name: 'Ara sezon', from: '05-01', to: '06-14', multiplier: 1.1 },
        { name: 'Yüksek sezon', from: '06-15', to: '09-15', multiplier: 1.6 },
        { name: 'Sonbahar', from: '09-16', to: '10-31', multiplier: 1.1 },
        { name: 'Yılbaşı', from: '12-20', to: '01-05', multiplier: 1.5 },
      ]),
      taxes: freezeAll([KDV]),
      suggestedModules: [
        'messaging', 'conversational-booking', 'booking-engine', 'housekeeping', 'maintenance', 'extras', 'reports', 'budget', 'kbs',
        'invoicing', 'guest-portal', 'channel-manager', 'dynamic-pricing', 'payment-gateway', 'agencies', 'promotions', 'banquet',
        'recipes', 'pos', 'stock', 'purchasing', 'spa', 'loyalty', 'surveys', 'devices',
      ],
    },
    {
      key: 'DORMITORY',
      label: 'Öğrenci yurdu',
      description: 'Yatak bazında yurt: dönemlik kayıt ve taksit, giriş-çıkış, yoklama ve yemek listesi.',
      vertical: 'DORMITORY',
      checkInTime: '14:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: 'ODA2', name: '2 kişilik oda', capacityAdults: 2, capacityChildren: 0, basePrice: 450 },
        { code: 'ODA4', name: '4 kişilik oda', capacityAdults: 4, capacityChildren: 0, basePrice: 350 },
      ]),
      seasons: freezeAll([]),
      taxes: freezeAll([KDV]),
      suggestedModules: ['dormitory', 'messaging', 'housekeeping', 'maintenance', 'reports', 'kbs', 'invoicing', 'accounting'],
    },
    {
      key: 'MARINA',
      label: 'Marina',
      description: 'Yat limanı: iskele planı, tekne ve bağlama sözleşmesi, sayaçlar ve kara hizmetleri.',
      vertical: 'MARINA',
      checkInTime: '12:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: 'B10', name: 'Bağlama yeri 10 m', capacityAdults: 4, capacityChildren: 0, basePrice: 1800 },
        { code: 'B15', name: 'Bağlama yeri 15 m', capacityAdults: 6, capacityChildren: 0, basePrice: 2800 },
      ]),
      seasons: freezeAll([{ name: 'Yaz sezonu', from: '06-01', to: '09-30', multiplier: 1.5 }]),
      taxes: freezeAll([KDV]),
      suggestedModules: ['marina', 'maintenance', 'reports', 'kbs', 'invoicing', 'accounting', 'messaging'],
    },
    {
      key: 'APARTMENT',
      label: 'Apart / rezidans',
      description: 'Kiralık daireler: aylık kira, aidat ve sayaç dönemi, kiracı portalı.',
      vertical: 'APARTMENT',
      checkInTime: '14:00',
      checkOutTime: '12:00',
      roomTypes: freezeAll([
        { code: '1P1', name: '1+1 daire', capacityAdults: 2, capacityChildren: 1, basePrice: 1500 },
        { code: '2P1', name: '2+1 daire', capacityAdults: 4, capacityChildren: 2, basePrice: 2200 },
        { code: '3P1', name: '3+1 daire', capacityAdults: 6, capacityChildren: 2, basePrice: 3000 },
      ]),
      seasons: freezeAll([]),
      taxes: freezeAll([KDV]),
      suggestedModules: ['apartment', 'messaging', 'housekeeping', 'maintenance', 'reports', 'kbs', 'invoicing', 'accounting', 'guest-portal'],
    },
  ]),
);

const TEMPLATE_BY_KEY = new Map(SETUP_TEMPLATES.map((template) => [template.key, template]));

/** @param {string} key @returns {SetupTemplate | null} */
export function setupTemplate(key) {
  return TEMPLATE_BY_KEY.get(key) ?? null;
}

/* ─────────────── Oda aralığı ─────────────── */

const RANGE_TOKEN = /^([A-Za-z]*)(\d+)(?:\s*[-–—]\s*([A-Za-z]*)(\d+))?$/;

/** @param {number} number */
function floorOf(number) {
  return number >= 100 ? Math.floor(number / 100) : 1;
}

/**
 * "101-120, 205" gibi bir metni oda numaralarına açar. Kat, `options.floor` verilmedikçe numaradan çıkar (yüzler
 * basamağı; 100 altı 1). Başında sıfır varsa genişlik korunur (001-003); harf öneki iki uçta aynı olmalı (A101-A110).
 * Aralık açılmadan önce sayılır: aşırı büyük girdi belleği şişirmez.
 *
 * @param {string} text
 * @param {{ floor?: number, max?: number }} [options]
 * @returns {{ rooms: { number: string, floor: number }[], error: string | null }}
 */
export function parseRoomRanges(text, { floor, max = SETUP_MAX_ROOMS } = {}) {
  const fail = (error) => ({ rooms: [], error });
  const tokens = String(text ?? '')
    .split(/[,;\n]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return fail('Oda aralığı boş');

  /** @type {{ prefix: string, from: number, to: number, width: number }[]} */
  const ranges = [];
  let total = 0;
  for (const token of tokens) {
    const match = RANGE_TOKEN.exec(token);
    if (!match) return fail(`Geçersiz parça: ${token}`);
    const [, prefix, startDigits, endPrefix, endDigits] = match;
    const from = Number(startDigits);
    const to = endDigits === undefined ? from : Number(endDigits);
    if (endDigits !== undefined && endPrefix !== '' && endPrefix !== prefix) return fail(`Aralığın iki ucunun öneki aynı olmalı: ${token}`);
    if (to < from) return fail(`Aralık ters: ${token}`);
    total += to - from + 1;
    if (total > max) return fail(`En fazla ${max} oda kurulabilir`);
    const width = startDigits.length > 1 && startDigits.startsWith('0') ? startDigits.length : 0;
    ranges.push({ prefix, from, to, width });
  }

  const seen = new Set();
  const rooms = [];
  for (const { prefix, from, to, width } of ranges) {
    for (let value = from; value <= to; value += 1) {
      const number = `${prefix}${width ? String(value).padStart(width, '0') : value}`;
      if (seen.has(number)) return fail(`Oda numarası tekrar ediyor: ${number}`);
      seen.add(number);
      rooms.push({ number, floor: floor ?? floorOf(value) });
    }
  }
  return { rooms, error: null };
}

/* ─────────────── Modül seçimi ─────────────── */

/**
 * Sihirbazda seçilen modüller bu tesis türüyle kurulabilir mi? Bilinmeyen anahtar, bağımlılığı eksik modül ve başka tesis
 * türüne ait modül sorundur. Çekirdek modüller her zaman açıktır (seçilmesi gerekmez).
 *
 * @param {string} vertical
 * @param {Iterable<string>} keys seçilen (çekirdek dışı) modüller
 * @returns {Array<{ code: 'UNKNOWN_MODULE' | 'MISSING_DEPENDENCY' | 'WRONG_VERTICAL', module: string, missing?: string[], message: string }>}
 */
export function setupModuleProblems(vertical, keys) {
  const selected = [...keys];
  const problems = [];
  for (const key of selected) {
    if (!isModuleKey(key)) problems.push({ code: 'UNKNOWN_MODULE', module: key, message: `Bilinmeyen modül: ${key}` });
  }
  for (const key of selected) {
    const required = getModule(key)?.vertical ?? null;
    if (required && required !== vertical) {
      problems.push({ code: 'WRONG_VERTICAL', module: key, message: `${moduleName(key)} bu tesis türünde kurulamaz` });
    }
  }
  const effective = effectiveModules({ extraModules: selected.filter((key) => MODULE_KEYS.includes(key)) });
  for (const { module, missing } of missingDependencies(effective)) {
    problems.push({
      code: 'MISSING_DEPENDENCY',
      module,
      missing,
      message: `${moduleName(module)} için önce şu modül(ler) gerekli: ${missing.map(moduleName).join(', ')}`,
    });
  }
  return problems;
}

/* ─────────────── Oda tipleri + odalar adımı ─────────────── */

const roomGroupSchema = z.object({
  roomTypeCode: z.string({ error: 'Oda tipi seçin' }).trim().toUpperCase().min(1, 'Oda tipi seçin'),
  range: z.string({ error: 'Oda aralığı zorunlu' }),
  floor: z.coerce.number().int('Kat tam sayı olmalı').min(-5, 'Kat en az -5').max(100, 'Kat en çok 100').optional(),
});

/**
 * Sihirbazın "oda tipleri ve odalar" adımı. Çıktıya `rooms` eklenir: [{ number, floor, roomTypeCode }] — oda numaraları
 * gruplar arasında da tekil olmalı.
 */
export const setupRoomsStepSchema = z
  .object({
    roomTypes: z.array(roomTypeInputSchema).min(1, 'En az bir oda tipi gerekli').max(50, 'En fazla 50 oda tipi'),
    // Boş olabilir: yurt ve marinada odalar kendi ekranında açılır (`setupRoomsProblem` türe göre denetler).
    groups: z.array(roomGroupSchema).max(100, 'En fazla 100 oda grubu'),
  })
  .transform((value, ctx) => {
    const codes = new Set();
    for (const [index, type] of value.roomTypes.entries()) {
      if (codes.has(type.code)) {
        ctx.addIssue({ code: 'custom', path: ['roomTypes', index, 'code'], message: `Oda tipi kodu tekrar ediyor: ${type.code}` });
      }
      codes.add(type.code);
    }

    const numbers = new Set();
    const rooms = [];
    for (const [index, group] of value.groups.entries()) {
      if (!codes.has(group.roomTypeCode)) {
        ctx.addIssue({ code: 'custom', path: ['groups', index, 'roomTypeCode'], message: `Tanımsız oda tipi: ${group.roomTypeCode}` });
        continue;
      }
      const parsed = parseRoomRanges(group.range, { floor: group.floor });
      if (parsed.error) {
        ctx.addIssue({ code: 'custom', path: ['groups', index, 'range'], message: parsed.error });
        continue;
      }
      for (const room of parsed.rooms) {
        if (numbers.has(room.number)) {
          ctx.addIssue({ code: 'custom', path: ['groups', index, 'range'], message: `Oda numarası başka grupta da var: ${room.number}` });
          return z.NEVER;
        }
        numbers.add(room.number);
        rooms.push({ ...room, roomTypeCode: group.roomTypeCode });
      }
    }
    if (rooms.length > SETUP_MAX_ROOMS) {
      ctx.addIssue({ code: 'custom', path: ['groups'], message: `En fazla ${SETUP_MAX_ROOMS} oda kurulabilir` });
      return z.NEVER;
    }
    return { ...value, rooms };
  });

/**
 * Yurt yatakları (oda + harf, cinsiyet) ve marina bağlama yerleri (iskele, boy / en) kendi ekranlarında açılır; sihirbazın
 * açacağı düz odalar o planlarda görünmez ama ön büroda satılabilir sayılırdı. Bu türlerde sihirbaz yalnız tipleri kurar.
 */
const VERTICALS_WITH_OWN_ROOMS = Object.freeze({ DORMITORY: 'Yurt › Odalar ve yataklar', MARINA: 'Marina › İskeleler ve yerler' });

/** Sihirbaz bu türde oda numarası açar mı? @param {string} vertical */
export const setupOpensRooms = (vertical) => !Object.hasOwn(VERTICALS_WITH_OWN_ROOMS, vertical);

/**
 * Oda adımının türe göre sorunu (yoksa `null`).
 * @param {string} vertical @param {readonly unknown[]} rooms `setupRoomsStepSchema` çıktısının odaları
 */
export function setupRoomsProblem(vertical, rooms) {
  if (setupOpensRooms(vertical)) return rooms.length === 0 ? 'En az bir oda grubu gerekli' : null;
  return rooms.length > 0 ? `Bu türde odalar sihirbazda açılmaz; kurulumdan sonra ${VERTICALS_WITH_OWN_ROOMS[vertical]} ekranından açın` : null;
}

/* ─────────────── Sezon ─────────────── */

/** @param {number} year @param {number} month 1–12 @param {number} day */
function clampedDay(year, month, day) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** @param {string} monthDay "AA-GG" */
function splitMonthDay(monthDay) {
  const [month, day] = monthDay.split('-').map(Number);
  return { month, day };
}

/**
 * Şablonun "AA-GG" sezonlarını verilen yılın tarihlerine açar. Yılı aşan sezon (20 Aralık – 5 Ocak) o yılın başındaki ve
 * sonundaki iki parçaya bölünür. 29 Şubat artık olmayan yılda 28 Şubat olur.
 *
 * @param {readonly { name: string, from: string, to: string, multiplier: number }[]} seasons
 * @param {number} year
 * @returns {{ name: string, startDate: string, endDate: string, multiplier: number }[]}
 */
export function expandSeasons(seasons, year) {
  const rows = [];
  for (const season of seasons) {
    const from = splitMonthDay(season.from);
    const to = splitMonthDay(season.to);
    const { name, multiplier } = season;
    if (season.from <= season.to) {
      rows.push({ name, startDate: clampedDay(year, from.month, from.day), endDate: clampedDay(year, to.month, to.day), multiplier });
    } else {
      rows.push({ name, startDate: `${year}-01-01`, endDate: clampedDay(year, to.month, to.day), multiplier });
      rows.push({ name, startDate: clampedDay(year, from.month, from.day), endDate: `${year}-12-31`, multiplier });
    }
  }
  return rows;
}

/* ─────────────── Adım girdileri ─────────────── */

const optionalText = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter`)
    .nullish()
    .transform((value) => (value ? value : null));

export const setupTypeStepSchema = z.object({
  templateKey: z.enum(SETUP_TEMPLATES.map((template) => template.key), { error: 'Tesis türü seçin' }),
});

export const setupHotelStepSchema = z.object({
  name: z.string({ error: 'Tesis adı zorunlu' }).trim().min(1, 'Tesis adı zorunlu').max(200, 'Tesis adı en fazla 200 karakter'),
  address: optionalText(500, 'Adres'),
  phone: optionalText(40, 'Telefon'),
  email: z
    .string()
    .trim()
    .max(200, 'E-posta en fazla 200 karakter')
    .nullish()
    .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), { message: 'E-posta adresi geçersiz' })
    .transform((value) => (value ? value : null)),
  /** Geçerliliği (IANA adı) sunucuda denetlenir. */
  timezone: z.string({ error: 'Saat dilimi zorunlu' }).trim().min(1, 'Saat dilimi zorunlu').max(64),
  currency: z.string({ error: 'Para birimi zorunlu' }).trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Para birimi 3 harfli kod olmalı'),
  checkInTime: z.string().regex(TIME_PATTERN, 'Giriş saati SS:DD olmalı'),
  checkOutTime: z.string().regex(TIME_PATTERN, 'Çıkış saati SS:DD olmalı'),
});

const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const monthDayField = z.string({ error: 'Tarih zorunlu' }).regex(MONTH_DAY, 'Tarih AA-GG olmalı (ör. 06-15)');

/** Gün aralıkları çakışıyor mu? ("YYYY-AA-GG" metinleri sözlük sırasıyla karşılaştırılır.) */
function firstOverlap(rows) {
  const sorted = [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].startDate <= sorted[index - 1].endDate) return [sorted[index - 1], sorted[index]];
  }
  return null;
}

/**
 * Sezon adımı: şablondaki "AA-GG" sezonlar verilen yıla açılır (`rows`); sezonlar birbiriyle çakışamaz (veritabanında da
 * `Season_no_overlap` kısıtı var; burada kullanıcıya önceden söylenir).
 */
export const setupSeasonsStepSchema = z
  .object({
    year: z.coerce.number({ error: 'Yıl sayı olmalı' }).int('Yıl tam sayı olmalı').min(2020, 'Yıl en az 2020').max(2100, 'Yıl en çok 2100'),
    seasons: z
      .array(
        z.object({
          name: z.string({ error: 'Sezon adı zorunlu' }).trim().min(1, 'Sezon adı zorunlu').max(100, 'Sezon adı en fazla 100 karakter'),
          from: monthDayField,
          to: monthDayField,
          multiplier: decimalField({ scale: 3, min: 0.001, max: 100, label: 'Çarpan' }).transform(Number),
        }),
      )
      .max(20, 'En fazla 20 sezon'),
  })
  .transform((value, ctx) => {
    const rows = expandSeasons(value.seasons, value.year);
    const clash = firstOverlap(rows);
    if (clash) {
      ctx.addIssue({ code: 'custom', path: ['seasons'], message: `"${clash[0].name}" ve "${clash[1].name}" sezonları çakışıyor` });
      return z.NEVER;
    }
    return { ...value, rows };
  });

/** Sihirbazda açılacak personel hesapları (en çok 20). Parolayı sunucu üretir; yalnız kurulum sonucunda bir kez görünür. */
export const SETUP_MAX_USERS = 20;

export const setupUsersStepSchema = z
  .object({
    users: z
      .array(
        z.object({
          name: z.string({ error: 'Ad soyad zorunlu' }).trim().min(2, 'Ad soyad en az 2 karakter').max(120, 'Ad soyad en fazla 120 karakter'),
          email: z.string({ error: 'E-posta zorunlu' }).trim().toLowerCase().max(200, 'E-posta en fazla 200 karakter').email('E-posta adresi geçersiz'),
          role: z.enum(ROLES, { error: 'Rol seçin' }),
        }),
      )
      .max(SETUP_MAX_USERS, `En fazla ${SETUP_MAX_USERS} kullanıcı`),
  })
  .transform((value, ctx) => {
    const seen = new Set();
    for (const [index, user] of value.users.entries()) {
      if (seen.has(user.email)) {
        ctx.addIssue({ code: 'custom', path: ['users', index, 'email'], message: `E-posta tekrar ediyor: ${user.email}` });
        return z.NEVER;
      }
      seen.add(user.email);
    }
    return value;
  });

export const setupModulesStepSchema = z.object({
  modules: z
    .array(z.string().trim().min(1).max(60), { error: 'Modül listesi gerekli' })
    .max(100, 'En fazla 100 modül')
    .transform((keys) => [...new Set(keys)]),
});

/** Adım anahtarı → girdi şeması. */
export const SETUP_STEP_SCHEMAS = Object.freeze({
  TYPE: setupTypeStepSchema,
  HOTEL: setupHotelStepSchema,
  ROOMS: setupRoomsStepSchema,
  SEASONS: setupSeasonsStepSchema,
  USERS: setupUsersStepSchema,
  MODULES: setupModulesStepSchema,
});

export const setupStepParamSchema = z.object({ step: z.enum(SETUP_INPUT_STEPS, { error: 'Bilinmeyen adım' }) });
export const setupSessionParamSchema = z.object({ sessionId: z.string().uuid('Geçersiz kurulum oturumu') });

/** Adım kaydı gövdesi: girdi adıma göre ayrıca doğrulanır (sunucuda `SETUP_STEP_SCHEMAS`). */
export const setupStepSaveSchema = z.object({
  data: z.record(z.string(), z.unknown(), { error: 'Adım girdisi gerekli' }),
  expectedUpdatedAt: dateField.optional(),
});
