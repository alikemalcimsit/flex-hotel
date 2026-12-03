import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { platformApi } from '../../lib/platformApi.js';
import { PackageEditor } from './PackageEditor.jsx';

/** Paketler (`/platform/paketler`): liste + oluştur / düzenle. Paket = yalnız modül kümesi (fiyat yok). */
export function PackagesPage() {
  const t = useT();
  const [editing, setEditing] = useState(null);
  const packagesQuery = useQuery({ queryKey: ['platform', 'packages'], queryFn: () => platformApi('/platform/packages') });
  const catalogQuery = useQuery({ queryKey: ['platform', 'catalog'], queryFn: () => platformApi('/platform/catalog'), staleTime: 300_000 });
  const failed = [packagesQuery, catalogQuery].find((query) => query.isError);
  const catalog = catalogQuery.data;
  const optionalCount = catalog ? catalog.modules.filter((module) => !module.core).length : null;

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('platform.packages.title')}
        description={t('platform.packages.description')}
        actions={<Button icon="plus" disabled={!catalog} onClick={() => setEditing({ pkg: null })}>{t('platform.packages.new')}</Button>}
      />
      {failed ? (
        <Alert tone="danger" title={t('platform.packages.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => failed.refetch()}>{t('common.retry')}</Button>}>
          {failed.error.message}
        </Alert>
      ) : packagesQuery.isPending || !catalog ? (
        <Spinner className="py-10" />
      ) : packagesQuery.data.length === 0 ? (
        <EmptyState title={t('platform.packages.empty')} />
      ) : (
        <Card>
          <div className="-m-2 overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  {['name', 'key', 'modules', 'hotels', 'flags'].map((column) => (
                    <th key={column} scope="col" className="px-3 py-3">{t(`platform.packages.col.${column}`)}</th>
                  ))}
                  <th scope="col" className="px-3 py-3"><span className="sr-only">{t('platform.packages.col.actions')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {packagesQuery.data.map((pkg) => (
                  <tr key={pkg.id} className="align-top">
                    <td className="px-3 py-3">
                      <span className="font-bold text-ink">{pkg.name}</span>
                      {pkg.description && <span className="block max-w-md text-xs text-ink-muted">{pkg.description}</span>}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">{pkg.key}</td>
                    <td className="px-3 py-3 tabular-nums">{pkg.allModules ? t('platform.packages.allModules', { count: optionalCount }) : pkg.modules.length}</td>
                    <td className="px-3 py-3 tabular-nums">{pkg.hotelCount ?? 0}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {pkg.allModules && <Badge tone="info" dot={false}>{t('platform.packages.badge.full')}</Badge>}
                        <Badge tone={pkg.isActive ? 'success' : 'neutral'}>{pkg.isActive ? t('platform.packages.active') : t('platform.packages.inactive')}</Badge>
                        {pkg.isPublic && <Badge tone="sky" dot={false}>{t('platform.packages.public')}</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Button variant="outline" size="sm" icon={pkg.allModules ? 'eye' : 'pencil'} onClick={() => setEditing({ pkg })}>
                        {pkg.allModules ? t('platform.packages.view') : t('platform.packages.edit')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {editing && catalog && <PackageEditor key={editing.pkg?.id ?? 'new'} pkg={editing.pkg} catalog={catalog} onClose={() => setEditing(null)} />}
    </div>
  );
}
