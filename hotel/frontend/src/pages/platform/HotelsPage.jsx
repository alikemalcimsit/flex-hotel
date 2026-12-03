import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Card, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate } from '../../lib/format.js';
import { daysLeftView } from '../../lib/licenseView.js';
import { platformApi } from '../../lib/platformApi.js';
import { withQuery } from '../../lib/api.js';
import { LicenseStateBadge } from './LicenseStateBadge.jsx';

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 300;
const STATUS_FILTERS = ['', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED', 'LEGACY'];

/** Son ölçülen kullanım ("120 oda · 14 kullanıcı …"); ölçüm yoksa tire. */
export function UsageSummary({ usage }) {
  const t = useT();
  if (!usage) return <span className="text-ink-muted">—</span>;
  return (
    <span className="text-xs leading-relaxed text-ink-soft">
      {t('platform.usage.rooms')}: {usage.rooms} · {t('platform.usage.activeUsers')}: {usage.activeUsers} · {t('platform.usage.llm')}: {usage.llmCostUsd} · {t('platform.usage.sms')}: {usage.smsCount} · {t('platform.usage.whatsapp')}: {usage.whatsappCount}
    </span>
  );
}

/** Otel listesi (`/platform/oteller`): arama, durum süzgeci, imleç sayfalama. */
export function HotelsPage() {
  const t = useT();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useInfiniteQuery({
    queryKey: ['platform', 'hotels', search, status],
    initialPageParam: '',
    queryFn: ({ pageParam }) => platformApi(withQuery('/platform/hotels', { search, status, cursor: pageParam, limit: PAGE_SIZE })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-7">
      <PageHeader title={t('platform.hotels.title')} description={t('platform.hotels.description')} />

      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <Input
            label={t('platform.hotels.search')}
            type="search"
            value={searchInput}
            placeholder={t('platform.hotels.searchPlaceholder')}
            onChange={(event) => setSearchInput(event.target.value)}
            className="w-full sm:w-80"
          />
          <Select
            label={t('platform.hotels.statusFilter')}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            options={STATUS_FILTERS.map((value) => ({ value, label: value ? t(`platform.hotels.filter.${value}`) : t('platform.hotels.filter.ALL') }))}
            className="w-full sm:w-56"
          />
        </div>
      </Card>

      {query.isPending ? (
        <Spinner className="py-10" />
      ) : query.isError ? (
        <Alert tone="danger" title={t('platform.hotels.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      ) : rows.length === 0 ? (
        <EmptyState title={t('platform.hotels.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-card bg-surface shadow-card">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
              <tr>
                {['hotel', 'package', 'status', 'ends', 'modules', 'usage'].map((column) => (
                  <th key={column} scope="col" className="px-5 py-3.5">{t(`platform.hotels.col.${column}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => {
                const remaining = daysLeftView(row.license);
                return (
                  <tr key={row.hotel.id} className="align-top hover:bg-black/[0.02]">
                    <td className="px-5 py-3.5">
                      <Link to={`/platform/oteller/${row.hotel.id}`} className="font-bold text-ink underline-offset-2 hover:underline">{row.hotel.name}</Link>
                      <span className="block text-xs text-ink-muted">{row.hotel.code}</span>
                    </td>
                    <td className="px-5 py-3.5">{row.license.legacy ? <span className="text-ink-muted">—</span> : row.subscription?.package?.name ?? t('platform.hotels.noPackage')}</td>
                    <td className="px-5 py-3.5"><LicenseStateBadge license={row.license} /></td>
                    <td className="px-5 py-3.5">
                      {row.license.endsAt ? formatDate(row.license.endsAt) : '—'}
                      {remaining && <span className="block text-xs text-ink-muted">{t(remaining.key, remaining.vars)}</span>}
                    </td>
                    <td className="px-5 py-3.5 tabular-nums">{row.effectiveModules.length}</td>
                    <td className="px-5 py-3.5"><UsageSummary usage={row.usage} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {query.hasNextPage && (
            <div className="border-t border-line p-4 text-center">
              <Button variant="outline" size="sm" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
                {query.isFetchingNextPage ? t('common.loading') : t('platform.hotels.loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
