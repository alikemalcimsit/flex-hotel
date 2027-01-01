import { getContext } from '@hotelos/core';
import { OFFLINE_AGE_HEADER, OFFLINE_MAX_AGE_MS, OFFLINE_REQUEST_HEADER } from '@hotelos/hotel-contracts';
import { z } from 'zod';
import { prisma, prismaUnfiltered } from '../db.js';
import { ConflictError, ValidationError } from './errors.js';
import { sqlTimestamp } from './sql-time.js';

/**
 * İnternetsiz yapılmış işler (modül 73): telefon işi numarasıyla yollar, aynı numara ikinci kez gelirse iş yeniden yapılmaz.
 *
 * Bir ucu açmak için üç şey gerekir:
 * 1. route'ta `config: { offline: OFFLINE_ACTION.… }` (numarası olan istek işaretsiz uca giremez),
 * 2. serviste asıl yazımın `applyOnce` ile sarılması (iş ve numarası aynı transaction'da kalır; iş tek transaction olmalı),
 * 3. "ne zaman yapıldı" alanlarında `new Date()` yerine `workTime()`; iş arada boşa çıkabiliyorsa `lateWorkTime()` ile kontrol.
 */

/** Telefon aynı işi en geç günler içinde yeniden dener; numara bundan sonra silinir. */
export const OFFLINE_REQUEST_RETENTION_DAYS = 30;
const PURGE_BATCH = 5_000;
/** Bundan uzun beklemiş iş geç gelmiş sayılır; kısası, cevabı beklenirken geçen süredir. */
const LATE_AFTER_MS = 60_000;

const headersSchema = z.object({ requestId: z.string().uuid(), ageMs: z.coerce.number().int().min(0) });

/** @param {import('fastify').FastifyInstance} app */
export function registerOfflineRequests(app) {
  app.addHook('preHandler', async (request, reply) => {
    const requestId = request.headers[OFFLINE_REQUEST_HEADER];
    if (requestId === undefined) return;
    const action = request.routeOptions.config.offline;
    if (!action || !request.auth || !request.hotelId) throw new ConflictError('Bu işlem internetsiz yapılamaz. Bağlantı varken yeniden deneyin.', 'OFFLINE_NOT_ALLOWED');

    const parsed = headersSchema.safeParse({ requestId, ageMs: request.headers[OFFLINE_AGE_HEADER] ?? 0 });
    if (!parsed.success) throw new ValidationError('İşin numarası geçersiz');
    const { hotelId } = request;
    const { userId } = request.auth;

    const done = await prisma.offlineRequest.findFirst({ where: { hotelId, requestId: parsed.data.requestId } });
    if (done) {
      if (done.userId !== userId || done.action !== action) throw new ConflictError('Bu iş numarası başka bir işte kullanılmış', 'OFFLINE_REQUEST_REUSED');
      return reply.send({ success: true, data: { id: done.entityId, updatedAt: done.entityVersion, isReplay: true } });
    }
    const age = Math.min(parsed.data.ageMs, OFFLINE_MAX_AGE_MS);
    /** @type {any} */ (getContext()).offline = { requestId: parsed.data.requestId, hotelId, userId, action, occurredAt: new Date(Date.now() - age) };
    return undefined;
  });
}

const currentRequest = () => /** @type {any} */ (getContext())?.offline ?? null;

/** İşin yapıldığı an: telefonda bekleyip geldiyse o zamanki, değilse şimdi. */
export const workTime = () => currentRequest()?.occurredAt ?? new Date();

/** İş telefonda bekleyip geç geldiyse yapıldığı an, değilse `null`: arada olan bir şey işi geçersiz kılmış olabilir. */
export const lateWorkTime = () => {
  const occurredAt = currentRequest()?.occurredAt;
  return occurredAt && Date.now() - occurredAt.getTime() > LATE_AFTER_MS ? occurredAt : null;
};

/**
 * İşi numarasıyla birlikte yazar. Aynı numara aynı anda iki kez gelirse ikincisi birincinin bitmesini bekler, sonra
 * `REQUEST_IN_PROGRESS` ile döner; telefon yeniden deneyince kayıtlı sonucu alır. Numarasız istekte iş olduğu gibi yapılır.
 *
 * @template T
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {() => Promise<T>} work
 * @param {(result: T) => { id: string, updatedAt: Date }} entityOf işin yazdığı kayıt: telefondaki sonraki iş yeni sürümle gönderilir
 * @returns {Promise<T>}
 */
export async function applyOnce(tx, work, entityOf) {
  const request = currentRequest();
  if (!request) return work();
  const { hotelId, requestId, userId, action } = request;
  const { count } = await tx.offlineRequest.createMany({ data: [{ hotelId, requestId, userId, action }], skipDuplicates: true });
  if (count === 0) throw new ConflictError('Bu iş şu anda kaydediliyor', 'REQUEST_IN_PROGRESS');
  const result = await work();
  const entity = entityOf(result);
  await tx.offlineRequest.update({ where: { hotelId_requestId: { hotelId, requestId } }, data: { entityId: entity.id, entityVersion: entity.updatedAt } });
  return result;
}

/** @param {Date} [now] @returns {Promise<number>} silinen numara */
export async function purgeOfflineRequests(now = new Date()) {
  const cut = sqlTimestamp(new Date(now.getTime() - OFFLINE_REQUEST_RETENTION_DAYS * 24 * 60 * 60_000));
  let total = 0;
  for (;;) {
    const deleted = await prismaUnfiltered.$executeRaw`
      DELETE FROM "OfflineRequest" WHERE "id" IN (SELECT "id" FROM "OfflineRequest" WHERE "createdAt" < ${cut} LIMIT ${PURGE_BATCH})`;
    total += deleted;
    if (deleted < PURGE_BATCH) return total;
  }
}
