import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MIGRATION_EDITABLE_STATUSES, MIGRATION_ENTITIES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { MIGRATION_PATH, migrationKeys } from '../../lib/migration.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { MigrationCutoverCard } from './MigrationCutoverCard.jsx';
import { MigrationMappingCard } from './MigrationMappingCard.jsx';
import { MIGRATION_STATUS_TONES } from './MigrationProjectsPage.jsx';
import { MigrationRunCard } from './MigrationRunCard.jsx';
import { MigrationUploadCard } from './MigrationUploadCard.jsx';

/**
 * Geçiş projesi (modül 69): dosyalar → kod eşleştirme → prova → aktarım ve mutabakat. Her adım sunucuda saklanır;
 * sayfa kapansa da prova / aktarım arka planda sürer.
 */
export function MigrationProjectPage() {
  const t = useT();
  const { projectId } = useParams();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const project = useQuery({ queryKey: migrationKeys.project(projectId), queryFn: () => api(`/migration/projects/${projectId}`) });
  const close = useMutation({
    mutationFn: () => apiPost(`/migration/projects/${projectId}/cancel`),
    onSuccess: () => {
      toastSuccess(t('migration.page.cancelled'));
      queryClient.invalidateQueries({ queryKey: migrationKeys.all });
    },
    onError: (error) => toastError(error.message),
  });

  if (project.isPending) return <Spinner className="py-16" />;
  if (project.isError) {
    return (
      <Alert tone="danger" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => project.refetch()}>{t('common.retry')}</Button>}>
        {project.error.message}
      </Alert>
    );
  }
  const row = project.data;
  // Canlıya alma onayı beklerken dosya / eşleme değişmez (onaycının gördüğü mutabakat sabit kalır).
  const editable = MIGRATION_EDITABLE_STATUSES.includes(row.status) && !row.pendingCommitApprovalId;
  const closable = !['COMMITTED', 'CANCELLED', 'VALIDATING', 'IMPORTING'].includes(row.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={row.name}
        description={t('migration.page.description')}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={MIGRATION_STATUS_TONES[row.status]}>{t(`migration.status.${row.status}`)}</Badge>
            {closable && <Button variant="ghost" size="sm" onClick={() => close.mutate()} disabled={close.isPending}>{t('migration.page.cancelProject')}</Button>}
          </div>
        }
      />
      <Link to={MIGRATION_PATH} className="w-fit text-sm text-ink-muted underline">← {t('migration.page.back')}</Link>

      <Card title={t('migration.step.files')} description={t('migration.step.filesHint')}>
        <div className="flex flex-col gap-4">
          {MIGRATION_ENTITIES.map((entity) => <MigrationUploadCard key={entity} project={row} entity={entity} editable={editable} />)}
        </div>
      </Card>
      <Card title={t('migration.step.mappings')} description={t('migration.step.mappingsHint')}>
        <MigrationMappingCard projectId={row.id} editable={editable} />
      </Card>
      <Card title={t('migration.step.cutover')} description={t('migration.step.cutoverHint')}>
        <MigrationCutoverCard project={row} />
      </Card>
      <Card title={`${t('migration.step.validate')} · ${t('migration.step.import')}`} description={`${t('migration.step.validateHint')} ${t('migration.step.importHint')}`}>
        <MigrationRunCard project={row} currency={hotel.data?.currency} />
      </Card>
    </div>
  );
}
