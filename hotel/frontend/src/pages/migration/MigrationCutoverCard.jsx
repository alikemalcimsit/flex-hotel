import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { migrationKeys } from '../../lib/migration.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Kesme günü (modül 69): aktarım sırasında kanal yöneticisi bağlantıları durdurulur; canlıya alınca, kesme bitirilince ya
 * da proje kapanınca açılır ve tam senkronlanır. Durdurmak / açmak kanal yöneticisi yetkisi de ister.
 * @param {{ project: any }} props
 */
export function MigrationCutoverCard({ project }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const cutover = project.cutover;
  const closed = ['COMMITTED', 'CANCELLED'].includes(project.status);
  const allowed = can(PERMISSIONS.CHANNEL_MANAGER_MANAGE) && !closed;
  const refresh = () => queryClient.invalidateQueries({ queryKey: migrationKeys.project(project.id) });
  const start = useMutation({
    mutationFn: () => apiPost(`/migration/projects/${project.id}/cutover`),
    onSuccess: (result) => toastSuccess(t('migration.cutover.started', { count: result.paused })),
    onError: (error) => toastError(error.message),
    onSettled: refresh,
  });
  const end = useMutation({
    mutationFn: () => apiPost(`/migration/projects/${project.id}/cutover/end`),
    onSuccess: (result) => (result.failed ? toastError(t('migration.cutover.resumeFailed', { count: result.failed })) : toastSuccess(t('migration.cutover.ended', { count: result.resumed }))),
    onError: (error) => toastError(error.message),
    onSettled: refresh,
  });
  const busy = start.isPending || end.isPending;
  const names = (rows) => rows.map((row) => row.name).join(', ');

  return (
    <div className="flex flex-col gap-3">
      {cutover.activeChannels.length > 0 && (
        <Alert tone="warning" title={t('migration.cutover.activeTitle')}>
          {t('migration.cutover.active', { names: names(cutover.activeChannels) })}
        </Alert>
      )}
      {cutover.pausedChannels.length > 0 && (
        <Alert tone="info" title={t('migration.cutover.pausedTitle')}>
          {t(closed ? 'migration.cutover.pausedClosed' : 'migration.cutover.paused', { names: names(cutover.pausedChannels) })}
        </Alert>
      )}
      {cutover.activeChannels.length === 0 && cutover.pausedChannels.length === 0 && <p className="text-sm text-ink-muted">{t('migration.cutover.none')}</p>}
      {allowed ? (
        <div className="flex flex-wrap gap-2">
          {cutover.activeChannels.length > 0 && (
            <Button icon="lock" onClick={() => start.mutate()} disabled={busy}>{t('migration.cutover.start')}</Button>
          )}
          {cutover.pausedChannels.length > 0 && project.status !== 'IMPORTING' && (
            <Button variant="outline" icon="play" onClick={() => end.mutate()} disabled={busy}>{t('migration.cutover.end')}</Button>
          )}
        </div>
      ) : (
        !closed && cutover.activeChannels.length + cutover.pausedChannels.length > 0 && <p className="text-sm text-ink-muted">{t('migration.cutover.noPermission')}</p>
      )}
    </div>
  );
}
