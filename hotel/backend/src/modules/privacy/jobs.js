import { randomUUID } from 'node:crypto';
import { runWithContext } from '@hotelos/core';
import { startRecurringJobs } from '../../lib/recurring.js';
import { warnDueRequests } from './requests.js';
import { PRIVACY_SYSTEM_ACTOR, runDueHotels } from './retention.js';

/**
 * KVKK'nın zamanlanmış işleri (modül 71, yalnızca sunucu sürecinde).
 *
 * | İş                      | Sıklık | Neden |
 * |-------------------------|--------|-------|
 * | Süresi dolanları silme  | 15 dk  | Otelin saatiyle 04:00'ten sonra günde bir tam tur; bitmeyen tur sonraki uyanışta sürer |
 * | Başvuru süresi uyarısı  | 1 sa   | 30 günlük cevap süresi yaklaşınca ve geçince zile düşer |
 */
const RETENTION_INTERVAL_MS = 15 * 60_000;
const WARNING_INTERVAL_MS = 60 * 60_000;

/** @param {{ info: Function, warn: Function, error: Function }} logger @returns {() => void} */
export function startPrivacyJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'privacy-retention',
      intervalMs: RETENTION_INTERVAL_MS,
      run: async () => {
        const records = await runDueHotels(logger);
        if (records > 0) logger.info({ records }, 'Saklama süresi dolan kişisel veriler silindi');
      },
    },
    { name: 'privacy-request-due', intervalMs: WARNING_INTERVAL_MS, run: () => runWithContext({ correlationId: randomUUID(), actor: PRIVACY_SYSTEM_ACTOR }, () => warnDueRequests()) },
  ]);
}
