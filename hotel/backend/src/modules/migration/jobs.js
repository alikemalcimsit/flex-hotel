import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '../../lib/permissions.js';
import { ConflictError } from '../../lib/errors.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { writeWithEvents } from '../../lib/write.js';
import { enqueueJob } from '../jobs/queue.js';
import { registerJobKind } from '../jobs/registry.js';
import { assertNoActiveChannels } from './cutover.js';
import { runImport } from './import.js';
import { computeReconciliation } from './reconcile.js';
import { assertEditable, assertNoPendingCommit, loadProject, projectView } from './service.js';
import { runValidation } from './validate.js';

/**
 * Göçün uzun işleri (modül 69): prova ve aktarım. Proje durumu işle birlikte ilerler: prova VALIDATING → VALIDATED
 * (başarısız / iptalde DRAFT); aktarım IMPORTING → IMPORTED (mutabakatla; başarısız / iptalde VALIDATED, aktarılanlar
 * kalır ve tekrar çalıştırmada atlanır).
 */

export const VALIDATE_JOB = 'migration.validate';
export const IMPORT_JOB = 'migration.import';

export function registerMigrationJobs() {
  registerJobKind({
    kind: VALIDATE_JOB,
    permission: PERMISSIONS.SETTINGS_MANAGE,
    run: runValidation,
    onFinished: async (tx, _stage, { job, status, result }) => {
      await tx.migrationProject.updateMany({
        where: { id: job.input.projectId, status: 'VALIDATING' },
        data: status === 'SUCCEEDED' ? { status: 'VALIDATED', report: result } : { status: 'DRAFT', report: Prisma.DbNull },
      });
    },
  });
  registerJobKind({
    kind: IMPORT_JOB,
    permission: PERMISSIONS.SETTINGS_MANAGE,
    // Rezervasyon partisi servis çağrılarıyla uzun sürebilir; tur bütçesi geniş.
    turnBudgetMs: 60_000,
    run: runImport,
    onFinished: async (tx, _stage, { job, status }) => {
      const { projectId } = job.input;
      if (status !== 'SUCCEEDED') {
        await tx.migrationProject.updateMany({ where: { id: projectId, status: 'IMPORTING' }, data: { status: 'VALIDATED' } });
        return;
      }
      const reconciliation = await computeReconciliation(job.hotelId, projectId, job.input.cutover);
      await tx.migrationProject.updateMany({ where: { id: projectId, status: 'IMPORTING' }, data: { status: 'IMPORTED', reconciliation } });
    },
  });
}

/**
 * Prova ya da aktarımı başlatır. Prova: taslak / prova bitmiş proje; aktarım: provası bitmiş ve hatasız proje
 * (hatalı satır varsa önce düzeltilip yeniden yüklenir).
 * @param {string} hotelId @param {string} projectId @param {'VALIDATE' | 'IMPORT'} what
 */
export async function startProjectJob(hotelId, projectId, what) {
  const project = await loadProject(hotelId, projectId);
  if (what === 'VALIDATE') {
    assertEditable(project);
    await assertNoPendingCommit(hotelId, projectId);
  }
  if (what === 'IMPORT') {
    if (project.status !== 'VALIDATED') throw new ConflictError('Önce prova yapın', 'MIGRATION_NOT_VALIDATED');
    const errors = Object.values(project.report?.counts ?? {}).reduce((sum, bucket) => sum + (bucket.ERROR ?? 0), 0);
    if (errors > 0) throw new ConflictError(`Provada ${errors} hatalı satır var; düzeltip dosyayı yeniden yükleyin`, 'MIGRATION_HAS_ERRORS');
    await assertNoActiveChannels(hotelId);
  }
  const kind = what === 'VALIDATE' ? VALIDATE_JOB : IMPORT_JOB;
  return writeWithEvents(async (tx, stage, afterCommit) => {
    const locked = await tx.migrationProject.updateMany({
      where: { id: projectId, hotelId, status: project.status },
      data: { status: what === 'VALIDATE' ? 'VALIDATING' : 'IMPORTING' },
    });
    if (locked.count === 0) throw new ConflictError('Proje bu sırada değişti; sayfayı yenileyin', 'STALE');
    // Kesme günü aktarım başlarken sabitlenir (içerideki konaklamaların kalan geceleri ve mutabakat bu güne göre).
    const input = what === 'IMPORT' ? { projectId, cutover: (await getBusinessDate(hotelId)).toISOString().slice(0, 10) } : { projectId };
    const { job } = await enqueueJob(tx, stage, { hotelId, kind, input, dedupeKey: projectId }, afterCommit);
    const updated = await tx.migrationProject.update({ where: { id: projectId }, data: { jobId: job.id } });
    return { project: projectView(updated), jobId: job.id };
  });
}
