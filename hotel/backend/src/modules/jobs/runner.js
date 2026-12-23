import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { runWithContext } from '@hotelos/core';
import { JOB_LEASE_MS, JOB_PROGRESS_SIGNAL_MS, JOB_TURN_BUDGET_MS, MAX_JOB_ERROR_LENGTH, jobRetryAt } from '@hotelos/hotel-contracts';
import { prismaUnfiltered as db } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { SQL_NOW, databaseNow } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import { onJobQueued } from './queue.js';
import { jobKind } from './registry.js';

/**
 * Uzun iş çalıştırıcısı (modül 69). Döngü: sıradaki işi üstlen (`FOR UPDATE SKIP LOCKED` — birden çok süreç aynı işi
 * kapmaz) → süre bütçesi dolana kadar parti parti çalıştır (her partiden sonra imleç ve kira kaydedilir) → bitti / sıraya
 * geri / hata. Kirası dolan çalışan iş (çöken süreç) başka süreçte kaldığı imleçten devam eder.
 */

const INSTANCE_ID = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
const POLL_MS = 2_000;

/** İlerleme haberinin son gönderildiği an (iş başına; canlı kanal boğulmasın). @type {Map<string, number>} */
const lastSignal = new Map();

/**
 * Sıradaki işi üstlenir: zamanı gelmiş sıradaki iş ya da kirası dolmuş çalışan iş.
 * @param {{ instanceId?: string, leaseMs?: number }} [options]
 */
export async function claimNextJob({ instanceId = INSTANCE_ID, leaseMs = JOB_LEASE_MS } = {}) {
  const rows = await db.$queryRaw`
    UPDATE "BackgroundJob" AS job
       SET "status" = 'RUNNING', "lockedBy" = ${instanceId},
           "leaseUntil" = ${SQL_NOW} + (${leaseMs} * interval '1 millisecond'),
           "startedAt" = COALESCE(job."startedAt", ${SQL_NOW}), "updatedAt" = ${SQL_NOW}
     WHERE job."id" = (
       SELECT "id" FROM "BackgroundJob"
        WHERE ("status" = 'QUEUED' AND "runAfter" <= ${SQL_NOW})
           OR ("status" = 'RUNNING' AND "leaseUntil" < ${SQL_NOW})
        ORDER BY "runAfter" ASC, "createdAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
    RETURNING job.*`;
  return rows[0] ?? null;
}

/** Kalıcı hata mı: tür öyle işaretlediyse ya da istemci hatası (4xx) ise yeniden denemek boşuna. @param {any} error */
const isPermanent = (error) => error?.permanent === true || (error instanceof AppError && error.statusCode < 500);
const errorText = (error) => String(error?.message ?? error).slice(0, MAX_JOB_ERROR_LENGTH);

/**
 * Sahibi bizsek işi kapatır (bitti / başarısız / iptal) ve türün kancasını aynı transaction'da çalıştırır.
 * @param {any} job @param {'SUCCEEDED' | 'FAILED' | 'CANCELLED'} status @param {{ instanceId: string, result?: any, error?: string | null, cursor?: any, progress?: any }} outcome
 */
async function finishJob(job, status, { instanceId, result = null, error = null, cursor, progress }) {
  lastSignal.delete(job.id);
  await writeWithEvents(async (tx, stage) => {
    const updated = await tx.backgroundJob.updateMany({
      where: { id: job.id, lockedBy: instanceId, status: 'RUNNING' },
      data: { status, result: result ?? undefined, lastError: error, finishedAt: new Date(), lockedBy: null, leaseUntil: null, cursor: cursor ?? undefined, progress: progress ?? undefined },
    });
    if (updated.count === 0) return;
    const row = await tx.backgroundJob.findUnique({ where: { id: job.id } });
    await jobKind(job.kind)?.onFinished?.(tx, stage, { job: row, status, result, error });
    if (job.hotelId) await stage('job.changed', { hotelId: job.hotelId, jobId: job.id, kind: job.kind, status });
  });
}

/** Seyrek ilerleme haberi (en sık `JOB_PROGRESS_SIGNAL_MS`). @param {any} job */
async function signalProgress(job) {
  if (!job.hotelId) return;
  const now = Date.now();
  if (now - (lastSignal.get(job.id) ?? 0) < JOB_PROGRESS_SIGNAL_MS) return;
  lastSignal.set(job.id, now);
  await writeWithEvents((_tx, stage) => stage('job.changed', { hotelId: job.hotelId, jobId: job.id, kind: job.kind, status: 'RUNNING' }));
}

/**
 * Üstlenilen işin bir turu: süre bütçesi dolana, iş bitene, iptal gelene ya da hata olana kadar parti parti.
 * @param {any} job `claimNextJob` çıktısı
 * @param {{ instanceId?: string, budgetMs?: number, leaseMs?: number }} [options]
 * @returns {Promise<'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'YIELDED' | 'RETRY' | 'LOST'>}
 */
export async function runClaimedJob(job, { instanceId = INSTANCE_ID, budgetMs, leaseMs = JOB_LEASE_MS } = {}) {
  const def = jobKind(job.kind);
  if (!def) {
    await finishJob(job, 'FAILED', { instanceId, error: `Tanımsız iş türü: ${job.kind}` });
    return 'FAILED';
  }
  const deadline = Date.now() + (budgetMs ?? def.turnBudgetMs ?? JOB_TURN_BUDGET_MS);
  let { cursor } = job;
  let progress = job.progress ?? {};
  if (job.hotelId && !job.attempts && !job.cursor) await signalProgress(job);

  for (;;) {
    const fresh = await db.backgroundJob.findUnique({ where: { id: job.id }, select: { lockedBy: true, cancelRequested: true, status: true } });
    if (!fresh || fresh.lockedBy !== instanceId || fresh.status !== 'RUNNING') return 'LOST';
    if (fresh.cancelRequested) {
      await finishJob(job, 'CANCELLED', { instanceId, cursor, progress });
      return 'CANCELLED';
    }

    let step;
    try {
      step = await runWithContext({ correlationId: job.id, actor: `job:${job.kind}` }, () => def.run({ job, hotelId: job.hotelId, input: job.input, cursor, progress }));
    } catch (error) {
      return failTurn(job, error, { instanceId, cursor, progress });
    }
    cursor = step.cursor === undefined ? cursor : step.cursor;
    progress = step.progress ?? progress;
    if (step.done) {
      await finishJob(job, 'SUCCEEDED', { instanceId, result: step.result ?? null, cursor, progress });
      return 'SUCCEEDED';
    }

    const outOfTime = Date.now() >= deadline;
    const saved = await db.backgroundJob.updateMany({
      where: { id: job.id, lockedBy: instanceId, status: 'RUNNING' },
      data: outOfTime
        ? { cursor, progress, status: 'QUEUED', lockedBy: null, leaseUntil: null, runAfter: await databaseNow(db) }
        : { cursor, progress, leaseUntil: new Date(Date.now() + leaseMs) },
    });
    if (saved.count === 0) return 'LOST';
    await signalProgress(job);
    if (outOfTime) return 'YIELDED';
  }
}

/**
 * Partide hata: kalıcıysa ya da hak bittiyse başarısız; değilse beklemeyle sıraya (imleç korunur, kaldığı yerden).
 * @param {any} job @param {any} error @param {{ instanceId: string, cursor: any, progress: any }} state
 */
async function failTurn(job, error, { instanceId, cursor, progress }) {
  const attempts = job.attempts + 1;
  const retryAt = isPermanent(error) ? null : jobRetryAt(attempts, new Date(), job.maxAttempts);
  if (!retryAt) {
    await db.backgroundJob.updateMany({ where: { id: job.id, lockedBy: instanceId }, data: { attempts } });
    await finishJob(job, 'FAILED', { instanceId, error: errorText(error), cursor, progress });
    return 'FAILED';
  }
  await db.backgroundJob.updateMany({
    where: { id: job.id, lockedBy: instanceId, status: 'RUNNING' },
    data: { status: 'QUEUED', attempts, lastError: errorText(error), runAfter: retryAt, lockedBy: null, leaseUntil: null, cursor, progress },
  });
  return 'RETRY';
}

/**
 * Sırada iş kalmayana kadar çalıştırır (testler ve tek seferlik betikler). Zamanı gelmemiş (beklemedeki) işe dokunmaz.
 * @param {{ maxTurns?: number, budgetMs?: number, instanceId?: string }} [options]
 * @returns {Promise<number>} çalışan tur sayısı
 */
export async function drainJobs({ maxTurns = 1_000, budgetMs, instanceId = INSTANCE_ID } = {}) {
  let turns = 0;
  while (turns < maxTurns) {
    const job = await claimNextJob({ instanceId });
    if (!job) break;
    await runClaimedJob(job, { instanceId, budgetMs });
    turns += 1;
  }
  return turns;
}

/**
 * Süreç içi çalıştırıcı: yoklama + sıraya alınca anında uyandırma. Tek seferde bir iş (veritabanını boğmasın).
 * @param {{ error: Function, warn?: Function }} logger
 * @param {{ pollMs?: number }} [options]
 * @returns {() => void} durdurur
 */
export function startJobRunner(logger, { pollMs = POLL_MS } = {}) {
  let busy = false;
  let again = false;
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await drainJobs({ maxTurns: 50 });
      } while (again && !stopped);
    } catch (error) {
      logger.error({ err: error }, 'Uzun iş çalıştırıcısı hata verdi');
    } finally {
      busy = false;
    }
  };
  onJobQueued(() => setImmediate(tick));
  const timer = setInterval(tick, pollMs);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
    onJobQueued(() => {});
  };
}
