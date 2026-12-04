import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { migrationProjectCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { MIGRATION_PATH, migrationKeys } from '../../lib/migration.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Durum → rozet tonu. */
export const MIGRATION_STATUS_TONES = Object.freeze({ DRAFT: 'neutral', VALIDATING: 'info', VALIDATED: 'sky', IMPORTING: 'info', IMPORTED: 'warning', COMMITTED: 'success', CANCELLED: 'neutral' });

/**
 * Eski sistemden geçiş (modül 69): projeler ve yeni proje. Proje ekranı dosya → kod eşleştirme → prova → aktarım.
 */
export function MigrationProjectsPage() {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [errors, setErrors] = useState({});
  const projects = useQuery({ queryKey: migrationKeys.projects, queryFn: () => api('/migration/projects') });
  const create = useMutation({
    mutationFn: (body) => apiPost('/migration/projects', body),
    onSuccess: (project) => {
      toastSuccess(t('migration.page.created'));
      queryClient.invalidateQueries({ queryKey: migrationKeys.projects });
      navigate(`${MIGRATION_PATH}/${project.id}`);
    },
    onError: (error) => (error.fields ? setErrors(error.fields) : toastError(error.message)),
  });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(migrationProjectCreateSchema, { name, source: 'GENERIC' });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    create.mutate(checked.data);
  }

  const columns = [
    { key: 'name', header: t('migration.col.name'), render: (row) => <Link to={`${MIGRATION_PATH}/${row.id}`} className="font-semibold text-ink underline">{row.name}</Link> },
    { key: 'status', header: t('migration.col.status'), render: (row) => <Badge tone={MIGRATION_STATUS_TONES[row.status]}>{t(`migration.status.${row.status}`)}</Badge> },
    { key: 'createdAt', header: t('migration.col.createdAt'), render: (row) => formatDateTime(row.createdAt) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('migration.page.title')} description={t('migration.page.description')} />
      <Alert tone="info">{t('migration.page.sourceNote')}</Alert>
      <Card title={t('migration.page.new')}>
        <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input label={t('migration.page.name')} name="migration-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={t('migration.page.namePlaceholder')} error={errors.name} maxLength={120} className="sm:min-w-80" />
          <Button type="submit" icon="plus" disabled={create.isPending}>{t('migration.page.create')}</Button>
        </form>
      </Card>
      <DataTable columns={columns} rows={projects.data?.items ?? []} isLoading={projects.isPending} error={projects.error} onRetry={() => projects.refetch()} emptyTitle={t('migration.page.empty')} emptyHint={t('migration.page.emptyHint')} />
    </div>
  );
}
