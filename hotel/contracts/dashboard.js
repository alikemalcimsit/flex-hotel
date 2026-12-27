import { dateField } from './fields.js';
import { z } from './locale.js';

/**
 * Günlük durum ekranı sözleşmeleri (modül 13).
 *
 * Müdür sabah tek ekrana bakıp günü anlar: doluluk, gelecek / gidecek, oda
 * durumu, bu gecenin oda geliri ve ADR, bekleyen işler. Tanımlar oda planının
 * gün özetiyle aynıdır (iki ekranın sayısı ayrışmasın):
 *
 * - **Satılan oda:** o geceyi tüketen konaklama (bekleyen, onaylı, içeride;
 *   geçmiş gecelerde çıkış yapmış olanlar da).
 * - **Satılabilir oda:** toplam oda − arızalı. Hizmet dışı oda satışta
 *   sayılır, paydadan düşmez.
 * - **Doluluk %:** satılan / satılabilir.
 * - **ADR:** oda geliri / fiyatı olan satılan gece.
 */

/** Haftalık serinin gün sayısı. */
export const DASHBOARD_WEEK_DAYS = 7;

/** Haftalık seride iş gününden en fazla bu kadar geriye / ileriye gidilir. */
export const DASHBOARD_WEEK_MAX_OFFSET_DAYS = 366;

/** Günlük durumdaki açık arıza listesi (fazlası oda listesinde). */
export const DASHBOARD_FAULT_LIST_LIMIT = 10;

/** "VIP ve ücretsiz odalar" kartı (paket A): bugün dahil kaç günün gelecekleri, en fazla kaç satır. */
export const DASHBOARD_SPECIAL_STAY_DAYS = 7;
export const DASHBOARD_SPECIAL_STAY_LIMIT = 10;

/** "Satışa kapalı günler" kartı (107, paket C): bugün dahil kaç günün stop-sale'i, en fazla kaç satır. */
export const DASHBOARD_CLOSED_SALES_DAYS = 30;
export const DASHBOARD_CLOSED_SALES_LIMIT = 8;

/**
 * Bütçe kartının sütunları (107, paket C): kapanan son gece, bu gece (eldeki) ve ay başından düne.
 * Aylık bütçe günlere eşit bölünür; doluluk ve ADR hedefi ayın her gününde aynıdır.
 */
export const DASHBOARD_BUDGET_PERIODS = Object.freeze(['YESTERDAY', 'TODAY', 'MONTH_TO_DATE']);

/** Bütçe kartının satırları; sıra ekrandaki sıradır. */
export const DASHBOARD_BUDGET_METRICS = Object.freeze([
  { key: 'OCCUPANCY', unit: 'PCT' },
  { key: 'ADR', unit: 'MONEY' },
  { key: 'REVPAR', unit: 'MONEY' },
  { key: 'ROOM_REVENUE', unit: 'MONEY' },
  { key: 'GUESTS', unit: 'COUNT' },
]);

/**
 * Haftalık seri: `from` verilmezse bugünden başlar. Pencere iş gününden en
 * fazla `DASHBOARD_WEEK_MAX_OFFSET_DAYS` uzakta olabilir (sunucu denetler;
 * iş günü otelin saat dilimine bağlı).
 */
export const dashboardWeekQuerySchema = z.object({
  from: dateField.optional(),
});
