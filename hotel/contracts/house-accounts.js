import { expectedUpdatedAt, paginationQuerySchema } from './fields.js';
import { FOLIO_ROUTABLE_TYPES } from './folios.js';
import { z } from './locale.js';

/**
 * Müşteri hesabı (paket B, otelci geri bildirimi).
 *
 * Otelde oda tutmayan birinin de otelde hesabı olabilir: spa'ya gelen komşu, haftada üç gün yemek
 * yiyen firma. Folyo burada konaklamanın değil, hesabındır; harcama, tahsilat, iade ve fatura
 * konaklamanın folyosuyla aynı ekranlardan yürür. Bir hesabın zamanla birçok folyosu olur: biri
 * kapanıp faturalanınca sonraki harcama yeni folyoda başlar.
 *
 * **Grup ana hesabı** aynı şeyin gruba bağlı hâlidir: seçilen harcamalar (ör. oda ücreti) gruptaki
 * bütün odalardan bu hesaba düşer, misafirler çıkışta yalnız kendi harcamalarını öder.
 */

/** Prisma `HouseAccountKind` ile birebir. `GROUP` elle açılmaz; grubun kartından açılır. */
export const HOUSE_ACCOUNT_KINDS = Object.freeze(['PERSON', 'COMPANY', 'GROUP']);

export const HOUSE_ACCOUNT_KIND_LABELS = Object.freeze({
  PERSON: 'Kişi',
  COMPANY: 'Firma',
  GROUP: 'Grup ana hesabı',
});

/** Elle açılabilenler. */
export const HOUSE_ACCOUNT_MANUAL_KINDS = Object.freeze(['PERSON', 'COMPANY']);

/** Liste görünümleri: `OPEN` açık bakiyesi olanlar, `ACTIVE` kullanımdakiler, `PASSIVE` kapatılanlar. */
export const HOUSE_ACCOUNT_VIEWS = Object.freeze(['ACTIVE', 'OPEN', 'PASSIVE']);

export const HOUSE_ACCOUNT_VIEW_LABELS = Object.freeze({
  ACTIVE: 'Kullanımda',
  OPEN: 'Bakiyesi olan',
  PASSIVE: 'Kapatılan',
});

export const HOUSE_ACCOUNT_NAME_MIN = 2;
export const HOUSE_ACCOUNT_NAME_MAX = 120;
export const HOUSE_ACCOUNT_NOTE_MAX = 500;
/** "Hesaba yaz" aramasında dönen en fazla hesap. */
export const HOUSE_ACCOUNT_PICK_LIMIT = 20;

/** Yeni grup hesabında önerilen: oda ücreti hesaba, ekstralar misafire. */
export const DEFAULT_GROUP_ROUTE_TYPES = Object.freeze(['ROOM']);

const uuid = (message) => z.string().uuid({ message });

/** Boş metin "yok" sayılır. */
const optionalText = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter`)
    .transform((value) => value || null)
    .nullish();

const phoneField = z
  .string()
  .trim()
  .transform((value) => value || null)
  .refine((value) => value === null || /^\+?[\d\s()-]{7,20}$/.test(value), { message: 'Telefon numarası geçersiz' })
  .nullish();

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value || null)
  .refine((value) => value === null || z.string().email().max(200).safeParse(value).success, { message: 'E-posta adresi geçersiz' })
  .nullish();

const accountShape = {
  kind: z.enum(HOUSE_ACCOUNT_MANUAL_KINDS, { error: 'Hesabın türünü seçin' }),
  name: z
    .string({ error: 'Ad zorunlu' })
    .trim()
    .min(HOUSE_ACCOUNT_NAME_MIN, `Ad en az ${HOUSE_ACCOUNT_NAME_MIN} karakter olmalı`)
    .max(HOUSE_ACCOUNT_NAME_MAX, `Ad en fazla ${HOUSE_ACCOUNT_NAME_MAX} karakter`),
  phone: phoneField,
  email: emailField,
  note: optionalText(HOUSE_ACCOUNT_NOTE_MAX, 'Not'),
  /** Misafir kartı varsa bağlanır: faturada kimliği ve adresi oradan gelir. */
  guestId: uuid('Geçersiz misafir').nullish(),
  /** Muhasebedeki cari kart: fatura bilgisi oradan gelir, "Acente / cari" ödemesi oraya geçer. */
  ledgerAccountId: uuid('Geçersiz cari hesap').nullish(),
};

export const createHouseAccountSchema = z.object({ requestId: uuid('Geçersiz istek'), ...accountShape });

/** Grup hesabında tür ve ad değişmez (grubun kendisidir); sunucu denetler. */
export const updateHouseAccountSchema = z.object({
  ...accountShape,
  kind: accountShape.kind.optional(),
  isActive: z.boolean({ error: 'Kullanım durumu geçersiz' }).optional(),
  expectedUpdatedAt,
});

export const houseAccountListQuerySchema = paginationQuerySchema.extend({
  view: z.enum(HOUSE_ACCOUNT_VIEWS, { error: 'Geçersiz görünüm' }).default('ACTIVE'),
  kind: z.enum(HOUSE_ACCOUNT_KINDS, { error: 'Geçersiz tür' }).optional(),
  search: z.string().trim().max(200, 'Arama metni en fazla 200 karakter').optional(),
});

export const houseAccountPickQuerySchema = z.object({
  search: z.string({ error: 'Arama metni zorunlu' }).trim().min(1, 'Hesap adı ya da numarası yazın').max(100, 'Arama metni en fazla 100 karakter'),
});

export const houseAccountParamSchema = z.object({ accountId: uuid('Geçersiz hesap') });

/** `folio`: adresle gelinen folyo (kapanmış da olsa sekmesi açılsın). */
export const houseAccountDetailQuerySchema = z.object({ folio: uuid('Geçersiz folyo').nullish() });

/** Grubun ana hesabı: hangi harcamalar hesaba düşsün. */
export const groupAccountSchema = z.object({
  routeTypes: z
    .array(z.enum(FOLIO_ROUTABLE_TYPES, { error: 'Geçersiz harcama türü' }), { error: 'Harcama türlerini seçin' })
    .min(1, 'Hesaba yazılacak en az bir harcama türü seçin')
    .max(FOLIO_ROUTABLE_TYPES.length)
    .refine((types) => new Set(types).size === types.length, { message: 'Aynı tür iki kez seçilmiş' }),
});

/* ─────────────── Kurallar ─────────────── */

/** Hesap numarası: "H-0007". @param {number} number */
export const houseAccountCode = (number) => `H-${String(number).padStart(4, '0')}`;

/** "H-0007 · ABC Ltd." @param {{ code: string, name: string }} account */
export const houseAccountLabel = (account) => `${account.code} · ${account.name}`;

/**
 * Hesaba yeni harcama yazılabilir mi? Yazılamıyorsa sebep.
 * @param {{ isActive: boolean }} account
 */
export const houseAccountPostError = (account) => (account.isActive ? null : 'Hesap kullanıma kapatılmış; yazmak için hesabı yeniden açın');

/**
 * Hesap kullanıma kapatılabilir mi?
 * @param {{ kind: string }} account
 * @param {{ openBalance: boolean, activeRoutes: number }} context `activeRoutes`: harcaması buraya düşen, bitmemiş konaklama
 */
export function houseAccountDeactivateError(account, { openBalance, activeRoutes }) {
  if (activeRoutes > 0) return `${activeRoutes} konaklamanın harcamaları bu hesaba düşüyor; önce onları bitirin ya da yönlendirmeyi kaldırın`;
  if (openBalance) return 'Hesapta kapanmamış bakiye var; önce tahsilat ya da iade yapın';
  return null;
}
