import { currentActor } from '@hotelos/core';
import { JOB_OPEN_STATUSES } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { databaseNow } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import { jobKind, visibleKinds } from './registry.js';

/**
 * Uzun işin kuyruğu (modül 69): sıraya alma, iptal, okuma. Çalıştırma `runner.js`'te.
 */

/** Çalıştırıcıyı uyandırır (runner bağlar; döngüsel içe aktarmayı önler). */
let kick = () => {};
/** @param {() => void} fn */
export function onJobQueued(fn) {
  kick = fn;
}

/** @param {any} row */
export function jobView(row) {
  return {
    id: row.id,
    hotelId: row.hotelId,
    kind: row.kind,
    status: row.status,
    progress: row.progress ?? {},
    result: row.result ?? null,
    lastError: row.lastError,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    cancelRequested: row.cancelRequested,
    runAfter: row.runAfter,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * İşi sıraya alır — çağıranın transaction'ında (kendi kaydıyla birlikte atomik). Aynı otelde aynı tür + `dedupeKey` ile
 * açık iş varsa yenisi açılmaz, o döner. Commit'ten sonra `kickJobs()` çağrılmalı (`afterCommit` verilirse kendisi yapar).
 * `runAfter` verilmezse iş hemen alınabilir: zamanı, çalıştırıcının baktığı veritabanı saatinden yazılır.
 *
 * @param {any} tx
 * @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ hotelId: string | null, kind: string, input?: object, dedupeKey?: string | null, runAfter?: Date, createdBy?: string }} spec
 * @param {(fn: () => void) => void} [afterCommit]
 */
export async function enqueueJob(tx, stage, spec, afterCommit) {
  const def = jobKind(spec.kind);
  if (!def) throw new ValidationError(`Tanımsız iş türü: ${spec.kind}`);
  if (spec.dedupeKey) {
    const open = await tx.backgroundJob.findFirst({ where: { hotelId: spec.hotelId, kind: spec.kind, dedupeKey: spec.dedupeKey, status: { in: [...JOB_OPEN_STATUSES] } } });
    if (open) return { job: open, created: false };
  }
  const job = await tx.backgroundJob.create({
    data: {
      hotelId: spec.hotelId,
      kind: spec.kind,
      input: spec.input ?? {},
      dedupeKey: spec.dedupeKey ?? null,
      maxAttempts: def.maxAttempts ?? undefined,
      runAfter: spec.runAfter ?? (await databaseNow(tx)),
      createdBy: spec.createdBy ?? currentActor(),
    },
  });
  if (job.hotelId) await stage('job.changed', { hotelId: job.hotelId, jobId: job.id, kind: job.kind, status: job.status });
  afterCommit?.(kickJobs);
  return { job, created: true };
}

/**
 * Kendi transaction'ında sıraya alır (ayrı kayıt yazmayan çağıranlar için). Eşzamanlı iki istek aynı `dedupeKey`'le
 * gelirse tekil indeks ikinciyi düşürür; o zaman açık olan iş döner.
 * @param {Parameters<typeof enqueueJob>[2]} spec
 */
export async function startJob(spec) {
  try {
    return await writeWithEvents((tx, stage, afterCommit) => enqueueJob(tx, stage, spec, afterCommit));
  } catch (error) {
    if (error?.code !== 'P2002' || !spec.dedupeKey) throw error;
    const open = await prisma.backgroundJob.findFirst({ where: { hotelId: spec.hotelId, kind: spec.kind, dedupeKey: spec.dedupeKey, status: { in: [...JOB_OPEN_STATUSES] } } });
    if (!open) throw error;
    return { job: open, created: false };
  }
}

export function kickJobs() {
  try {
    kick();
  } catch {
    // Uyandırma en iyi çaba: çalıştırıcı en geç bir sonraki yoklamada işi bulur.
  }
}

/**
 * @param {string} hotelId @param {string} jobId @param {readonly string[]} permissions
 */
export async function getJob(hotelId, jobId, permissions) {
  const row = await prisma.backgroundJob.findFirst({ where: { id: jobId, hotelId } });
  if (!row || !visibleKinds(permissions).includes(row.kind)) throw new NotFoundError('İş bulunamadı');
  return jobView(row);
}

/**
 * @param {string} hotelId
 * @param {{ page: number, pageSize: number, kind?: string, status?: string, open?: boolean }} query
 * @param {readonly string[]} permissions
 */
export async function listJobs(hotelId, query, permissions) {
  const kinds = visibleKinds(permissions).filter((kind) => !query.kind || kind === query.kind);
  const status = query.status ? { status: query.status } : query.open === undefined ? {} : { status: query.open ? { in: [...JOB_OPEN_STATUSES] } : { notIn: [...JOB_OPEN_STATUSES] } };
  const where = { hotelId, kind: { in: kinds }, ...status };
  const [items, total] = await Promise.all([
    prisma.backgroundJob.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.backgroundJob.count({ where }),
  ]);
  return { items: items.map(jobView), total, page: query.page, pageSize: query.pageSize };
}

/**
 * İptal: sıradaki iş hemen iptal olur; çalışan iş bir sonraki parti sınırında durur (parti yarıda kesilmez).
 * @param {string} hotelId @param {string} jobId @param {readonly string[]} permissions
 */
export async function cancelJob(hotelId, jobId, permissions) {
  const current = await getJob(hotelId, jobId, permissions);
  if (!JOB_OPEN_STATUSES.includes(current.status)) throw new ConflictError('İş zaten bitmiş', 'JOB_FINISHED');
  return writeWithEvents(async (tx, stage) => {
    const queued = await tx.backgroundJob.updateMany({
      where: { id: jobId, hotelId, status: 'QUEUED' },
      data: { status: 'CANCELLED', cancelRequested: true, finishedAt: new Date(), lockedBy: null, leaseUntil: null },
    });
    if (queued.count === 1) {
      const row = await tx.backgroundJob.findUnique({ where: { id: jobId } });
      await jobKind(row.kind)?.onFinished?.(tx, stage, { job: row, status: 'CANCELLED', result: null, error: null });
      await stage('job.changed', { hotelId, jobId, kind: row.kind, status: 'CANCELLED' });
      return jobView(row);
    }
    await tx.backgroundJob.updateMany({ where: { id: jobId, hotelId, status: 'RUNNING' }, data: { cancelRequested: true } });
    return jobView(await tx.backgroundJob.findUnique({ where: { id: jobId } }));
  });
}
