import { accountingHandlers } from '@hotelos/accounting-worker';
import { prisma } from '../../db.js';
import { completeManualTaskAsSystem } from '../manual-tasks/service.js';
import { accountingWorkerService } from './worker-service.js';

/** Muhasebe aktörünün düşürdüğü görevler (aktör adı, manifestteki ad). */
const ACCOUNTING_ACTOR = 'accounting-worker';
/** Bir seferde yeniden denenen en fazla görev (eşitleme isteği uzamasın). */
const RETRY_LIMIT = 200;

/**
 * Muhasebe aktörünün işleyemeyip manuel göreve düşürdüğü olayları yeniden dener (eşleme ya da cari düzeltilip
 * eşitlemeden sonra). İşler idempotent: eşitleme belgeyi zaten yazdıysa ikinci kez yazılmaz, görev yine kapanır.
 * Başarılanın görevi "Eşitlemede işlendi" notuyla kapanır; hâlâ işlenemeyen açık kalır.
 * @param {string} hotelId
 * @returns {Promise<{ closed: number, stillOpen: number, lastError: string | null }>}
 */
export async function retryOpenTasks(hotelId) {
  const handlers = accountingHandlers(accountingWorkerService);
  const tasks = await prisma.manualTask.findMany({
    where: { hotelId, actorName: ACCOUNTING_ACTOR, closedAt: null, deletedAt: null },
    select: { id: true, originalEvent: true },
    orderBy: { createdAt: 'asc' },
    take: RETRY_LIMIT,
  });
  let closed = 0;
  let lastError = null;
  for (const task of tasks) {
    const event = /** @type {{ name?: string, payload?: any } | null} */ (task.originalEvent);
    const handler = event?.name ? handlers[event.name] : undefined;
    if (!handler || event.payload?.hotelId !== hotelId) continue;
    try {
      const outcome = await handler(event.payload);
      await completeManualTaskAsSystem(hotelId, task.id, `Eşitlemede işlendi: ${outcome.message}`);
      closed += 1;
    } catch (error) {
      // Hâlâ işlenemiyor (eşleme / cari eksik): görev açık kalır; son sebep eşitleme sonucunda gösterilir.
      lastError = /** @type {Error} */ (error).message;
    }
  }
  return { closed, stillOpen: tasks.length - closed, lastError };
}
