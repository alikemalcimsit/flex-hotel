import { currentActor } from '@hotelos/core';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError } from '../../lib/errors.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { writeWithEvents } from '../../lib/write.js';
import { getChannel, setChannelStatus } from '../channel-manager/service.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { cancelProject, loadProject } from './service.js';

/**
 * Kesme günü (modül 69): aktarım sırasında kanal yöneticisi bağlantıları durdurulur. Yarım aktarılmış sistemin müsaitliği
 * kanallara gitmesin, binlerce rezervasyon tek tek kanala basılmasın, eski sistem hâlâ asılken kanaldan gelen rezervasyon
 * araya girmesin. Proje canlıya alınınca, kesme bitirilince ya da proje kapanınca durdurulanlar açılır; açılan Channex
 * bağlantısı **tam senkron** ister (kanal yöneticisinin kuralı), boşlukta biriken değişiklik böylece kanala gider.
 *
 * Aktarım işi senkrondaki kanal varken başlamaz (`assertNoActiveChannels`).
 */

/** Senkrondaki kanal bağlantıları. @param {any} client @param {string} hotelId */
const activeChannels = (client, hotelId) => client.channel.findMany({ where: { hotelId, status: 'ACTIVE', deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 100 });

/** @param {any} project */
export const cutoverView = (project) => ({
  startedAt: project.cutoverStartedAt ?? null,
  startedBy: project.cutoverStartedBy ?? null,
  pausedChannelIds: project.pausedChannelIds ?? [],
});

/**
 * Projenin kesme durumu ve senkrondaki kanallar (ekran).
 * @param {string} hotelId @param {ReturnType<typeof cutoverView>} cutover
 */
export async function cutoverState(hotelId, cutover) {
  const [active, paused] = await Promise.all([
    activeChannels(prisma, hotelId),
    cutover.pausedChannelIds.length ? prisma.channel.findMany({ where: { hotelId, id: { in: cutover.pausedChannelIds } }, select: { id: true, name: true, status: true } }) : [],
  ]);
  return { ...cutover, activeChannels: active, pausedChannels: paused };
}

/**
 * Aktarım senkrondaki kanal varken başlamaz.
 * @param {string} hotelId
 */
export async function assertNoActiveChannels(hotelId) {
  const active = await activeChannels(prisma, hotelId);
  if (active.length > 0) {
    throw new ConflictError(`Senkronda kanal var (${active.map((row) => row.name).join(', ')}): önce "Kesmeyi başlat" ile kanalları durdurun; canlıya alınca açılır ve tam senkronlanır`, 'MIGRATION_CHANNELS_ACTIVE');
  }
}

/**
 * Kesmeyi başlatır: senkrondaki kanallar durdurulur, proje hangilerini durdurduğunu tutar. Bir kanal durdurulamazsa
 * (bu arada değişti) durdurulanlar yine kaydedilir: canlıya geçişte / kesme bitince açılır.
 * @param {string} hotelId @param {string} projectId
 */
export async function startCutover(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  if (['COMMITTED', 'CANCELLED'].includes(project.status)) throw new ConflictError('Proje kapanmış', 'MIGRATION_CLOSED');
  const paused = [];
  let failure = null;
  for (const channel of await activeChannels(prisma, hotelId)) {
    try {
      const card = await getChannel(hotelId, channel.id);
      await setChannelStatus(hotelId, channel.id, { status: 'PAUSED', expectedUpdatedAt: new Date(card.updatedAt) });
      paused.push(channel.id);
    } catch (error) {
      failure = error;
      break;
    }
  }
  const actor = currentActor();
  const updated = await writeWithEvents(async (tx) => {
    const [locked] = await tx.$queryRaw`SELECT "pausedChannelIds", "cutoverStartedAt", "cutoverStartedBy" FROM "MigrationProject" WHERE "id" = ${projectId} AND "hotelId" = ${hotelId} FOR UPDATE`;
    const ids = [...new Set([...locked.pausedChannelIds, ...paused])];
    const row = await tx.migrationProject.update({
      where: { id: projectId },
      data: { pausedChannelIds: ids, cutoverStartedAt: locked.cutoverStartedAt ?? new Date(), cutoverStartedBy: locked.cutoverStartedBy ?? actor },
    });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', before: { pausedChannelIds: locked.pausedChannelIds }, after: { cutover: 'STARTED', pausedChannelIds: ids } });
    return row;
  });
  if (failure) throw failure;
  return { paused: paused.length, cutover: await cutoverState(hotelId, cutoverView(updated)) };
}

/**
 * Projenin durdurduğu kanalları açar (her biri kendi işleminde; açılan Channex bağlantısı tam senkron ister) ve listeyi
 * boşaltır. Açılamayan kanal (bu arada silindi / hazır değil) personel uyarısıyla bildirilir, diğerleri açılır. Elle
 * açılmış ya da silinmiş kanal atlanır.
 * @param {string} hotelId @param {string} projectId @param {string} reason uyarı metni için
 * @returns {Promise<{ resumed: number, failed: Array<{ id: string, message: string }> }>}
 */
export async function resumeProjectChannels(hotelId, projectId, reason) {
  const project = await prisma.migrationProject.findFirst({ where: { id: projectId, hotelId }, select: { pausedChannelIds: true } });
  const ids = project?.pausedChannelIds ?? [];
  let resumed = 0;
  const failed = [];
  for (const channelId of ids) {
    try {
      const card = await getChannel(hotelId, channelId);
      if (card.status !== 'PAUSED') continue;
      await setChannelStatus(hotelId, channelId, { status: 'ACTIVE', expectedUpdatedAt: new Date(card.updatedAt) });
      resumed += 1;
    } catch (error) {
      if (error?.statusCode === 404) continue;
      failed.push({ id: channelId, message: String(error?.message ?? 'Kanal açılamadı').slice(0, 200) });
    }
  }
  await writeWithEvents(async (tx, stage) => {
    await tx.migrationProject.update({ where: { id: projectId }, data: { pausedChannelIds: failed.map((row) => row.id) } });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', before: { pausedChannelIds: ids }, after: { cutover: 'CHANNELS_RESUMED', resumed, failed: failed.map((row) => row.id) } });
    if (failed.length > 0) {
      await raiseStaffAlert(tx, stage, {
        hotelId,
        kind: 'CHANNEL_SYNC',
        severity: 'CRITICAL',
        title: `Geçiş: ${failed.length} kanal bağlantısı yeniden açılamadı`,
        body: `${reason}. Kanal yöneticisinden elle senkrona alın: ${failed.map((row) => row.message).join('; ')}`,
        link: '/kanallar',
        permission: PERMISSIONS.CHANNEL_MANAGER_MANAGE,
        entityType: 'MigrationProject',
        entityId: projectId,
        dedupeKey: `migration-resume:${projectId}`,
      });
    }
  });
  return { resumed, failed };
}

/**
 * Projeyi kapatır; kesmede durdurduğu kanallar açılır (kesme yarıda bırakılmaz).
 * @param {string} hotelId @param {string} projectId
 */
export async function closeProject(hotelId, projectId) {
  const project = await cancelProject(hotelId, projectId);
  if (project.cutover.pausedChannelIds.length === 0) return { ...project, resumedChannels: 0 };
  const result = await resumeProjectChannels(hotelId, projectId, 'Geçiş projesi kapatıldı');
  return { ...project, cutover: { ...project.cutover, pausedChannelIds: result.failed.map((row) => row.id) }, resumedChannels: result.resumed };
}

/**
 * Kesmeyi bitirir (canlıya almadan): durdurulan kanallar açılır. Aktarım sürerken bitirilmez.
 * @param {string} hotelId @param {string} projectId
 */
export async function endCutover(hotelId, projectId) {
  const project = await loadProject(hotelId, projectId);
  if (project.status === 'IMPORTING') throw new ConflictError('Aktarım sürüyor; bitince kesmeyi bitirin', 'MIGRATION_BUSY');
  const result = await resumeProjectChannels(hotelId, projectId, 'Geçiş kesmesi bitirildi');
  const updated = await prisma.migrationProject.update({ where: { id: projectId }, data: result.failed.length ? {} : { cutoverStartedAt: null, cutoverStartedBy: null } });
  return { resumed: result.resumed, failed: result.failed.length, cutover: await cutoverState(hotelId, cutoverView(updated)) };
}
