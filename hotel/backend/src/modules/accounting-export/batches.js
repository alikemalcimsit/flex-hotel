import { currentActor, toIsoDay } from '@hotelos/core';
import { ACCOUNTING_EXPORT_READINESS, ACCOUNTING_EXPORT_TARGET_LABELS, MAX_EXPORT_ENTRIES } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError } from '../../lib/errors.js';
import { openFile, removeFiles, saveFile } from '../../lib/file-storage.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { nextVoucherNumber } from '../accounting/shared.js';
import { enqueueJob } from '../jobs/queue.js';
import { dateOnly, day, iso, money } from '../ledger/shared.js';
import { exportProvider } from './providers/index.js';
import { exportableEntries, reconcileEntries, targetCodeOf } from './rules.js';
import { loadExportSettings, loadMappingMaps } from './settings.js';

/**
 * Aktarım partileri (modül 96). Parti açılınca uzun iş sıraya girer; iş kesim gününe kadar aktarılmamış fişleri
 * seçer, eşler, mutabakatı denetler, dosyayı yazar ve fişleri partiye bağlar (bir fiş bir kez).
 */

export const EXPORT_JOB = 'accounting.export';
const OPEN_STATUSES = Object.freeze(['QUEUED', 'RUNNING']);
const NUMBER_PREFIX = 'AKT';

const ENTRY_SELECT = Object.freeze({
  id: true,
  number: true,
  date: true,
  description: true,
  reference: true,
  status: true,
  total: true,
  reversalOfId: true,
  reversal: { select: { id: true } },
  lines: {
    orderBy: { sortOrder: 'asc' },
    select: {
      debit: true,
      credit: true,
      description: true,
      accountId: true,
      ledgerAccountId: true,
      account: { select: { code: true, name: true } },
      ledgerAccount: { select: { code: true, name: true, taxNumber: true } },
    },
  },
});

/** @param {any} row */
export const batchView = (row) => ({
  id: row.id,
  number: row.number,
  target: row.target,
  targetLabel: ACCOUNTING_EXPORT_TARGET_LABELS[row.target],
  status: row.status,
  trigger: row.trigger,
  cutoff: day(row.cutoff),
  firstDate: day(row.firstDate),
  lastDate: day(row.lastDate),
  entryCount: row.entryCount,
  lineCount: row.lineCount,
  debitTotal: money(row.debitTotal),
  creditTotal: money(row.creditTotal),
  sourceTotal: money(row.sourceTotal),
  leftOver: row.leftOver,
  skippedCount: row.skippedCount,
  fileName: row.fileName,
  hasFile: Boolean(row.fileKey),
  jobId: row.jobId,
  error: row.error,
  cancelledAt: iso(row.cancelledAt),
  cancelledBy: row.cancelledBy,
  cancelReason: row.cancelReason,
  createdBy: row.createdBy,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

/**
 * Parti açar ve işini sıraya alır. Aynı anda tek açık parti (iki parti aynı fişi kapmasın); aynı istek kimliği ikinci
 * parti açmaz. Aktarılacak fiş yoksa açılmaz (otomatik partide sessizce `null`).
 * @param {string} hotelId @param {{ requestId?: string | null, cutoff: string }} input
 * @param {{ trigger?: 'MANUAL' | 'AUTO' }} [options]
 */
export async function createBatch(hotelId, input, { trigger = 'MANUAL' } = {}) {
  if (input.requestId) {
    const prior = await prisma.accountingExportBatch.findFirst({ where: { hotelId, requestId: input.requestId } });
    if (prior) return { batch: batchView(prior), created: false };
  }
  const settings = await loadExportSettings(prisma, hotelId);
  if (ACCOUNTING_EXPORT_READINESS[settings.target] === 'DOCS_PENDING') throw new ValidationError(`${ACCOUNTING_EXPORT_TARGET_LABELS[settings.target]} aktarım biçimi doküman bekliyor; ayardan başka bir hedef seçin`, { field: 'target' });
  const pending = await prisma.journalEntry.count({ where: { hotelId, date: { lte: dateOnly(input.cutoff) }, exportItems: { none: {} } } });
  if (pending === 0) {
    if (trigger === 'AUTO') return { batch: null, created: false };
    throw new ValidationError('Bu güne kadar aktarılmamış fiş yok', { field: 'cutoff' });
  }
  const actor = currentActor();
  const batch = await writeWithEvents(async (tx, stage, afterCommit) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`accounting-export:${hotelId}`}))`;
    const open = await tx.accountingExportBatch.findFirst({ where: { hotelId, status: { in: [...OPEN_STATUSES] } }, select: { number: true } });
    if (open) throw new ConflictError(`${open.number} hazırlanıyor; bitince yeni parti açın`, 'EXPORT_IN_PROGRESS');
    const number = await nextVoucherNumber(tx, hotelId, NUMBER_PREFIX, input.cutoff);
    const row = await tx.accountingExportBatch.create({
      data: { hotelId, number, target: settings.target, trigger, cutoff: dateOnly(input.cutoff), requestId: input.requestId ?? null, createdBy: actor },
    });
    const { job } = await enqueueJob(tx, stage, { hotelId, kind: EXPORT_JOB, input: { batchId: row.id, actor }, dedupeKey: row.id, createdBy: actor }, afterCommit);
    const queued = await tx.accountingExportBatch.update({ where: { id: row.id }, data: { jobId: job.id } });
    await recordAudit(tx, { hotelId, entity: 'AccountingExportBatch', entityId: row.id, action: 'CREATE', after: { number, target: settings.target, cutoff: input.cutoff, trigger } });
    await stage('accounting.export.changed', { hotelId, batchId: row.id, change: 'QUEUED' });
    return queued;
  });
  return { batch: batchView(batch), created: true };
}

/** @param {string} hotelId @param {{ page: number, pageSize: number, status?: string }} query */
export async function listBatches(hotelId, query) {
  const where = { hotelId, ...(query.status ? { status: /** @type {any} */ (query.status) } : {}) };
  const { skip, take } = toSkipTake(query);
  const [rows, total, pending] = await Promise.all([
    prisma.accountingExportBatch.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.accountingExportBatch.count({ where }),
    prisma.journalEntry.count({ where: { hotelId, exportItems: { none: {} } } }),
  ]);
  return { ...buildPage(rows.map(batchView), total, query), pendingEntries: pending };
}

/** @param {string} hotelId @param {string} id */
export async function getBatch(hotelId, id) {
  const row = await prisma.accountingExportBatch.findFirst({ where: { id, hotelId } });
  if (!row) throw new NotFoundError('Aktarım partisi bulunamadı');
  return batchView(row);
}

/* ─────────────── Dosya ─────────────── */

/**
 * Fişler → hedef programın normalize verisi.
 * @param {any[]} entries `ENTRY_SELECT` @param {{ accountMap: Map<string, string>, ledgerMap: Map<string, string> }} maps
 */
function exportEntries(entries, { accountMap, ledgerMap }) {
  return entries.map((entry) => ({
    number: entry.number,
    date: toIsoDay(entry.date),
    description: entry.description,
    reference: entry.reference,
    lines: entry.lines.map((line) => ({
      code: targetCodeOf({ accountId: line.accountId, accountCode: line.account.code, ledgerAccountId: line.ledgerAccountId }, accountMap, ledgerMap),
      name: line.account.name,
      debit: money(line.debit),
      credit: money(line.credit),
      description: line.description,
      cari: line.ledgerAccount ? { code: line.ledgerAccount.code, name: line.ledgerAccount.name, taxNumber: line.ledgerAccount.taxNumber } : null,
    })),
  }));
}

/**
 * Dosyayı üretir ve saklar; mutabakat tutmazsa hata (dosya yazılmaz).
 * @param {string} hotelId @param {any} batch @param {string} target @param {any[]} entries
 */
async function buildFile(hotelId, batch, target, entries) {
  const reconciliation = reconcileEntries(entries.map((entry) => ({ total: entry.total, lines: entry.lines })));
  if (!reconciliation.ok) {
    return { error: `Mutabakat tutmadı: borç ${reconciliation.debit}, alacak ${reconciliation.credit}, fiş toplamı ${reconciliation.source}`, reconciliation };
  }
  const provider = exportProvider(target);
  if (!provider?.build) return { error: `${ACCOUNTING_EXPORT_TARGET_LABELS[target]} aktarım biçimi doküman bekliyor`, reconciliation };
  const [hotel, seller, maps] = await Promise.all([
    prisma.hotel.findUnique({ where: { id: hotelId }, select: { name: true, currency: true } }),
    prisma.invoiceSettings.findUnique({ where: { hotelId }, select: { taxNumber: true } }),
    loadMappingMaps(prisma, hotelId),
  ]);
  const file = await provider.build({
    hotel: { name: hotel.name, taxNumber: seller?.taxNumber ?? null },
    currency: hotel.currency,
    batch: { number: batch.number, cutoff: toIsoDay(batch.cutoff) },
    entries: exportEntries(entries, maps),
  });
  const fileName = `${batch.number}-${target.toLowerCase().replace('_', '-')}.${file.extension}`;
  const fileKey = `accounting-export/${hotelId}/${batch.id}/${fileName}`;
  await saveFile(fileKey, file.body);
  return { reconciliation, fileKey, fileName, contentType: file.contentType };
}

/** Partinin ilk / son günü ve satır sayısı. @param {any[]} entries */
const summaryOf = (entries) => ({
  entryCount: entries.length,
  lineCount: entries.reduce((sum, entry) => sum + entry.lines.length, 0),
  firstDate: entries[0]?.date ?? null,
  lastDate: entries.at(-1)?.date ?? null,
});

/**
 * Uzun işin turu: kesim gününe kadar aktarılmamış fişleri seçer, dosyayı yazar, fişleri partiye bağlar. Tek tur
 * (parti en çok `MAX_EXPORT_ENTRIES` fiş). Yeniden çalışırsa (süreç çöktü) aynı fişleri yeniden seçer — dosya üzerine
 * yazılır, bağ aynı işlemde.
 * @param {string} hotelId @param {{ batchId: string }} input
 */
export async function runExportTurn(hotelId, input) {
  const batch = await prisma.accountingExportBatch.findFirst({ where: { id: input.batchId, hotelId } });
  if (!batch || !OPEN_STATUSES.includes(batch.status)) return { done: true };
  await prisma.accountingExportBatch.update({ where: { id: batch.id }, data: { status: 'RUNNING' } });
  const candidates = await prisma.journalEntry.findMany({
    where: { hotelId, date: { lte: batch.cutoff }, exportItems: { none: {} } },
    orderBy: [{ date: 'asc' }, { number: 'asc' }],
    take: MAX_EXPORT_ENTRIES + 1,
    select: ENTRY_SELECT,
  });
  const selection = exportableEntries(candidates.map((row) => ({ ...row, reversalId: row.reversal?.id ?? null })));
  const entries = selection.entries.slice(0, MAX_EXPORT_ENTRIES);
  const { skipped } = selection;
  const leftOver = (await prisma.journalEntry.count({ where: { hotelId, exportItems: { none: {} } } })) - entries.length - skipped.length;
  // Yalnız birbirini götüren çiftler kaldıysa dosya yok; çiftler yine işlenir (bir daha bakılmaz).
  const built = entries.length
    ? await buildFile(hotelId, batch, batch.target, entries)
    : skipped.length
      ? { reconciliation: { debit: '0.00', credit: '0.00', source: '0.00' }, fileKey: null, fileName: null, contentType: null }
      : { error: 'Aktarılacak fiş kalmadı' };

  await writeWithEvents(async (tx, stage) => {
    if (built.error) {
      await tx.accountingExportBatch.update({ where: { id: batch.id }, data: { status: 'FAILED', error: built.error } });
      await stage('accounting.export.changed', { hotelId, batchId: batch.id, change: 'FAILED' });
      return;
    }
    try {
      await tx.accountingExportItem.createMany({
        data: [
          ...entries.map((entry) => ({ hotelId, batchId: batch.id, journalEntryId: entry.id })),
          ...skipped.map((entry) => ({ hotelId, batchId: batch.id, journalEntryId: entry.id, skipped: true })),
        ],
      });
    } catch (error) {
      if (error?.code === 'P2002') throw Object.assign(new ConflictError('Fişlerin bir kısmı başka bir partiye girdi; partiyi yeniden açın', 'EXPORT_CONFLICT'), { permanent: true });
      throw error;
    }
    const summary = summaryOf(entries);
    await tx.accountingExportBatch.update({
      where: { id: batch.id },
      data: {
        status: 'READY',
        error: null,
        entryCount: summary.entryCount,
        lineCount: summary.lineCount,
        firstDate: summary.firstDate,
        lastDate: summary.lastDate,
        debitTotal: built.reconciliation.debit,
        creditTotal: built.reconciliation.credit,
        sourceTotal: built.reconciliation.source,
        leftOver: Math.max(0, leftOver),
        skippedCount: skipped.length,
        fileKey: built.fileKey,
        fileName: built.fileName,
        contentType: built.contentType,
      },
    });
    await stage('accounting.export.changed', { hotelId, batchId: batch.id, change: 'READY' });
    await stage('accounting.export.completed', { hotelId, batchId: batch.id, number: batch.number, target: batch.target, entryCount: summary.entryCount, total: built.reconciliation.source });
  });
  return { done: true, result: { batchId: batch.id } };
}

/** İş kalıcı hata / iptalle bittiyse parti başarısız. @param {any} tx @param {Function} stage @param {{ job: any, status: string, error: string | null }} outcome */
export async function onExportJobFinished(tx, stage, { job, status, error }) {
  if (status === 'SUCCEEDED') return;
  const updated = await tx.accountingExportBatch.updateMany({
    where: { id: job.input.batchId, status: { in: [...OPEN_STATUSES] } },
    data: { status: 'FAILED', error: error ?? (status === 'CANCELLED' ? 'İş iptal edildi' : 'Aktarım tamamlanamadı') },
  });
  if (updated.count) await stage('accounting.export.changed', { hotelId: job.hotelId, batchId: job.input.batchId, change: 'FAILED' });
}

/**
 * Hazır partinin dosyasını güncel ayar ve eşlemeyle yeniden üretir (fişler aynı). Eşleme düzeltildiğinde kullanılır.
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date }} input
 */
export async function regenerateBatch(hotelId, id, input) {
  const batch = await prisma.accountingExportBatch.findFirst({ where: { id, hotelId } });
  if (!batch) throw new NotFoundError('Aktarım partisi bulunamadı');
  if (batch.status !== 'READY') throw new ConflictError('Yalnız hazır parti yeniden üretilir', 'EXPORT_NOT_READY');
  if (batch.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError();
  const settings = await loadExportSettings(prisma, hotelId);
  const entries = await prisma.journalEntry.findMany({ where: { hotelId, exportItems: { some: { batchId: batch.id, skipped: false } } }, orderBy: [{ date: 'asc' }, { number: 'asc' }], select: ENTRY_SELECT });
  if (entries.length === 0) throw new ConflictError('Bu partide dosyaya giren fiş yok', 'EXPORT_EMPTY');
  const built = await buildFile(hotelId, batch, settings.target, entries);
  if (built.error) throw new ValidationError(built.error);
  await writeWithEvents(async (tx, stage) => {
    await tx.accountingExportBatch.update({ where: { id: batch.id }, data: { target: /** @type {any} */ (settings.target), fileKey: built.fileKey, fileName: built.fileName, contentType: built.contentType } });
    await recordAudit(tx, { hotelId, entity: 'AccountingExportBatch', entityId: batch.id, action: 'UPDATE', before: { target: batch.target, fileName: batch.fileName }, after: { target: settings.target, fileName: built.fileName } });
    await stage('accounting.export.changed', { hotelId, batchId: batch.id, change: 'REGENERATED' });
  });
  if (batch.fileKey && batch.fileKey !== built.fileKey) await removeFiles([batch.fileKey]);
  return getBatch(hotelId, batch.id);
}

/**
 * Partiyi geri alır (dosya karşı programa yüklenmediyse): fişleri serbest kalır, sonraki partide gider. Başarısız parti
 * de kapatılır (fişi yoktur).
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date, reason: string }} input
 */
export async function cancelBatch(hotelId, id, input) {
  const actor = currentActor();
  const fileKey = await writeWithEvents(async (tx, stage) => {
    const batch = await tx.accountingExportBatch.findFirst({ where: { id, hotelId } });
    if (!batch) throw new NotFoundError('Aktarım partisi bulunamadı');
    if (!['READY', 'FAILED'].includes(batch.status)) throw new ConflictError('Hazırlanan parti geri alınamaz; bitmesini bekleyin', 'EXPORT_NOT_READY');
    if (batch.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError();
    const released = await tx.accountingExportItem.deleteMany({ where: { batchId: batch.id } });
    await tx.accountingExportBatch.update({ where: { id: batch.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actor, cancelReason: input.reason, fileKey: null } });
    await recordAudit(tx, { hotelId, entity: 'AccountingExportBatch', entityId: batch.id, action: 'UPDATE', before: { status: batch.status }, after: { status: 'CANCELLED', reason: input.reason, released: released.count } });
    await stage('accounting.export.changed', { hotelId, batchId: batch.id, change: 'CANCELLED' });
    return batch.fileKey;
  });
  if (fileKey) await removeFiles([fileKey]);
  return getBatch(hotelId, id);
}

/** İndirme: hazır partinin dosyası. @param {string} hotelId @param {string} id */
export async function openBatchFile(hotelId, id) {
  const batch = await prisma.accountingExportBatch.findFirst({ where: { id, hotelId }, select: { status: true, fileKey: true, fileName: true, contentType: true } });
  if (!batch?.fileKey || batch.status !== 'READY') throw new NotFoundError('Partinin dosyası yok');
  const file = await openFile(batch.fileKey);
  if (!file) throw new NotFoundError('Partinin dosyası bulunamadı');
  return { ...file, fileName: batch.fileName, contentType: batch.contentType };
}

/**
 * Muhasebe aktörünün gün kapanışı işi (gelir fişinden sonra): otomatik aktarım açıksa o güne kadarki fişlerle parti.
 * @param {string} hotelId @param {string} businessDay
 * @returns {Promise<{ posted?: boolean, skipped?: string, message?: string }>}
 */
export async function exportAfterDay(hotelId, businessDay) {
  const settings = await loadExportSettings(prisma, hotelId);
  if (!settings.autoAfterNightAudit) return { skipped: 'Otomatik muhasebe aktarımı kapalı' };
  const open = await prisma.accountingExportBatch.findFirst({ where: { hotelId, status: { in: [...OPEN_STATUSES] } }, select: { number: true } });
  if (open) return { skipped: `${open.number} hazırlanıyor; bu günün fişleri sonraki partide` };
  const { batch } = await createBatch(hotelId, { requestId: null, cutoff: businessDay }, { trigger: 'AUTO' });
  return batch ? { posted: true, message: `Muhasebe aktarımı ${batch.number} sıraya alındı` } : { skipped: 'Aktarılacak yeni fiş yok' };
}
