import { runWithContext } from '@hotelos/core';
import { PERMISSIONS } from '../../lib/permissions.js';
import { registerJobKind } from '../jobs/registry.js';
import { CLOSE_JOB, closeDayTurn } from './service.js';

/** Gün kapanışının uzun işi (modül 18): gelmeyenler partiler hâlinde, oda ücretleri, kapanış kaydı. */
export function registerNightAuditJobs() {
  registerJobKind({
    kind: CLOSE_JOB,
    permission: PERMISSIONS.NIGHT_AUDIT_VIEW,
    // Kullanıcının kapanışı: denetim izinde iş değil, kapatan görevli görünür.
    run: ({ job, hotelId, input, cursor }) => runWithContext({ correlationId: job.id, actor: input.actor }, () => closeDayTurn(hotelId, input, cursor)),
  });
}
