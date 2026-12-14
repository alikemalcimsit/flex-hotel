import { expectedUpdatedAt, isoDayField, paginationQuerySchema } from './fields.js';
import { z } from './locale.js';

/**
 * Dış muhasebe aktarımı sözleşmeleri (modül 96): genel muhasebenin yevmiye fişleri, muhasebesini Logo / Mikro / Netsis /
 * Luca'da tutan otelin o programa içe aktaracağı dosya olarak verilir.
 *
 * Kararlar:
 * - **Aktarılan birim yevmiye fişidir.** Satış, tahsilat, fatura, cari ve kasa hareketleri genel muhasebede zaten fiş
 *   olduğu için (48) aynı biçimde gider; ayrı fatura / tahsilat dosyası yok.
 * - **Bir fiş bir kez gider.** Parti, kesim gününe (dahil) kadar henüz aktarılmamış bütün fişleri alır — geriye tarihli
 *   fiş de kaçmaz, bir sonraki partide gider. Düzeltme ters kayıtla: iptal edilen fiş zaten gittiyse ters fişi gider;
 *   ikisi de gitmediyse ikisi de atlanır (birbirini götürür).
 * - **Eşleme:** hesap kodu → hedef programdaki kod (yoksa aynı kod; Tek Düzen ortak); cari → hedef cari / alt hesap kodu.
 * - **Mutabakat:** dosyadaki borç = alacak = kaynak fişlerin toplamı; tutmazsa parti başarısız, dosya verilmez.
 * - Parti geri alınabilir (dosya karşı programa yüklenmediyse): fişleri serbest kalır, sonraki partide gider.
 */

/* ─────────────── Hedef programlar ─────────────── */

/** Prisma `AccountingExportTarget` ile birebir. `GENERIC_CSV` her programa uyarlanabilen düz tablo (ve test). */
export const ACCOUNTING_EXPORT_TARGETS = Object.freeze(['LOGO', 'MIKRO', 'NETSIS', 'LUCA', 'GENERIC_CSV']);
export const ACCOUNTING_EXPORT_TARGET_LABELS = Object.freeze({
  LOGO: 'Logo (Tiger / Go)',
  MIKRO: 'Mikro',
  NETSIS: 'Netsis',
  LUCA: 'Luca',
  GENERIC_CSV: 'Genel tablo (CSV)',
});

/**
 * Hedefin hazırlığı. Üreticilerin hiçbiri fiş aktarım şablonunu açıkça yayınlamıyor (araştırma: 14 Aralık 2026):
 * - READY: kendi biçimimiz.
 * - CHECK: belgelenen kurallarla yazıldı (Luca: zorunlu sütunlar, fiş gruplama, 50 fiş / 400 satır sınırı; Netsis:
 *   "Netsis Transfer" şablonu sütunları kullanıcının eşlemesiyle okur) — ilk aktarımda müşterinin örnek dosyasıyla
 *   bir kez doğrulanmalı; ekran bunu söyler.
 * - DOCS_PENDING: dosya kabuğu / kodları doğrulanamadı (Logo XML kök elemanı, fiş türü ve borç-alacak kodları; Mikro
 *   Excel şablonu) — örnek dosya gelene kadar seçilemez; o zamana kadar "Genel tablo" programın Excel aktarımıyla yüklenir.
 */
export const ACCOUNTING_EXPORT_READINESS = Object.freeze({ GENERIC_CSV: 'READY', LUCA: 'CHECK', NETSIS: 'CHECK', LOGO: 'DOCS_PENDING', MIKRO: 'DOCS_PENDING' });

export const ACCOUNTING_EXPORT_STATUSES = Object.freeze(['QUEUED', 'RUNNING', 'READY', 'FAILED', 'CANCELLED']);
export const ACCOUNTING_EXPORT_STATUS_LABELS = Object.freeze({
  QUEUED: 'Sırada',
  RUNNING: 'Hazırlanıyor',
  READY: 'Hazır',
  FAILED: 'Başarısız',
  CANCELLED: 'Geri alındı',
});
export const ACCOUNTING_EXPORT_TRIGGERS = Object.freeze(['MANUAL', 'AUTO']);

/** Bir partide en fazla fiş (daha fazlası sonraki partiye kalır; dosya karşı programın içe aktarımında boğulmasın). */
export const MAX_EXPORT_ENTRIES = 5000;
export const MAX_EXPORT_MAPPINGS = 2000;
const MAX_TARGET_CODE = 40;
const MAX_REASON = 300;

/* ─────────────── Şemalar ─────────────── */

const uuid = (message) => z.string().uuid({ message });

/** Hedef programdaki hesap kodu: harf, rakam, nokta, tire, alt çizgi ("120.01.005", "M-120-001"). */
const targetCode = z
  .string({ error: 'Hedef kod girin' })
  .trim()
  .min(1, 'Hedef kod girin')
  .max(MAX_TARGET_CODE, `Hedef kod en fazla ${MAX_TARGET_CODE} karakter`)
  .regex(/^[0-9A-Za-z._-]+$/, 'Hedef kod yalnız harf, rakam, nokta, tire ve alt çizgi içerebilir');

export const accountingExportSettingsSchema = z.object({
  expectedUpdatedAt: expectedUpdatedAt.nullable().optional(),
  target: z.enum(ACCOUNTING_EXPORT_TARGETS, { error: 'Muhasebe programı seçin' }),
  /** Gün kapanışından sonra o güne kadarki fişlerle kendiliğinden parti. */
  autoAfterNightAudit: z.boolean().default(false),
});

/**
 * Eşleme: yalnız gönderilen satırlar yazılır; `targetCode` boş satır eşlemeyi siler (hesap aynı kodla gider).
 * `kind` ACCOUNT → `sourceId` genel muhasebe hesabı; LEDGER → cari hesap.
 */
export const accountingExportMappingSchema = z.object({
  mappings: z
    .array(
      z.object({
        kind: z.enum(['ACCOUNT', 'LEDGER'], { error: 'Eşleme türü geçersiz' }),
        sourceId: uuid('Geçersiz kayıt'),
        targetCode: targetCode.nullable(),
      }),
    )
    .min(1, 'En az bir eşleme gönderin')
    .max(MAX_EXPORT_MAPPINGS, `Bir seferde en fazla ${MAX_EXPORT_MAPPINGS} eşleme`),
});

export const accountingExportBatchCreateSchema = z.object({
  requestId: uuid('Geçersiz istek kimliği'),
  /** Kesim günü (dahil): bu güne kadar aktarılmamış bütün fişler. */
  cutoff: isoDayField,
});

export const accountingExportBatchCancelSchema = z.object({
  expectedUpdatedAt,
  reason: z.string({ error: 'Gerekçe yazın' }).trim().min(5, 'Gerekçe en az 5 karakter').max(MAX_REASON, `Gerekçe en fazla ${MAX_REASON} karakter`),
});

export const accountingExportBatchListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ACCOUNTING_EXPORT_STATUSES).optional(),
});

export const accountingExportBatchParamSchema = z.object({ id: uuid('Geçersiz parti') });

/** Dosyayı güncel ayar ve eşlemeyle yeniden üretme (fişler aynı). */
export const accountingExportRegenerateSchema = z.object({ expectedUpdatedAt });
