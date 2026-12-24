import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { countText } from '../../lib/security.js';
import { supportKeys } from '../../lib/supportAccess.js';

/**
 * Destek nelere baktı: önce bölüm bölüm özet (yöneticinin okuyacağı), altında tek tek istekler (teknik ayrıntı).
 * @param {{ access: { id: string, supportName: string }, onClose: () => void }} props
 */
export function SupportAccessLog({ access, onClose }) {
  const t = useT();
  const query = useInfiniteQuery({
    queryKey: supportKeys.log(access.id),
    queryFn: ({ pageParam }) => api(withQuery(`/security/support-access/${access.id}/log`, { cursor: pageParam })),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const modules = query.data?.pages[0].modules ?? [];
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const nameOf = (entry) => entry.moduleName ?? t('settings.support.log.general');

  return (
    <Modal open size="lg" title={t('settings.support.log.title', { name: access.supportName })} onClose={onClose}>
      {query.isPending ? (
        <Spinner className="py-8" />
      ) : query.isError ? (
        <Alert tone="danger">{query.error.message}</Alert>
      ) : (
        <div className="flex flex-col gap-6">
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {modules.map((entry) => (
              <li key={`${entry.module}:${entry.blocked}`} className="flex items-center justify-between gap-3 border-b border-line py-2.5 text-sm">
                <span className="font-semibold text-ink">{nameOf(entry)}</span>
                <span className="shrink-0 whitespace-nowrap text-right text-xs text-ink-muted">{countText(t, entry.blocked ? 'settings.support.log.blockedCount' : 'settings.support.log.viewCount', entry.count)}</span>
              </li>
            ))}
          </ul>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-ink-soft">{t('settings.support.log.details')}</summary>
            <ol className="mt-3 divide-y divide-line">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-xs">
                  <span className="tabular-nums text-ink-muted">{formatDateTime(item.at)}</span>
                  <span className="min-w-0 flex-1 break-all font-mono text-ink-soft">
                    {item.method} {item.path}
                  </span>
                  {item.blocked && <Badge tone="warning">{t('settings.support.log.blocked')}</Badge>}
                </li>
              ))}
            </ol>
            {query.hasNextPage && (
              <Button variant="outline" size="sm" className="mt-3" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
                {query.isFetchingNextPage ? t('common.loading') : t('settings.support.more')}
              </Button>
            )}
          </details>
        </div>
      )}
    </Modal>
  );
}
