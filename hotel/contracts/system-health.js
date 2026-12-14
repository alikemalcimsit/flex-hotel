/**
 * Sistem sağlığı (modül 70): yedek düzeninin durumu — gecelik tam yedek, WAL arşivi, geri yükleme tatbikatı, disk.
 * Sunucudaki betikler (`scripts/backup/`) durum dosyası yazar, uygulama PostgreSQL'den arşiv durumunu okur; bu dosyadaki
 * saf kural seviyeyi belirler. Platform ekranı gösterir, kötüye giderse platform kullanıcılarına e-posta gider.
 */

export const SYSTEM_HEALTH_LEVELS = Object.freeze(['OK', 'WARN', 'CRITICAL', 'NOT_INSTALLED']);
const RANK = Object.freeze({ OK: 0, WARN: 1, CRITICAL: 2 });

/** Gecelik yedeğin en fazla yaşı (saat): 24 + zamanlayıcı kayması ve süre payı. */
export const BACKUP_MAX_AGE_HOURS = 26;
/** Bekleyen WAL parçası varken son arşivden bu kadar dakika geçtiyse arşiv geride (archive_timeout 15 dk). */
export const WAL_STALE_MINUTES = 20;
/** Tatbikat ayda bir: 35 günden eskiyse uyarı. */
export const DRILL_MAX_AGE_DAYS = 35;
export const DISK_WARN_RATIO = 0.15;
export const DISK_CRITICAL_RATIO = 0.05;

const HOUR = 3600_000;
const ageMs = (iso, now) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);

/**
 * İki WAL dosya adı arasındaki parça sayısı (16 MB segment; ad = zaman çizelgesi 8 + log 8 + segment 8 onaltılık).
 * @param {string | null} from @param {string | null} to
 */
export function walSegmentsBetween(from, to) {
  if (!from || !to) return null;
  const position = (name) => BigInt(`0x${name.slice(8, 16)}`) * 256n + BigInt(`0x${name.slice(16, 24)}`);
  return Number(position(to) - position(from));
}

/**
 * @typedef {{ key: 'backup' | 'wal' | 'drill' | 'disk', level: 'OK' | 'WARN' | 'CRITICAL', message: string }} HealthCheck
 * @param {{
 *   installed: boolean,
 *   backup?: { ok: boolean, finishedAt?: string, error?: string } | null,
 *   drill?: { ok: boolean, finishedAt?: string, error?: string, recoverySeconds?: number, lagSeconds?: number } | null,
 *   wal?: { archiveMode: string, lastArchivedAt: string | null, lastFailedAt: string | null, pendingSegments: number | null } | null,
 *   disk?: { freeRatio: number } | null,
 * }} state
 * @param {Date} now
 * @returns {{ level: string, checks: HealthCheck[] }}
 */
export function assessSystemHealth(state, now) {
  if (!state.installed) return { level: 'NOT_INSTALLED', checks: [] };
  /** @type {HealthCheck[]} */
  const checks = [backupCheck(state.backup, now), walCheck(state.wal, now), drillCheck(state.drill, now), diskCheck(state.disk)];
  const worst = checks.reduce((level, check) => (RANK[check.level] > RANK[level] ? check.level : level), 'OK');
  return { level: worst, checks };
}

/** @returns {HealthCheck} */
function backupCheck(backup, now) {
  if (!backup) return { key: 'backup', level: 'CRITICAL', message: 'Henüz tam yedek alınmadı' };
  if (!backup.ok) return { key: 'backup', level: 'CRITICAL', message: `Son gecelik yedek başarısız: ${backup.error ?? 'sebep yok'}` };
  if (ageMs(backup.finishedAt, now) > BACKUP_MAX_AGE_HOURS * HOUR) return { key: 'backup', level: 'CRITICAL', message: `Son başarılı yedek ${BACKUP_MAX_AGE_HOURS} saatten eski` };
  return { key: 'backup', level: 'OK', message: 'Gecelik yedek alındı' };
}

/** @returns {HealthCheck} */
function walCheck(wal, now) {
  if (!wal || wal.archiveMode !== 'on') return { key: 'wal', level: 'CRITICAL', message: 'WAL arşivi kapalı: tam yedekten sonraki değişiklikler korunmuyor' };
  if (wal.lastFailedAt && ageMs(wal.lastFailedAt, now) < ageMs(wal.lastArchivedAt, now)) return { key: 'wal', level: 'CRITICAL', message: 'WAL arşivleme başarısız oluyor' };
  // Yazma yoksa arşivlenecek parça da yoktur: boştaki sunucu alarm değil.
  if ((wal.pendingSegments ?? 0) > 1 && ageMs(wal.lastArchivedAt, now) > WAL_STALE_MINUTES * 60_000) return { key: 'wal', level: 'WARN', message: `WAL arşivi geride (${wal.pendingSegments} parça bekliyor)` };
  return { key: 'wal', level: 'OK', message: 'WAL arşivi güncel' };
}

/** @returns {HealthCheck} */
function drillCheck(drill, now) {
  if (!drill) return { key: 'drill', level: 'WARN', message: 'Henüz geri yükleme tatbikatı yapılmadı' };
  if (!drill.ok) return { key: 'drill', level: 'CRITICAL', message: `Son geri yükleme tatbikatı başarısız: ${drill.error ?? 'sebep yok'}` };
  if (ageMs(drill.finishedAt, now) > DRILL_MAX_AGE_DAYS * 24 * HOUR) return { key: 'drill', level: 'WARN', message: `Son tatbikat ${DRILL_MAX_AGE_DAYS} günden eski` };
  return { key: 'drill', level: 'OK', message: 'Son tatbikat başarılı' };
}

/** @returns {HealthCheck} */
function diskCheck(disk) {
  if (!disk) return { key: 'disk', level: 'WARN', message: 'Disk alanı okunamadı' };
  const percent = Math.round(disk.freeRatio * 100);
  if (disk.freeRatio < DISK_CRITICAL_RATIO) return { key: 'disk', level: 'CRITICAL', message: `Yedek diskinde yer kalmadı (%${percent} boş)` };
  if (disk.freeRatio < DISK_WARN_RATIO) return { key: 'disk', level: 'WARN', message: `Yedek diskinde yer azalıyor (%${percent} boş)` };
  return { key: 'disk', level: 'OK', message: `Yedek diskinde %${percent} boş` };
}
