import { z } from 'zod';

/**
 * Telefona anlık bildirim (modül 73).
 *
 * Zile düşen uyarı (`StaffAlert`) kişinin telefonuna da gider. Kime gideceğini zilin kuralı belirler (kişiye özel ya da izne);
 * burada yalnız "ne kadarı, ne zaman, ne kadar ayrıntıyla" seçilir. Zilde kapatılan uyarı türü telefona da gelmez.
 */

/**
 * Hangi uyarılar telefona gelsin. `IMPORTANT` varsayılandır: kişinin kendisine gelenler ile dikkat isteyenler. Yönetici her izne
 * sahiptir; hepsi gelseydi telefonu gün boyu öter ve kişi bildirimi bütünüyle kapatırdı.
 */
export const PUSH_LEVELS = Object.freeze(['ALL', 'IMPORTANT', 'URGENT']);

export const PUSH_LEVEL_LABELS = Object.freeze({
  ALL: 'Hepsi',
  IMPORTANT: 'Bana gelenler ve önemliler',
  URGENT: 'Yalnız acil olanlar',
});

export const PUSH_DEFAULTS = Object.freeze({ level: 'IMPORTANT', quietFrom: null, quietTo: null, urgentInQuiet: true, hideDetails: false });

/** Tarayıcının verdiği adres bundan uzun olmaz (bilinen en uzunu ~500). */
const MAX_ENDPOINT_LENGTH = 1000;
/** Sıkıştırılmamış P-256 açık anahtarı: 65 bayt → base64url 87 karakter. */
const P256DH = /^[A-Za-z0-9_-]{87}=?$/;
/** 16 baytlık kimlik sırrı → base64url 22 karakter. */
const AUTH_SECRET = /^[A-Za-z0-9_-]{22}={0,2}$/;

export const pushSubscribeSchema = z.object({
  endpoint: z.url({ protocol: /^https$/, error: 'Geçersiz bildirim adresi' }).max(MAX_ENDPOINT_LENGTH, 'Geçersiz bildirim adresi'),
  keys: z.object({
    p256dh: z.string().regex(P256DH, 'Geçersiz bildirim anahtarı'),
    auth: z.string().regex(AUTH_SECRET, 'Geçersiz bildirim anahtarı'),
  }),
});

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Saati SS:DD biçiminde yazın').nullable();

export const pushPreferencesSchema = z
  .object({
    level: z.enum(PUSH_LEVELS, { error: 'Hangi bildirimlerin geleceğini seçin' }),
    quietFrom: clockTime,
    quietTo: clockTime,
    urgentInQuiet: z.boolean(),
    hideDetails: z.boolean(),
  })
  .superRefine((value, context) => {
    if ((value.quietFrom === null) !== (value.quietTo === null)) {
      context.addIssue({ code: 'custom', path: [value.quietFrom === null ? 'quietFrom' : 'quietTo'], message: 'Sessiz saatin başlangıcını ve bitişini birlikte yazın' });
    } else if (value.quietFrom !== null && value.quietFrom === value.quietTo) {
      context.addIssue({ code: 'custom', path: ['quietTo'], message: 'Başlangıç ve bitiş aynı olamaz' });
    }
  });

/** Mobil uygulamanın adresi (panelle aynı alan adı). */
export const MOBILE_APP_PATH = '/mobil/';

/**
 * Bildirime dokununca açılan sayfa. Oteli de taşır: zincirde çalışan kişi başka otelin uyarısına dokunursa önce o otele geçilir.
 * @param {string} hotelId @param {string} alertId
 */
export const mobileAlertPath = (hotelId, alertId) => `${MOBILE_APP_PATH}uyari/${alertId}?otel=${hotelId}`;
