/**
 * Toplu veri taşıyan dosya uçları (modül 71): indirildiğinde `security.data.exported` olayı yazılır; destek oturumuna kapalıdır.
 *
 * Tek kaydın çıktısı (bir faturanın, bir teklifin PDF'i) toplu veri değildir: o uçlar `support-gate.js`'teki `CLOSED_ROUTES`'ta
 * durur. Yeni bir indirme ucu ikisinden birine yazılmalı; `support-gate.test.js` unutulanı yakalar.
 *
 * @type {ReadonlyMap<string, 'PAYROLL' | 'EMPLOYEE_DOCUMENT' | 'ACCOUNTING' | 'LEDGER_BOOKS' | 'AGENCY_BONUS' | 'COUPONS'>}
 */
export const EXPORT_ROUTES = new Map([
  ['/payroll/runs/:runId/export', 'PAYROLL'],
  ['/payroll/runs/:runId/pdf', 'PAYROLL'],
  ['/hr/documents/:documentId/file', 'EMPLOYEE_DOCUMENT'],
  ['/accounting-export/batches/:id/file', 'ACCOUNTING'],
  ['/edefter/periods/:period/files/:fileName', 'LEDGER_BOOKS'],
  ['/edefter/periods/:period/archive', 'LEDGER_BOOKS'],
  ['/agency-bonus/settlements/:bonusId/export', 'AGENCY_BONUS'],
  ['/promotions/:promotionId/coupons/export', 'COUPONS'],
]);
