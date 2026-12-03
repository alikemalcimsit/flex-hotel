import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Input, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { categoryOf, moduleLabel } from '../../lib/licenseView.js';
import { platformApi } from '../../lib/platformApi.js';

/** Modül kataloğu (`/platform/katalog`): salt okunur; kod içinde sürümlü, bu ekrandan değişmez. */
export function CatalogPage() {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState('');
  const query = useQuery({ queryKey: ['platform', 'catalog'], queryFn: () => platformApi('/platform/catalog'), staleTime: 300_000 });
  const modules = query.data?.modules ?? [];
  const byKey = useMemo(() => new Map(modules.map((module) => [module.key, module])), [modules]);
  const needle = filter.trim().toLocaleLowerCase(locale);
  const rows = needle ? modules.filter((module) => [module.key, module.name, module.nameEn, String(module.number)].some((text) => String(text).toLocaleLowerCase(locale).includes(needle))) : modules;

  return (
    <div className="flex flex-col gap-7">
      <PageHeader title={t('platform.catalog.title')} description={t('platform.catalog.description', { version: query.data?.version ?? '—' })} />
      {query.isPending ? (
        <Spinner className="py-10" />
      ) : query.isError ? (
        <Alert tone="danger" title={t('platform.catalog.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      ) : (
        <>
          <Input label={t('platform.catalog.filter')} type="search" value={filter} onChange={(event) => setFilter(event.target.value)} className="w-full sm:w-80" />
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[64rem] text-left text-sm">
              <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  {['number', 'module', 'category', 'type', 'dependsOn', 'surface'].map((column) => (
                    <th key={column} scope="col" className="px-4 py-3.5">{t(`platform.catalog.col.${column}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((module) => (
                  <tr key={module.key} className="align-top">
                    <td className="px-4 py-3 tabular-nums">{module.number}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-ink">{moduleLabel(module, locale)}</span>
                      <span className="block font-mono text-xs text-ink-muted">{module.key}</span>
                      <span className="mt-0.5 block max-w-md text-xs text-ink-muted">{module.description}</span>
                    </td>
                    <td className="px-4 py-3">{t(`license.category.${categoryOf(module.key)}`)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={module.core ? 'info' : 'neutral'} dot={false}>{module.core ? t('platform.catalog.core') : t('platform.catalog.optional')}</Badge>
                        {module.vertical && <Badge tone="violet" dot={false}>{module.vertical}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">{module.dependsOn.length > 0 ? module.dependsOn.map((key) => moduleLabel(byKey.get(key), locale, key)).join(', ') : '—'}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      {t('platform.catalog.surface', { menus: module.navPaths.length, actors: module.actors.length, endpoints: module.routePrefixes.length, permissions: module.permissionGroups.length })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
