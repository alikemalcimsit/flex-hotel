import { readFile, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { assessSystemHealth, walSegmentsBetween } from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';
import { sendPlatformMail } from '../demo/mailer.js';

/**
 * Sistem sağlığı (modül 70): sunucudaki yedek betiklerinin (`scripts/backup/`) durum dosyaları + PostgreSQL'in WAL arşiv
 * durumu + yedek diskinin boş alanı. Kural `contracts/system-health.js`'te. Platform ekranı okur; alarm işi kötüleşince
 * aktif platform kullanıcılarına e-posta atar.
 */

/** Betiklerin yedek kökü (`common.sh` BACKUP_ROOT); durum dosyaları `status/` altında. */
export const BACKUP_ROOT = process.env.BACKUP_ROOT ?? '/var/backups/hotelos';
/** Aynı sorun sürerse hatırlatma aralığı. */
const ALARM_REPEAT_MS = 24 * 60 * 60_000;

async function readStatusFile(path) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return { ok: false, error: `Durum dosyası okunamadı (${error.code ?? error.message})` };
  }
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'Durum dosyası bozuk' };
  }
}

/**
 * @param {string} [root]
 * @returns {Promise<{ installed: false } | { installed: true, backup: object | null, drill: object | null, disk: { freeRatio: number, freeBytes: number } | null }>}
 */
export async function readBackupState(root = BACKUP_ROOT) {
  const statusDir = join(root, 'status');
  try {
    if (!(await stat(statusDir)).isDirectory()) return { installed: false };
  } catch {
    return { installed: false };
  }
  const [backup, drill, disk] = await Promise.all([
    readStatusFile(join(statusDir, 'backup.json')),
    readStatusFile(join(statusDir, 'drill.json')),
    statfs(root).then(
      (fs) => ({ freeRatio: fs.blocks > 0 ? fs.bavail / fs.blocks : 0, freeBytes: fs.bavail * fs.bsize }),
      () => null,
    ),
  ]);
  return { installed: true, backup, drill, disk };
}

/** WAL arşivi: PostgreSQL'in kendi sayacı; bekleyen parça = şu anki WAL dosyası ile son arşivlenen arasındaki fark. */
export async function readWalState() {
  const [row] = await prismaUnfiltered.$queryRaw`
    SELECT current_setting('archive_mode') AS "archiveMode",
           a.archived_count::int AS "archivedCount", a.last_archived_wal AS "lastArchivedWal",
           a.last_archived_time AS "lastArchivedAt", a.failed_count::int AS "failedCount",
           a.last_failed_time AS "lastFailedAt", pg_walfile_name(pg_current_wal_lsn()) AS "currentWal"
    FROM pg_stat_archiver a`;
  return {
    archiveMode: row.archiveMode,
    archivedCount: row.archivedCount,
    failedCount: row.failedCount,
    lastArchivedAt: row.lastArchivedAt?.toISOString() ?? null,
    lastFailedAt: row.lastFailedAt?.toISOString() ?? null,
    pendingSegments: walSegmentsBetween(row.lastArchivedWal, row.currentWal),
  };
}

/** Ekranın ve alarmın okuduğu tam görünüm. */
export async function getSystemHealth(now = new Date()) {
  const backupState = await readBackupState();
  if (!backupState.installed) return { ...assessSystemHealth(backupState, now), checkedAt: now.toISOString(), state: backupState };
  const wal = await readWalState();
  const state = { ...backupState, wal };
  return { ...assessSystemHealth(state, now), checkedAt: now.toISOString(), state };
}

/** Sorunlu kontrollerin anahtar+seviyesi: mesajdaki sayılar değişince yeniden e-posta gitmesin. */
export function alertSignature(health) {
  return health.checks
    .filter((check) => check.level !== 'OK')
    .map((check) => `${check.key}:${check.level}`)
    .sort()
    .join(',');
}

/** Son gönderilen durum (tek süreç; yeniden açılışta bir kez daha bildirmek zararsız). */
let lastAlert = { signature: '', sentAt: 0 };

/** Testler için. */
export function resetHealthAlarm() {
  lastAlert = { signature: '', sentAt: 0 };
}

/**
 * Sorun çıkınca, değişince ya da günde bir sürünce bildirir; düzelince "düzeldi" postası.
 * @param {{ error: Function, info?: Function }} logger
 * @param {{ now?: Date, health?: Awaited<ReturnType<typeof getSystemHealth>> }} [options]
 * @returns {Promise<'SENT' | 'RECOVERED' | 'SKIPPED'>}
 */
export async function runHealthAlarm(logger, { now = new Date(), health } = {}) {
  const current = health ?? (await getSystemHealth(now));
  if (current.level === 'NOT_INSTALLED') return 'SKIPPED';
  const signature = alertSignature(current);
  const changed = signature !== lastAlert.signature;
  const repeat = signature !== '' && now.getTime() - lastAlert.sentAt >= ALARM_REPEAT_MS;
  if (!changed && !repeat) return 'SKIPPED';

  const recovered = signature === '';
  const subject = recovered ? 'HotelOS yedekleri yeniden sağlıklı' : `HotelOS sistem sağlığı: ${current.level === 'CRITICAL' ? 'KRİTİK' : 'uyarı'}`;
  const lines = current.checks.map((check) => `- [${check.level}] ${check.message}`);
  const text = [subject, '', ...lines, '', 'Ayrıntı: platform paneli → Sistem sağlığı. Kurtarma kitabı: docs/FELAKET-KURTARMA.md'].join('\n');
  const users = await prismaUnfiltered.platformUser.findMany({ where: { isActive: true }, select: { email: true } });
  const results = await Promise.all(users.map((user) => sendPlatformMail({ to: user.email, subject, text }, logger)));
  if (results.includes('FAILED') && !results.includes('SENT')) {
    // Bir sonraki turda yeniden denenir.
    logger.error({ health: signature, results }, 'Sistem sağlığı alarmı gönderilemedi');
    return 'SKIPPED';
  }
  lastAlert = { signature, sentAt: now.getTime() };
  return recovered ? 'RECOVERED' : 'SENT';
}
