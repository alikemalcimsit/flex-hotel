import { exportAfterDay } from '../accounting-export/batches.js';
import { journalizeDay, journalizeSource } from '../ledger/journalize.js';
import { syncPayrollRun } from '../payroll/postings.js';
import * as postings from './postings.js';

/**
 * Muhasebe aktörünün servisi (modül 47): aktör (`lib/actors.js`) ve görev yeniden denemesi (`task-retry.js`) aynı
 * işleri çağırsın diye tek yerde.
 */
export const accountingWorkerService = Object.freeze({
  syncFolioPayment: postings.syncFolioPayment,
  syncEventPayment: postings.syncEventPayment,
  syncPosPayment: postings.syncPosPayment,
  syncSpaPayment: postings.syncSpaPayment,
  syncGoodsReceipt: postings.syncGoodsReceipt,
  syncAgencyBonus: postings.syncAgencyBonus,
  syncEventCharge: postings.syncEventCharge,
  syncInvoice: postings.syncInvoice,
  syncPayrollRun,
  journalizeSource,
  journalizeDay,
  exportAfterDay,
});
