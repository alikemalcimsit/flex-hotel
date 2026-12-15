import { currentActor, runWithContext } from '@hotelos/core';
import { MIGRATION_ROW_RETENTION_DAYS } from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError } from '../../lib/errors.js';
import { eventBus } from '../../lib/events.js';
import { writeWithEvents } from '../../lib/write.js';
import { requestApproval } from '../approvals/service.js';
import { resumeProjectChannels } from './cutover.js';
import { computeReconciliation } from './reconcile.js';
import { loadProject, projectView } from './service.js';

/**
 * Göçü canlıya alma (modül 69): aktarılmış ve mutabakatı tutan proje ikinci bir yetkilinin onayına gider
 * (`MIGRATION_COMMIT`, dört göz — isteyen kendi isteğini onaylayamaz). Onaylanınca proje "Canlıda" olur ve kapanır;
 * yüklenen satırlar (kişisel veri) kapanıştan `MIGRATION_ROW_RETENTION_DAYS` gün sonra silinir.
 */

const DAY_MS = 86_400_000;
const APPROVAL_TTL_MS = 7 * DAY_MS;

/** Aktarımın kesme günü (son aktarım işinin girdisi; yoksa mutabakatta kayıtlı olan). @param {any} project */
async function cutoverOf(project) {
  const job = project.jobId ? await prisma.backgroundJob.findUnique({ where: { id: project.jobId }, select: { kind: true, input: true } }) : null;
  return job?.kind === 'migration.import' && job.input?.cutover ? job.input.cutover : project.reconciliation?.cutover;
}

/** Açık canlıya alma onayı. @param {any} client @param {string} hotelId @param {string} projectId */
const pendingCommit = (client, hotelId, projectId) =>
  client.approval.findFirst({ where: { hotelId, type: 'MIGRATION_COMMIT', entityType: 'MigrationProject', entityId: projectId, status: 'PENDING' }, select: { id: true } });

/**
 * Mutabakatı yeniden hesaplar (aktarılamayan satır elle açıldıktan / düzeltildikten sonra).
 * @param {string} hotelId @param {string} projectId
 */
export async function refreshReconciliation(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  if (project.status !== 'IMPORTED') throw new ConflictError('Mutabakat aktarımdan sonra hesaplanır', 'MIGRATION_NOT_IMPORTED');
  const reconciliation = await computeReconciliation(hotelId, projectId, await cutoverOf(project));
  const updated = await prisma.migrationProject.update({ where: { id: projectId }, data: { reconciliation } });
  return { ...projectView(updated), pendingCommitApprovalId: (await pendingCommit(prisma, hotelId, projectId))?.id ?? null };
}

/**
 * Canlıya alma isteği: mutabakat taze hesaplanır, tutmuyorsa istek açılmaz.
 * @param {string} hotelId @param {string} projectId
 */
export async function requestCommit(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  if (project.status !== 'IMPORTED') throw new ConflictError('Önce aktarımı tamamlayın', 'MIGRATION_NOT_IMPORTED');
  const reconciliation = await computeReconciliation(hotelId, projectId, await cutoverOf(project));
  if (!reconciliation.balanced) throw new ConflictError('Mutabakat tutmuyor; farkları giderip mutabakatı yeniden hesaplayın', 'MIGRATION_UNBALANCED');
  const actor = currentActor();
  const hotel = await prisma.hotel.findUnique({ where: { id: hotelId }, select: { currency: true } });
  return writeWithEvents(async (tx, stage) => {
    await tx.$queryRaw`SELECT 1 FROM "MigrationProject" WHERE "id" = ${projectId} FOR UPDATE`;
    const open = await pendingCommit(tx, hotelId, projectId);
    if (open) return { approvalId: open.id, created: false };
    await tx.migrationProject.update({ where: { id: projectId }, data: { reconciliation } });
    const { source } = reconciliation.reservations;
    const { approvalId } = await requestApproval(tx, stage, {
      hotelId,
      type: 'MIGRATION_COMMIT',
      summary: `Eski sistemden geçişi canlıya alma: ${project.name}`.slice(0, 200),
      reason: 'Aktarım tamamlandı, mutabakat tutuyor',
      amount: source.total,
      currency: hotel.currency,
      data: {
        Proje: project.name,
        Rezervasyon: String(source.count),
        'Oda-gece': String(source.nights),
        'Misafir kartı': String(reconciliation.guests.created),
        ...(reconciliation.contracts.source.count ? { Kontrat: String(reconciliation.contracts.source.count) } : {}),
        ...(project.pausedChannelIds.length ? { 'Kanal yöneticisi': `${project.pausedChannelIds.length} bağlantı onayla açılır, tam senkronlanır` } : {}),
        İsteyen: actor,
      },
      entityType: 'MigrationProject',
      entityId: projectId,
      requestedBy: actor,
      expiresInMs: APPROVAL_TTL_MS,
    });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', after: { commitRequested: approvalId } });
    return { approvalId, created: true };
  });
}

/**
 * Onay sonucu. Onaylanırsa proje canlıda (kapanır); reddedilir / süresi dolarsa proje aktarılmış hâlde kalır, yeniden
 * istenebilir. Aynı haber iki kez gelse de bir kez uygulanır.
 * @param {{ hotelId: string, approvalId: string, type: string, decidedBy?: string }} payload @param {{ name: string }} envelope
 */
export async function applyCommitDecision(payload, envelope) {
  if (payload?.type !== 'MIGRATION_COMMIT' || envelope.name !== 'approval.granted') return { handled: payload?.type === 'MIGRATION_COMMIT', applied: false };
  const approval = await prismaUnfiltered.approval.findFirst({ where: { id: payload.approvalId, hotelId: payload.hotelId }, select: { entityId: true } });
  if (!approval?.entityId) return { handled: false };
  const now = new Date();
  const { count } = await prismaUnfiltered.migrationProject.updateMany({
    where: { id: approval.entityId, hotelId: payload.hotelId, status: 'IMPORTED' },
    data: { status: 'COMMITTED', committedBy: payload.decidedBy ?? 'system', committedAt: now, closedAt: now },
  });
  // Kesmede durdurulan kanallar açılır (tam senkron). Haber ikinci kez gelirse kalan kanallar yeniden denenir.
  const project = await prismaUnfiltered.migrationProject.findFirst({ where: { id: approval.entityId, hotelId: payload.hotelId }, select: { status: true, pausedChannelIds: true } });
  if (project?.status === 'COMMITTED' && project.pausedChannelIds.length > 0) {
    await runWithContext({ actor: payload.decidedBy ?? 'system', correlationId: envelope.correlationId, causationId: envelope.id }, () =>
      resumeProjectChannels(payload.hotelId, approval.entityId, 'Geçiş canlıya alındı'),
    );
  }
  return { handled: true, applied: count === 1 };
}

/** @type {Array<() => void>} */
let unsubscribers = [];

export function registerMigrationSubscribers() {
  stopMigrationSubscribers();
  unsubscribers = [eventBus.subscribeMany(['approval.granted', 'approval.denied', 'approval.expired'], 'migration:commit-decision', applyCommitDecision)];
  return stopMigrationSubscribers;
}

export function stopMigrationSubscribers() {
  for (const stop of unsubscribers) stop();
  unsubscribers = [];
}

/**
 * Saklama süresi dolan projelerin yüklenen satırlarını siler (kişisel veri). Proje, eşlemeler ve aktarım kayıtları kalır
 * (hangi kaynak kaydın neye dönüştüğü izlenebilir).
 * @param {Date} [now]
 */
export async function purgeExpiredRows(now = new Date()) {
  const cutoff = new Date(now.getTime() - MIGRATION_ROW_RETENTION_DAYS * DAY_MS);
  const projects = await prismaUnfiltered.migrationProject.findMany({ where: { closedAt: { lt: cutoff }, rows: { some: {} } }, select: { id: true }, take: 50 });
  let deleted = 0;
  for (const project of projects) deleted += (await prismaUnfiltered.migrationRow.deleteMany({ where: { projectId: project.id } })).count;
  return { projects: projects.length, deleted };
}
