import { smsInfo } from '@hotelos/hotel-contracts';
import { ProviderError } from './provider-error.js';

/**
 * Pratik SMS adaptörü.
 *
 * Pratik SMS'in paneli, Sanal Santral'ın belgelediği SMS API'siyle aynı yazılım (aynı uçlar, aynı
 * `{ data, err: { code, status, message } }` zarfı — kimliksiz istekte ikisi de `ERR_UNAUTHORIZED_REQUEST` döner).
 * Belge: developers.sanalsantral.com.tr/sms-api.
 * - Adres: HTTPS kapısı `:9588`. Panelin verdiği `http://…:9587` şifresiz; kullanıcı adı ve parola açık
 *   gideceği için kullanılmaz.
 * - Kimlik: Basic auth (kullanıcı adı:parola).
 * - Gönderim: `POST /sms/create`, tek alıcı `{ type: 1, sendingType: 0, number, sender, title, content, encoding }`
 *   → `{ data: { pkgID } }`. `title` panelde görünen paket adı (5–50 karakter).
 * - Teslim raporu: `POST /sms/list` (`ids` ile en fazla 100 paket) → her paketin `state` ve
 *   `statistics.delivered / undelivered` sayıları; tek alıcılı pakette bunlar mesajın sonucudur.
 *
 * Operatör her alfanümerik başlıklı mesajın sonuna kendi kodunu ekler (" B277" gibi, 5 karakter); metne
 * yazılmaz. İYS: otelin bildirimleri bilgilendirme iletisi, `commercial: false`.
 */

export const PRATIKSMS_BASE_URL = 'https://panel.pratiksms.com.tr:9588';

/** Panelde paketin adı (zorunlu, 5–50 karakter). */
const PACKAGE_TITLE = 'FlexHotel bildirim';

/** Tek istek için bekleme sınırı. */
const REQUEST_TIMEOUT_MS = 15_000;

/** Bir rapor sorgusunda en fazla paket (sayfa boyu da bu). */
export const PRATIKSMS_REPORT_BATCH = 100;

/**
 * Rapor sorgusunun tarih aralığı zorunlu. Dispatcher en fazla 48 saat geriye bakar; panel saat dilimi
 * belirsizliği için iki yana pay bırakılır.
 */
const REPORT_LOOKBACK_MS = 72 * 60 * 60_000;
const REPORT_LOOKAHEAD_MS = 24 * 60 * 60_000;

const TURKEY_CODE = '90';
const TURKEY_INTERNATIONAL_LENGTH = 12;

/** Kodlama: 0 standart (Türkçe harfler sadeleşir), 1 Türkçe. */
const ENCODING = Object.freeze({ GSM: 0, TR: 1 });

/** Hata kodları (belgedeki liste); listede olmayan 5xx geçici sayılır. */
const SEND_ERRORS = Object.freeze({
  ERR_UNAUTHORIZED_REQUEST: { message: 'Pratik SMS kullanıcı adı/parolası hatalı, API izni kapalı ya da IP kısıtı var', configIssue: true },
  ERR_USER_NOT_AUTHORIZED: { message: 'Pratik SMS hesabının bu işleme yetkisi yok', configIssue: true },
  ERR_INVALID_SMS_SENDER: { message: 'Gönderici başlığı Pratik SMS hesabında tanımlı değil', configIssue: true },
  ERR_USER_CREDIT_REQUIRED: { message: 'Pratik SMS hesabında yeterli kredi yok', configIssue: true },
  ERR_PARENT_USER_CREDIT_REQUIRED: { message: 'Pratik SMS ana hesabında yeterli kredi yok', configIssue: true },
  ERR_USER_NOT_FOUND: { message: 'Pratik SMS kullanıcısı bulunamadı', configIssue: true },
  ERR_EMPTY_SMS_PACKAGE: { message: 'Numara geçersiz, kara listede ya da İYS onayı yok' },
  ERR_SMS_PKG_DUPLICATION: { message: 'Aynı mesaj bu numaraya son 30 dakikada zaten gönderilmiş' },
  ERR_INVALID_PARAM: { message: 'Pratik SMS isteği geçersiz buldu' },
  ERR_BAD_REQUEST: { message: 'Pratik SMS isteği geçersiz buldu' },
  ERR_SYSTEM_MAINTENANCE: { message: 'Pratik SMS bakımda', retryable: true },
  ERR_CONCURRENT_REQUEST_LIMIT: { message: 'Pratik SMS eşzamanlı istek sınırı aşıldı', retryable: true },
  ERR_SMS_PKG_CREATING_FAILED: { message: 'Pratik SMS paketi oluşturamadı', retryable: true },
  ERR_INTERNAL_SERVER: { message: 'Pratik SMS sistem hatası', retryable: true },
});

/** Paket durumları: eksi değerler gönderilemedi. */
const FAILED_PACKAGE_STATES = Object.freeze({
  [-4]: 'Gönderim iptal edildi',
  [-3]: 'Gönderim başarısız',
  [-2]: 'Paket oluşturulamadı',
  [-1]: 'Operatör mesajı reddetti',
});

/**
 * Uluslararası rakamları panelin beklediği numaraya çevirir: Türkiye ulusal (`5XXXXXXXXX`), yurt dışı `00` + ülke kodu.
 * @param {string} international "905321110001"
 */
export function pratikNumber(international) {
  const digits = String(international ?? '').replace(/\D/g, '');
  if (digits.startsWith(TURKEY_CODE) && digits.length === TURKEY_INTERNATIONAL_LENGTH) return digits.slice(TURKEY_CODE.length);
  return `00${digits}`;
}

/**
 * Hata zarfını `ProviderError`a çevirir.
 * @param {number} httpStatus
 * @param {any} body
 * @param {string} what
 */
function providerError(httpStatus, body, what) {
  const code = typeof body?.err?.code === 'string' ? body.err.code : null;
  const known = code ? SEND_ERRORS[code] : null;
  if (known) {
    const detail = code === 'ERR_INVALID_PARAM' && body.err.message ? `: ${String(body.err.message).slice(0, 120)}` : '';
    return new ProviderError(`${known.message}${detail} (${code})`, {
      code: `PRATIKSMS_${code.replace(/^ERR_/, '')}`,
      retryable: known.retryable ?? false,
      configIssue: known.configIssue ?? false,
    });
  }
  if (httpStatus === 401 || httpStatus === 403) {
    return new ProviderError('Pratik SMS erişimi reddetti (kimlik bilgisi ya da IP kısıtı)', { code: `PRATIKSMS_HTTP_${httpStatus}`, configIssue: true });
  }
  // Tanımsız kod, 429, 5xx ya da okunamayan cevap geçicidir.
  return new ProviderError(`Pratik SMS ${what} beklenmeyen cevap verdi (${code ?? `HTTP ${httpStatus}`})`, {
    code: code ? `PRATIKSMS_${code.replace(/^ERR_/, '')}` : `PRATIKSMS_HTTP_${httpStatus}`,
    retryable: true,
  });
}

/**
 * Gönderim cevabını yorumlar.
 * @param {number} httpStatus
 * @param {any} body
 * @returns {{ jobId: string }}
 * @throws {ProviderError}
 */
export function interpretPratikSendResponse(httpStatus, body) {
  const pkgId = body?.data?.pkgID;
  if (httpStatus >= 200 && httpStatus < 300 && !body?.err && (typeof pkgId === 'number' || typeof pkgId === 'string') && String(pkgId)) {
    return { jobId: String(pkgId) };
  }
  throw providerError(httpStatus, body, 'gönderimde');
}

/**
 * Paket satırını durum güncellemesine çevirir (tek alıcılı paket).
 * @param {{ state?: unknown, statistics?: { delivered?: unknown, undelivered?: unknown } }} item
 * @returns {{ state: 'PENDING' | 'DELIVERED' | 'FAILED', message?: string, code?: string }}
 */
export function interpretPratikPackage(item) {
  const state = Number(item?.state);
  if (FAILED_PACKAGE_STATES[state]) return { state: 'FAILED', message: FAILED_PACKAGE_STATES[state], code: `PRATIKSMS_PACKAGE_${state}` };
  if (Number(item?.statistics?.delivered) > 0) return { state: 'DELIVERED' };
  if (Number(item?.statistics?.undelivered) > 0) {
    return { state: 'FAILED', message: 'Mesaj alıcıya ulaşmadı (numara kapalı, geçersiz ya da süre doldu)', code: 'PRATIKSMS_UNDELIVERED' };
  }
  return { state: 'PENDING' };
}

/**
 * Panelin istediği "yyyy-MM-dd HH:mm" (UTC; aralık iki yana pay bıraktığı için saat dilimi farkı sonucu değiştirmez).
 * @param {Date} date
 */
export function pratikDate(date) {
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

/** @param {{ username: string }} settings @param {string} password */
function authorization(settings, password) {
  return `Basic ${Buffer.from(`${settings.username}:${password}`).toString('base64')}`;
}

/**
 * @param {typeof fetch} fetchImpl
 * @param {string} path
 * @param {object} body
 * @param {string} auth
 */
async function postJson(fetchImpl, path, body, auth) {
  let response;
  try {
    response = await fetchImpl(`${PRATIKSMS_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError';
    throw new ProviderError(timedOut ? 'Pratik SMS zamanında cevap vermedi' : "Pratik SMS'e ulaşılamadı (ağ hatası)", {
      code: timedOut ? 'PRATIKSMS_TIMEOUT' : 'PRATIKSMS_NETWORK',
      retryable: true,
    });
  }
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

/**
 * @param {{ fetchImpl?: typeof fetch, now?: () => Date }} [options]
 */
export function createPratikSmsProvider({ fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  return Object.freeze({
    channel: 'SMS',
    name: 'pratiksms',
    supportsDeliveryReports: true,
    reportBatch: PRATIKSMS_REPORT_BATCH,

    /**
     * @param {{ settings: { username: string, sender: string }, secret: string, to: string, text: string }} message
     * @returns {Promise<{ providerMessageId: string }>}
     */
    async send({ settings, secret, to, text }) {
      const { status, data } = await postJson(
        fetchImpl,
        '/sms/create',
        {
          type: 1,
          sendingType: 0,
          number: pratikNumber(to),
          sender: settings.sender,
          title: PACKAGE_TITLE,
          content: text,
          // Türkçe harf varsa Türkçe kodlama; yoksa standart (daha uzun tek parça).
          encoding: ENCODING[smsInfo(text).encoding] ?? ENCODING.GSM,
          commercial: false,
        },
        authorization(settings, secret),
      );
      const { jobId } = interpretPratikSendResponse(status, data);
      return { providerMessageId: jobId };
    },

    /**
     * @param {{ settings: { username: string }, secret: string, jobIds: string[] }} query
     * @returns {Promise<Map<string, ReturnType<typeof interpretPratikPackage>>>}
     */
    async report({ settings, secret, jobIds }) {
      const ids = jobIds
        .slice(0, PRATIKSMS_REPORT_BATCH)
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      if (ids.length === 0) return new Map();
      const at = now();
      const { status, data } = await postJson(
        fetchImpl,
        '/sms/list',
        {
          startDate: pratikDate(new Date(at.getTime() - REPORT_LOOKBACK_MS)),
          finishDate: pratikDate(new Date(at.getTime() + REPORT_LOOKAHEAD_MS)),
          ids,
          pageIndex: 0,
          pageSize: PRATIKSMS_REPORT_BATCH,
        },
        authorization(settings, secret),
      );
      if (status < 200 || status >= 300 || !data || data.err) throw providerError(status, data, 'raporda');
      const result = new Map();
      // Liste zarfın içinde (`data.list`); belge örneği zarfsız gösteriyor, ikisi de okunur.
      const list = data.data?.list ?? data.list;
      for (const item of Array.isArray(list) ? list : []) {
        if (item?.id !== undefined && item?.id !== null) result.set(String(item.id), interpretPratikPackage(item));
      }
      return result;
    },
  });
}
