import { runWithContext } from '@hotelos/core';
import { PERMISSIONS } from '../../lib/permissions.js';
import { registerJobKind } from '../jobs/registry.js';
import { EXPORT_JOB, onExportJobFinished, runExportTurn } from './batches.js';

/** Dış muhasebe aktarımının uzun işi (modül 96): partinin fişleri, dosya, mutabakat. */
export function registerAccountingExportJobs() {
  registerJobKind({
    kind: EXPORT_JOB,
    permission: PERMISSIONS.LEDGER_VIEW,
    // Partiyi açan görevli (otomatik partide muhasebe aktörü) denetim izinde görünür.
    run: ({ job, hotelId, input }) => runWithContext({ correlationId: job.id, actor: input.actor ?? 'system' }, () => runExportTurn(/** @type {string} */ (hotelId), input)),
    onFinished: onExportJobFinished,
  });
}
