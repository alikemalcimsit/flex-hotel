import { Prisma } from '@prisma/client';
import { currentActor } from '@hotelos/core';
import { MIGRATION_EDITABLE_STATUSES, MIGRATION_ENTITIES, MIGRATION_MAX_ROWS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';

/**
 * Göç projesi (modül 69): proje, satır yükleme, satır listesi. Kod eşlemeleri `mappings.js`, prova `validate.js`, aktarım
 * `import.js`. Dosya tarayıcıda okunur; sunucuya alan anahtarına eşlenmiş ham hücreler parti parti gelir. Satırların
 * yüklenmesi / değişmesi provayı bayatlatır: proje taslağa döner.
 */

const MAX_SOURCE_REF = 60;

/** @param {any} project */
export function projectView(project) {
  return {
    id: project.id,
    name: project.name,
    source: project.source,
    status: project.status,
    report: project.report ?? null,
    reconciliation: project.reconciliation ?? null,
    jobId: project.jobId,
    createdBy: project.createdBy,
    committedBy: project.committedBy,
    committedAt: project.committedAt,
    closedAt: project.closedAt,
    cutover: { startedAt: project.cutoverStartedAt ?? null, startedBy: project.cutoverStartedBy ?? null, pausedChannelIds: project.pausedChannelIds ?? [] },
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

/** @param {string} hotelId @param {string} projectId */
export async function loadProject(hotelId, projectId) {
  const project = await prisma.migrationProject.findFirst({ where: { id: projectId, hotelId } });
  if (!project) throw new NotFoundError('Göç projesi bulunamadı');
  return project;
}

/** Varlık × durum sayıları. @param {string} projectId */
async function rowCounts(projectId) {
  const groups = await prisma.migrationRow.groupBy({ by: ['entity', 'status'], where: { projectId }, _count: { _all: true } });
  const counts = Object.fromEntries(MIGRATION_ENTITIES.map((entity) => [entity, { total: 0, unchecked: 0, OK: 0, SKIP: 0, ERROR: 0, IMPORTED: 0, FAILED: 0 }]));
  for (const group of groups) {
    const bucket = counts[group.entity];
    bucket.total += group._count._all;
    bucket[group.status ?? 'unchecked'] = (bucket[group.status ?? 'unchecked'] ?? 0) + group._count._all;
  }
  return counts;
}

/** @param {string} hotelId */
export async function listProjects(hotelId) {
  const rows = await prisma.migrationProject.findMany({ where: { hotelId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
  return { items: rows.map(projectView) };
}

/** @param {string} hotelId @param {string} projectId */
export async function getProject(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  const [counts, files, pendingCommit] = await Promise.all([
    rowCounts(project.id),
    prisma.migrationRow.groupBy({ by: ['entity', 'fileName'], where: { projectId }, _count: { _all: true } }),
    // Canlıya alma onayı bekliyor mu (modül 69, `commit.js`).
    prisma.approval.findFirst({ where: { hotelId, type: 'MIGRATION_COMMIT', entityType: 'MigrationProject', entityId: projectId, status: 'PENDING' }, select: { id: true } }),
  ]);
  return {
    ...projectView(project),
    counts,
    files: files.map((file) => ({ entity: file.entity, fileName: file.fileName, rows: file._count._all })),
    pendingCommitApprovalId: pendingCommit?.id ?? null,
  };
}

/** @param {string} hotelId @param {{ name: string, source: string }} input */
export async function createProject(hotelId, input) {
  return writeWithEvents(async (tx) => {
    const project = await tx.migrationProject.create({ data: { hotelId, name: input.name, source: input.source, createdBy: currentActor() } });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: project.id, action: 'CREATE', after: { name: input.name, source: input.source } });
    return projectView(project);
  });
}

/** @param {any} project */
export function assertEditable(project) {
  if (!MIGRATION_EDITABLE_STATUSES.includes(project.status)) {
    throw new ConflictError('Proje bu durumda değiştirilemez (prova / aktarım sürüyor ya da bitti)', 'MIGRATION_LOCKED');
  }
}

/**
 * Canlıya alma onayı beklerken dosya / eşleme / prova değişmez: onaylanan mutabakat, onaycının gördüğüyle aynı kalmalı.
 * @param {string} hotelId @param {string} projectId
 */
export async function assertNoPendingCommit(hotelId, projectId) {
  const open = await prisma.approval.findFirst({ where: { hotelId, type: 'MIGRATION_COMMIT', entityType: 'MigrationProject', entityId: projectId, status: 'PENDING' }, select: { id: true } });
  if (open) throw new ConflictError('Canlıya alma onay bekliyor: değişiklik için önce onay isteğini reddettirin ya da süresinin dolmasını bekleyin', 'MIGRATION_COMMIT_PENDING');
}

/**
 * Satır partisi yükler. `replace` ilk partide o varlığın eski satırlarını siler. Satır sırası dosyadaki sıradır (`offset`).
 * @param {string} hotelId @param {string} projectId @param {string} entity
 * @param {{ fileName: string | null, replace: boolean, offset: number, rows: Array<Record<string, unknown>> }} input
 */
export async function uploadRows(hotelId, projectId, entity, input) {
  const project = await loadProject(hotelId, projectId);
  assertEditable(project);
  await assertNoPendingCommit(hotelId, projectId);
  return writeWithEvents(async (tx) => {
    const [locked] = await tx.$queryRaw`SELECT "status"::text AS status FROM "MigrationProject" WHERE "id" = ${projectId} FOR UPDATE`;
    // Kilit altında yeniden: bu arada prova / aktarım başladıysa satırlar değişmez.
    assertEditable(locked);
    if (input.replace) await tx.migrationRow.deleteMany({ where: { projectId, entity } });
    const existing = await tx.migrationRow.count({ where: { projectId, entity } });
    if (existing + input.rows.length > MIGRATION_MAX_ROWS) throw new ValidationError(`Bir veri türünde en fazla ${MIGRATION_MAX_ROWS} satır`);
    const created = await tx.migrationRow.createMany({
      data: input.rows.map((row, index) => ({
        projectId,
        entity,
        rowIndex: input.offset + index,
        sourceRef: String(row.sourceRef ?? '').trim().slice(0, MAX_SOURCE_REF) || null,
        data: row,
        fileName: input.fileName,
      })),
      skipDuplicates: true,
    });
    // Satırlar değişti: önceki prova ve mutabakat geçersiz (kesme günü delta'sında aktarım yeniden yapılır).
    await tx.migrationProject.update({ where: { id: projectId }, data: { status: 'DRAFT', report: Prisma.DbNull, reconciliation: Prisma.DbNull } });
    // Prova sonuçları bir kez (provadan sonraki ilk partide) silinir; taslakta sonraki partiler bütün projeyi taramaz.
    if (locked.status !== 'DRAFT') {
      await tx.migrationRow.updateMany({ where: { projectId, status: { in: ['OK', 'SKIP', 'ERROR'] } }, data: { status: null, errors: Prisma.DbNull, note: null } });
    }
    return { created: created.count, total: existing + created.count };
  });
}

/**
 * Satır listesi (hata raporu ekranı ve Excel çıktısı).
 * @param {string} hotelId @param {string} projectId
 * @param {{ entity: string, status?: string, page: number, pageSize: number }} query
 */
export async function listRows(hotelId, projectId, query) {
  await loadProject(hotelId, projectId);
  const where = { projectId, entity: query.entity, ...(query.status ? { status: query.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.migrationRow.findMany({ where, orderBy: { rowIndex: 'asc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize, select: { rowIndex: true, sourceRef: true, data: true, status: true, errors: true, note: true, targetId: true } }),
    prisma.migrationRow.count({ where }),
  ]);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

/**
 * Projeyi iptal eder (canlıya alınmamışsa). Aktarılmış kayıtlar silinmez: iptal yalnız projeyi kapatır; satırlar
 * saklama süresi sonunda silinir.
 * @param {string} hotelId @param {string} projectId
 */
export async function cancelProject(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  if (['COMMITTED', 'CANCELLED'].includes(project.status)) throw new ConflictError('Proje zaten kapanmış', 'MIGRATION_CLOSED');
  if (['VALIDATING', 'IMPORTING'].includes(project.status)) throw new ConflictError('Önce süren işi iptal edin', 'MIGRATION_BUSY');
  return writeWithEvents(async (tx) => {
    const updated = await tx.migrationProject.update({ where: { id: projectId }, data: { status: 'CANCELLED', closedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', before: { status: project.status }, after: { status: 'CANCELLED' } });
    return projectView(updated);
  });
}
