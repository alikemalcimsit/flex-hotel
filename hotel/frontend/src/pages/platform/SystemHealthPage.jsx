import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { formatDateTime } from '../../lib/format.js';
import { platformApi } from '../../lib/platformApi.js';

/** Seviye → rozet tonu. */
const LEVEL_TONES = Object.freeze({ OK: 'success', WARN: 'warning', CRITICAL: 'danger', NOT_INSTALLED: 'neutral' });
const REFRESH_MS = 60_000;

/** @param {number | null | undefined} bytes */
function formatSize(bytes) {
  if (bytes == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/**
 * Sistem sağlığı (`/platform/sistem`, modül 70): gecelik yedek, WAL arşivi, aylık geri yükleme tatbikatı, yedek diski.
 * Sunucudaki yedek betiklerinin durum dosyalarından; sorun olursa platform ekibine e-posta da gider.
 */
export function SystemHealthPage() {
  const { t } = useI18n();
  const query = useQuery({ queryKey: ['platform', 'system-health'], queryFn: () => platformApi('/platform/system-health'), refetchInterval: REFRESH_MS });
  const data = query.data;

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('platform.health.title')}
        description={t('platform.health.description')}
        actions={data && <Badge tone={LEVEL_TONES[data.level]}>{t(`platform.health.level.${data.level}`)}</Badge>}
      />
      {query.isPending ? (
        <Spinner className="py-10" />
      ) : query.isError ? (
        <Alert tone="danger" title={t('platform.health.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      ) : data.level === 'NOT_INSTALLED' ? (
        <Alert tone="info" title={t('platform.health.notInstalledTitle')}>{t('platform.health.notInstalled')}</Alert>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {data.checks.map((check) => (
              <HealthCard key={check.key} check={check} state={data.state} />
            ))}
          </div>
          <Alert tone="warning" title={t('platform.health.sameServerTitle')}>{t('platform.health.sameServer')}</Alert>
          <p className="text-xs text-ink-muted">{t('platform.health.checkedAt', { time: formatDateTime(data.checkedAt) })}</p>
        </>
      )}
    </div>
  );
}

/** @param {{ check: { key: string, level: string }, state: any }} props */
function HealthCard({ check, state }) {
  const { t } = useI18n();
  const rows = detailRows(check.key, state, t);
  const failure = (check.key === 'backup' && state.backup?.ok === false && state.backup.error) || (check.key === 'drill' && state.drill?.ok === false && state.drill.error);
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card" aria-labelledby={`health-${check.key}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={`health-${check.key}`} className="font-bold text-ink">{t(`platform.health.check.${check.key}`)}</h2>
        <Badge tone={LEVEL_TONES[check.level]}>{t(`platform.health.level.${check.level}`)}</Badge>
      </div>
      <p className="text-sm text-ink-muted">{t(`platform.health.status.${check.key}.${check.level}`)}</p>
      {failure && <p className="rounded-item bg-danger-soft px-3 py-2 font-mono text-xs text-danger">{failure}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Kartın ayrıntı satırları ([etiket, değer]). */
function detailRows(key, state, t) {
  const field = (name) => t(`platform.health.field.${name}`);
  if (key === 'backup') {
    const backup = state.backup;
    return [
      [field('lastBackup'), formatDateTime(backup?.finishedAt)],
      [field('totalSize'), formatSize(backup?.totalBytes)],
      [field('keptBackups'), backup?.keptBackups ?? '—'],
      [field('retention'), backup?.retentionDays ? t('platform.health.days', { count: backup.retentionDays }) : '—'],
    ];
  }
  if (key === 'wal') {
    const wal = state.wal;
    return [
      [field('archiveMode'), wal ? t(wal.archiveMode === 'on' ? 'platform.health.archiveOn' : 'platform.health.archiveOff') : '—'],
      [field('lastArchived'), formatDateTime(wal?.lastArchivedAt)],
      [field('pending'), wal?.pendingSegments ?? '—'],
      [field('failed'), wal ? `${wal.failedCount} · ${formatDateTime(wal.lastFailedAt)}` : '—'],
    ];
  }
  if (key === 'drill') {
    const drill = state.drill;
    return [
      [field('lastDrill'), formatDateTime(drill?.finishedAt)],
      [field('drillBackup'), drill?.backup ?? '—'],
      [field('recovery'), drill?.recoverySeconds != null ? t('platform.health.seconds', { count: drill.recoverySeconds }) : '—'],
      [field('lag'), drill?.lagSeconds != null ? t('platform.health.seconds', { count: drill.lagSeconds }) : '—'],
    ];
  }
  const disk = state.disk;
  return [
    [field('free'), disk ? `%${Math.round(disk.freeRatio * 100)} · ${formatSize(disk.freeBytes)}` : '—'],
  ];
}
