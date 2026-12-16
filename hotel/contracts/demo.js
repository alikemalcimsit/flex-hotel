import { z } from 'zod';
import { DORM_MAX_BEDS_PER_ROOM } from './dormitory.js';
import { MARINA_MAX_BERTHS_PER_PIER } from './marina.js';
import { SETUP_TEMPLATES, setupOpensRooms, setupTemplate } from './setup.js';

/**
 * Self-servis demo (modül 105): potansiyel müşterinin sitemizden açtığı, örnek veriyle dolu, yalıtılmış ve süreli deneme
 * oteli. Bu dosya tarayıcıda da çalışır (site formu + platform paneli).
 */

export const DEMO_TTL_DAYS = 14;
/** Süre bittikten bu kadar gün sonra kişisel veri anonimleştirilir (KVKK). */
export const DEMO_PURGE_AFTER_DAYS = 30;
/** Süre bitimine bu kadar gün kala hatırlatma e-postası (büyükten küçüğe). */
export const DEMO_NOTICE_DAYS = Object.freeze([3, 1]);
export const DEMO_VERIFY_TTL_HOURS = 24;
/** Aynı IP'den 24 saatte en çok talep. */
export const DEMO_MAX_REQUESTS_PER_IP_PER_DAY = 3;
/** Bir IP'nin aynı anda açık tutabileceği (doğrulanmamış + açık) demo sayısı. */
export const DEMO_MAX_OPEN_PER_IP = 2;
/** Aynı anda açık (süresi bitmemiş) demo sınırı varsayılanı; ayardan değişir. */
export const DEMO_DEFAULT_MAX_OPEN = 200;
/** Satış ekibinin tek seferde en çok uzatabileceği gün. */
export const DEMO_MAX_EXTEND_DAYS = 60;
export const DEMO_CODE_PREFIX = 'DEMO-';

/** Oda sayısı aralığı → örnek tesiste kurulacak oda sayısı. */
export const DEMO_ROOM_BANDS = Object.freeze(['1-10', '11-30', '31-60', '61+']);
const BAND_ROOMS = Object.freeze({ '1-10': 8, '11-30': 20, '31-60': 40, '61+': 60 });

export const DEMO_STATUSES = Object.freeze(['PENDING_VERIFICATION', 'PROVISIONED', 'EXPIRED', 'CONVERTED', 'CLOSED', 'PURGED']);

/** @param {string} band */
export const demoRoomCount = (band) => BAND_ROOMS[band] ?? BAND_ROOMS['11-30'];

const phoneField = z
  .string({ error: 'Telefon yazın' })
  .trim()
  .max(30, 'Telefon en fazla 30 karakter')
  .refine((value) => /^[+\d\s().-]+$/.test(value) && value.replace(/\D/g, '').length >= 7, { message: 'Telefon geçersiz' });

/**
 * Demo talebi. `website` görünmez tuzak alanıdır (insan doldurmaz); `challenge` işlem sorusunun çözümü; `kvkk` aydınlatma
 * metni onayı.
 */
/** E-posta gövdesine girer: satır sonu / denetim karakteri yok (kimlik avı metni, başlık enjeksiyonu). */
const singleLine = (value) => !/[\u0000-\u001f\u007f\u2028\u2029]/.test(value);

export const demoRequestSchema = z.object({
  name: z.string({ error: 'Ad soyad zorunlu' }).trim().min(2, 'Ad soyad en az 2 karakter').max(120, 'Ad soyad en fazla 120 karakter').refine(singleLine, 'Ad soyad tek satır olmalı'),
  email: z.string({ error: 'E-posta zorunlu' }).trim().toLowerCase().max(200, 'E-posta en fazla 200 karakter').email('E-posta adresi geçersiz'),
  phone: phoneField,
  hotelName: z.string({ error: 'Tesis adı zorunlu' }).trim().min(2, 'Tesis adı en az 2 karakter').max(200, 'Tesis adı en fazla 200 karakter').refine(singleLine, 'Tesis adı tek satır olmalı'),
  templateKey: z.enum(SETUP_TEMPLATES.map((template) => template.key), { error: 'Tesis türü seçin' }),
  roomsBand: z.enum(DEMO_ROOM_BANDS, { error: 'Oda sayısı aralığını seçin' }),
  source: z.string().trim().max(60).optional(),
  challenge: z.object({
    token: z.string({ error: 'Doğrulama eksik' }).min(10).max(200),
    nonce: z.string({ error: 'Doğrulama eksik' }).regex(/^\d{1,12}$/, 'Doğrulama geçersiz'),
  }),
  website: z.string().max(200).optional(),
  kvkk: z.literal(true, { error: 'Aydınlatma metnini onaylayın' }),
});

export const demoVerifySchema = z.object({
  token: z.string({ error: 'Bağlantı geçersiz' }).trim().min(20, 'Bağlantı geçersiz').max(120, 'Bağlantı geçersiz').regex(/^[A-Za-z0-9_-]+$/, 'Bağlantı geçersiz'),
});

/* ─────────────── Platform (satış ekibi) ─────────────── */

export const demoListQuerySchema = z.object({
  status: z.enum(DEMO_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const demoParamSchema = z.object({ demoId: z.string().uuid('Geçersiz demo talebi') });

export const demoExtendSchema = z.object({
  days: z.coerce.number({ error: 'Gün sayısı yazın' }).int('Gün tam sayı olmalı').min(1, 'En az 1 gün').max(DEMO_MAX_EXTEND_DAYS, `En fazla ${DEMO_MAX_EXTEND_DAYS} gün`),
});

/** Kalıcıya çevirme: yeni otelin kodu ve (isteğe bağlı) paket; paket verilmezse demo otelin lisansı kopyalanmaz → tam paket. */
export const demoConvertSchema = z.object({
  code: z.string({ error: 'Otel kodu zorunlu' }).trim().toUpperCase().min(3, 'Otel kodu en az 3 karakter').max(20, 'Otel kodu en fazla 20 karakter').regex(/^[A-Z0-9_-]+$/, 'Otel kodu yalnızca harf, rakam, - ve _ içerebilir'),
  packageId: z.string().uuid('Geçersiz paket').nullish().transform((value) => value ?? null),
});

/* ─────────────── Yaşam döngüsü ─────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Demonun şu anki evresi (saf).
 *
 * - `PENDING`: e-posta doğrulanmadı (otel yok).
 * - `ACTIVE`: giriş açık; `daysLeft` kalan tam gün (yukarı yuvarlanır), `notice` şu an gönderilmesi gereken hatırlatma eşiği
 *   (daha önce gönderilmemişse; atlanan eşikler tek hatırlatmaya iner — küçük olan geçerli).
 * - `EXPIRED`: süre bitti, giriş kapalı.
 * - `PURGE_DUE`: süre bitişinden `DEMO_PURGE_AFTER_DAYS` gün geçti; veri anonimleştirilmeli.
 * - `DONE`: dönüştürüldü / temizlendi; işlem gerekmez. Kapatılan (`CLOSED`) demonun bitişi kapatma anıdır: 30 gün sonra aynı
 *   temizlik kuralına girer (kapatılmış demonun kişisel verisi süresiz kalmaz).
 *
 * @param {{ status: string, expiresAt: Date | null, lastNoticeDays: number | null }} demo
 * @param {Date} now
 * @returns {{ phase: 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'PURGE_DUE' | 'DONE', daysLeft: number | null, notice: number | null }}
 */
export function demoPhase(demo, now = new Date()) {
  if (demo.status === 'PENDING_VERIFICATION') return { phase: 'PENDING', daysLeft: null, notice: null };
  if (demo.status === 'CONVERTED' || demo.status === 'PURGED') return { phase: 'DONE', daysLeft: null, notice: null };
  if (!demo.expiresAt) return { phase: 'DONE', daysLeft: null, notice: null };

  const remaining = demo.expiresAt.getTime() - now.getTime();
  if (remaining <= 0) {
    const overdue = now.getTime() - demo.expiresAt.getTime();
    return { phase: overdue >= DEMO_PURGE_AFTER_DAYS * DAY_MS ? 'PURGE_DUE' : 'EXPIRED', daysLeft: 0, notice: null };
  }
  const daysLeft = Math.ceil(remaining / DAY_MS);
  const due = [...DEMO_NOTICE_DAYS].sort((a, b) => a - b).find((days) => daysLeft <= days) ?? null;
  const alreadySent = demo.lastNoticeDays !== null && demo.lastNoticeDays !== undefined && demo.lastNoticeDays <= (due ?? Infinity);
  return { phase: 'ACTIVE', daysLeft, notice: due !== null && !alreadySent ? due : null };
}

/* ─────────────── Örnek tesis ─────────────── */

const ROOMS_PER_FLOOR = 10;

/**
 * Örnek tesisin oda grupları: `count` oda, şablonun oda tiplerine eşit paylaştırılır (kalan ilk tiplere). Numaralar kat
 * başına 10 oda (101-110, 201-210, …); oda tipi başına bitişik numara aralığı üretilir. `setupRoomsStepSchema`'ya girer.
 * Odasını kendi ekranında açan türlerde (yurt, marina) sihirbaz oda açmaz: boş döner, birimler `demoUnitPlan`'dan kurulur.
 *
 * @param {string} templateKey
 * @param {number} count
 * @returns {{ roomTypeCode: string, range: string }[]}
 */
export function demoRoomGroups(templateKey, count) {
  const template = setupTemplate(templateKey);
  if (!template || !setupOpensRooms(template.vertical)) return [];
  const types = template.roomTypes;
  const base = Math.floor(count / types.length);
  const extra = count % types.length;
  const numbers = (index) => 100 * (Math.floor(index / ROOMS_PER_FLOOR) + 1) + (index % ROOMS_PER_FLOOR) + 1;

  const groups = [];
  let cursor = 0;
  for (const [position, type] of types.entries()) {
    const size = base + (position < extra ? 1 : 0);
    const runs = [];
    for (let index = cursor; index < cursor + size; index += 1) {
      const number = numbers(index);
      const last = runs.at(-1);
      if (last && last.to + 1 === number && Math.floor(last.to / 100) === Math.floor(number / 100)) last.to = number;
      else runs.push({ from: number, to: number });
    }
    cursor += size;
    if (runs.length > 0) groups.push({ roomTypeCode: type.code, range: runs.map((run) => (run.from === run.to ? String(run.from) : `${run.from}-${run.to}`)).join(', ') });
  }
  return groups;
}

/** Örnek marinanın bağlama sınıfı ölçüleri (m, A): şablondaki sınıf kodu → yer ölçüsü. */
export const DEMO_BERTH_SIZES = Object.freeze({
  B10: Object.freeze({ maxLength: 10, maxBeam: 4, maxDraft: 2.5, powerAmps: 32 }),
  B15: Object.freeze({ maxLength: 15, maxBeam: 5, maxDraft: 3, powerAmps: 63 }),
});

/** Örnek yurtta oda cinsiyeti: ardışık iki oda aynı, sonra değişir (her iki tip de iki cinsiyette bulunur). */
const DEMO_DORM_GENDERS = Object.freeze(['FEMALE', 'MALE']);
const PIER_CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Odasını kendi ekranında açan türlerin örnek birimleri. `count` birim (yurtta yatak, marinada bağlama yeri) sayısıdır.
 * - Yurt: odalar sırayla şablonun tiplerinden, yatak sayısı tipin kişi sayısı (son oda kalan kadar); kat başına 10 oda.
 * - Marina: her bağlama sınıfına bir iskele (A, B, …; sınır aşılırsa yeni iskele), yerler 1'den numaralanır.
 * Diğer türlerde `null` (odalar sihirbazdan, `demoRoomGroups`).
 *
 * @param {string} templateKey @param {number} count
 * @returns {null
 *   | { kind: 'DORMITORY', rooms: { number: string, floor: number, gender: string, roomTypeCode: string, bedCount: number }[] }
 *   | { kind: 'MARINA', piers: { code: string, name: string, roomTypeCode: string, from: number, count: number, maxLength: number, maxBeam: number, maxDraft: number, powerAmps: number }[] }}
 */
export function demoUnitPlan(templateKey, count) {
  const template = setupTemplate(templateKey);
  if (!template || setupOpensRooms(template.vertical)) return null;
  const types = template.roomTypes;

  if (template.vertical === 'DORMITORY') {
    const rooms = [];
    for (let beds = 0, index = 0; beds < count; index += 1) {
      const type = types[index % types.length];
      const bedCount = Math.min(type.capacityAdults, DORM_MAX_BEDS_PER_ROOM, count - beds);
      rooms.push({
        number: String(100 * (Math.floor(index / ROOMS_PER_FLOOR) + 1) + (index % ROOMS_PER_FLOOR) + 1),
        floor: Math.floor(index / ROOMS_PER_FLOOR) + 1,
        gender: DEMO_DORM_GENDERS[Math.floor(index / 2) % DEMO_DORM_GENDERS.length],
        roomTypeCode: type.code,
        bedCount,
      });
      beds += bedCount;
    }
    return { kind: 'DORMITORY', rooms };
  }

  if (template.vertical === 'MARINA') {
    const base = Math.floor(count / types.length);
    const extra = count % types.length;
    const piers = [];
    for (const [position, type] of types.entries()) {
      const size = DEMO_BERTH_SIZES[type.code];
      if (!size) throw new Error(`Örnek marina: ${type.code} sınıfının ölçüsü tanımlı değil`);
      for (let left = base + (position < extra ? 1 : 0); left > 0; left -= MARINA_MAX_BERTHS_PER_PIER) {
        const code = PIER_CODES[piers.length];
        piers.push({ code, name: `${code} iskelesi`, roomTypeCode: type.code, from: 1, count: Math.min(left, MARINA_MAX_BERTHS_PER_PIER), ...size });
      }
    }
    return { kind: 'MARINA', piers };
  }
  return null;
}
