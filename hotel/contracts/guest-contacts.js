import { expectedUpdatedAt, listQuerySchema } from './fields.js';
import { isValidTaxId } from './invoicing.js';
import { z } from './locale.js';
import { countryField } from './stay-profile.js';

/**
 * Misafirin adresleri, ek telefon / e-postaları ve kontak kişi bilgisi (107, paket C).
 *
 * Kartın asıl telefonu ve e-postası `Guest`'te durur (bildirim ve mesaj oradan gider); ötekiler sırasıyla burada.
 * Listenin sırası önceliktir: ilk adres önce önerilir. "Fatura" adresi varsa faturaya o yazılır.
 */

/** Prisma `GuestAddressKind` ile birebir. */
export const GUEST_ADDRESS_KINDS = Object.freeze(['HOME', 'WORK', 'BILLING', 'OTHER']);
export const GUEST_ADDRESS_KIND_LABELS = Object.freeze({ HOME: 'Ev', WORK: 'İş', BILLING: 'Fatura', OTHER: 'Diğer' });
export const MAX_GUEST_ADDRESSES = 10;
/** Asıl numara / adres dışında en fazla kaç ek telefon ve kaç ek e-posta. */
export const MAX_GUEST_EXTRA_CONTACTS = 10;
export const MAX_CONTACT_LABEL_LENGTH = 40;
export const MAX_COMPANY_NAME_LENGTH = 150;
export const MAX_JOB_TITLE_LENGTH = 100;

const text = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter`)
    .transform((value) => value || null)
    .nullish();
const required = (max, label) => z.string({ error: `${label} zorunlu` }).trim().min(1, `${label} zorunlu`).max(max, `${label} en fazla ${max} karakter`);

const isPhone = (value) => /^\+?[\d\s()-]{7,}$/.test(value) && value.length <= 40;
const isEmail = (value) => value.length <= 200 && z.string().email().safeParse(value).success;
const clearable = (test, message) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || test(value), { message })
    .transform((value) => value || null)
    .nullish();

export const guestAddressSchema = z
  .object({
    /** Kayıtlı adresin kimliği; yeni adreste boş. */
    id: z.string().uuid({ message: 'Geçersiz adres' }).nullish(),
    kind: z.enum(GUEST_ADDRESS_KINDS, { error: 'Adres türü seçin' }),
    /** Doluysa fatura kişiye değil bu şirkete kesilir. */
    companyName: text(250, 'Ünvan'),
    taxOffice: text(120, 'Vergi dairesi'),
    taxNumber: z
      .string()
      .trim()
      .max(40, 'Vergi no en fazla 40 karakter')
      .transform((value) => value.replace(/\s/g, '') || null)
      .nullish(),
    street: required(250, 'Adres'),
    district: text(80, 'İlçe'),
    city: required(80, 'İl / şehir'),
    postalCode: text(12, 'Posta kodu'),
    country: countryField('Ülke'),
  })
  .superRefine((value, ctx) => {
    const issue = (field, message) => ctx.addIssue({ code: 'custom', path: [field], message });
    if (!value.country) issue('country', 'Ülke seçin');
    // Türkiye adresinde ilçe faturada da zorunlu: eksik adres kesimde değil, yazılırken görülür.
    if (value.country === 'TR' && !value.district) issue('district', 'İlçe zorunlu');
    if (value.companyName) {
      if (value.country === 'TR') {
        if (value.taxNumber && !isValidTaxId(value.taxNumber)) issue('taxNumber', 'Vergi no (10 hane) ya da TC kimlik no (11 hane) geçersiz');
        if (value.kind === 'BILLING' && !value.taxNumber) issue('taxNumber', 'Fatura adresinde vergi no zorunlu');
        if (value.kind === 'BILLING' && !value.taxOffice) issue('taxOffice', 'Fatura adresinde vergi dairesi zorunlu');
      }
    } else if (value.taxNumber || value.taxOffice) {
      issue('companyName', 'Vergi bilgisi yazılan adreste şirketin ünvanı da gerekir');
    }
  });

const contactList = (label, test) =>
  z
    .array(z.object({ value: z.string().trim().refine(test, { message: `Geçersiz ${label}` }), label: text(MAX_CONTACT_LABEL_LENGTH, 'Açıklama') }))
    .max(MAX_GUEST_EXTRA_CONTACTS, `En fazla ${MAX_GUEST_EXTRA_CONTACTS} ek ${label}`);

/** Misafir kartının iletişim bölümü bütün hâlinde kaydedilir; gönderilmeyen satır silinir. */
export const guestContactsUpdateSchema = z
  .object({
    expectedUpdatedAt,
    phone: clearable(isPhone, 'Geçersiz telefon'),
    email: clearable(isEmail, 'Geçersiz e-posta'),
    phones: contactList('telefon', isPhone),
    emails: contactList('e-posta', isEmail),
    addresses: z.array(guestAddressSchema).max(MAX_GUEST_ADDRESSES, `En fazla ${MAX_GUEST_ADDRESSES} adres`),
    /** Şirketi adına görüşülen kişi: satış ekibi "Kontak kişiler" listesinde görür. */
    isContactPerson: z.boolean().default(false),
    company: text(MAX_COMPANY_NAME_LENGTH, 'Şirket'),
    jobTitle: text(MAX_JOB_TITLE_LENGTH, 'Görevi'),
  })
  .superRefine((value, ctx) => {
    if (value.isContactPerson && !value.company) ctx.addIssue({ code: 'custom', path: ['company'], message: 'Kontak kişinin şirketini yazın' });
    if (!value.phone && value.phones.length) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Önce asıl telefonu yazın' });
    if (!value.email && value.emails.length) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Önce asıl e-postayı yazın' });
  });

/** Satış: kontak kişiler listesi. */
export const contactPersonListQuerySchema = listQuerySchema.extend({ q: z.string().trim().max(120).optional() });
