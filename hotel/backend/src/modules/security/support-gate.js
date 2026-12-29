import { pathHasPrefix, routeOwner } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { EXPORT_ROUTES } from './export-routes.js';

/**
 * Destek oturumunun kapısı (modül 71). İzin listesinden bağımsız çalışır: bir uç yanlış izinle yazılmış olsa da destek
 *
 * - hiçbir şeyi değiştiremez (yalnız GET),
 * - dosya indiremez (fatura PDF'i, toplu liste, pasaport fotoğrafı, imza),
 * - kişinin kendi hesabına ait uçları (giriş, zil, görevler) kullanamaz,
 * - kimlik no, IBAN, doğum tarihi gibi alanları maskeli görür.
 *
 * Her istek, veri verilmeden ÖNCE otelin göreceği kayda yazılır; yazılamazsa istek düşer (izsiz bakış olmasın).
 */

const CLOSED_PREFIXES = Object.freeze(['/auth', '/staff-alerts', '/manual-tasks', '/jobs', '/migration', '/imports']);

/**
 * Tek kayıtlık dosyalar ve kişisel görüntüler (toplu olanlar `EXPORT_ROUTES`'ta). Yeni bir indirme ucu ikisinden birine
 * yazılmalı; `support-gate.test.js` unutulanı yakalar.
 */
export const CLOSED_ROUTES = Object.freeze([
  '/guest-portal/online-checkins/:onlineCheckinId/documents/:documentId',
  '/guest-portal/online-checkins/:onlineCheckinId/signature',
  '/banquet/events/:eventId/documents/:documentId/file',
  '/invoices/:invoiceId/pdf',
  '/night-audit/closures/:day/report.pdf',
  '/purchasing/orders/:orderId/pdf',
  '/sales/quotes/:quoteId/pdf',
  '/privacy/requests/:requestId/report.pdf',
]);

const CLOSED_PATTERNS = new Set([...CLOSED_ROUTES, ...EXPORT_ROUTES.keys()]);
const READ_METHODS = new Set(['GET', 'HEAD']);
const MAX_PATH_LENGTH = 300;

/** Metin alanları bu işaretle gösterilir; tarihler boş döner (ekran tarihi biçimlemeye çalışır). */
export const MASK = '•••';
const MASKED_TEXT = new Set(['idNumber', 'nationalId', 'identityNumber', 'passportNo', 'iban', 'fatherName', 'motherName', 'birthPlace']);
const MASKED_DATES = new Set(['birthDate']);
/** Vergi numarası şirkette herkese açıktır; 11 haneliyse kişinin T.C. kimlik numarasıdır. */
const TAX_FIELDS = new Set(['taxNumber', 'taxId', 'buyerTaxNumber']);
const PERSON_TAX_NUMBER = /^\d{11}$/;

export class SupportReadOnlyError extends AppError {
  constructor(message = 'Destek oturumu yalnız görüntüler; değişiklik yapamaz') {
    super(message, { statusCode: 403, code: 'SUPPORT_READ_ONLY' });
  }
}

/** Kişisel alanları maskeleyen kopya; düz nesne ve dizilerin içine iner. @param {unknown} value */
export function maskPersonal(value) {
  if (Array.isArray(value)) return value.map(maskPersonal);
  if (value === null || typeof value !== 'object') return value;
  // Tarih, Decimal gibi kendi yazımı olan nesneler olduğu gibi kalır.
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (MASKED_DATES.has(key)) return [key, null];
      if (MASKED_TEXT.has(key) && typeof inner === 'string' && inner) return [key, MASK];
      if (TAX_FIELDS.has(key) && PERSON_TAX_NUMBER.test(String(inner))) return [key, MASK];
      return [key, maskPersonal(inner)];
    }),
  );
}

/** @param {string} method @param {string} pattern */
function refusalOf(method, pattern) {
  if (!READ_METHODS.has(method)) return new SupportReadOnlyError();
  if (CLOSED_PATTERNS.has(pattern) || CLOSED_PREFIXES.some((prefix) => pathHasPrefix(pattern, prefix))) return new SupportReadOnlyError('Bu bölüm destek oturumuna kapalı');
  return null;
}

/** `buildApp` içinde bir kez, kimlik hook'undan sonra ve hiçbir rotadan önce. @param {import('fastify').FastifyInstance} app */
export function registerSupportGate(app) {
  app.addHook('onRequest', async (request) => {
    const support = request.auth?.support;
    const pattern = request.routeOptions?.url;
    if (!support || !pattern) return;
    const refusal = refusalOf(request.method, pattern);
    await prisma.supportAccessLog.create({
      data: {
        accessId: support.accessId,
        method: request.method,
        // Sorgu dizesi yazılmaz: arama metni misafir adı taşıyabilir.
        path: request.url.split('?')[0].slice(0, MAX_PATH_LENGTH),
        module: routeOwner(pattern)?.module ?? null,
        blocked: refusal !== null,
      },
    });
    if (refusal) throw refusal;
  });

  app.addHook('preSerialization', async (request, _reply, payload) => (request.auth?.support ? maskPersonal(payload) : payload));
}
