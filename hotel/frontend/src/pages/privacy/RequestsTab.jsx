import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Badge, Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { REQUEST_PARAM, REQUEST_STATUS_TONES, dueBadge, privacyKeys } from '../../lib/privacy.js';
import { CreateRequestDialog } from './CreateRequestDialog.jsx';
import { RequestDialog } from './RequestDialog.jsx';

const VIEWS = ['OPEN', 'CLOSED'];
const SEARCH_DEBOUNCE_MS = 300;

/**
 * KVKK › Başvurular. Zilden (`?basvuru=<id>`) gelen başvuru doğrudan açılır; misafir kartından gelen (`state.guest`)
 * yeni başvuru formunu o misafirle açar.
 */
export function RequestsTab() {
  const t = useT();
  const canManage = useCan()(PERMISSIONS.PRIVACY_MANAGE);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState('OPEN');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(() => (location.state?.guest ? { guest: location.state.guest } : null));
  const openId = params.get(REQUEST_PARAM);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const query = useQuery({
    queryKey: [...privacyKeys.requests, { view, search, page }],
    queryFn: () => api(withQuery('/privacy/requests', { view, search: search || undefined, page })),
    placeholderData: keepPreviousData,
  });
  const summary = query.data?.summary;
  // Yenilenince ya da geri gelince form yeniden açılmasın diye konumdaki misafir de temizlenir.
  const open = (id) => setParams(id ? { [REQUEST_PARAM]: id } : {}, { replace: true, state: null });

  const columns = [
    {
      key: 'person',
      header: t('privacy.requests.col.person'),
      render: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{row.name}</span>
          <span className="font-mono text-xs text-ink-muted">{row.reference}</span>
        </span>
      ),
    },
    { key: 'kind', header: t('privacy.requests.col.kind'), render: (row) => t(`privacy.kind.${row.kind}`) },
    {
      key: 'received',
      header: t('privacy.requests.col.received'),
      render: (row) => (
        <span className="flex flex-col whitespace-nowrap">
          <span>{formatDate(row.receivedOn)}</span>
          <span className="text-xs text-ink-muted">{t(`privacy.channel.${row.channel}`)}</span>
        </span>
      ),
    },
    view === 'OPEN'
      ? {
          key: 'due',
          header: t('privacy.requests.col.due'),
          render: (row) => {
            const due = dueBadge(t, row.daysLeft);
            return (
              <span className="flex flex-col items-start gap-1 whitespace-nowrap">
                <Badge tone={due.tone}>{due.text}</Badge>
                <span className="text-xs text-ink-muted">{formatDate(row.dueOn)}</span>
              </span>
            );
          },
        }
      : {
          key: 'status',
          header: t('privacy.requests.col.status'),
          render: (row) => (
            <span className="flex flex-col items-start gap-1 whitespace-nowrap">
              <Badge tone={REQUEST_STATUS_TONES[row.status]}>{t(`privacy.status.${row.status}`)}</Badge>
              {row.answeredAt && <span className="text-xs text-ink-muted">{formatDate(row.answeredAt)}</span>}
            </span>
          ),
        },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:max-w-3xl">
        <SummaryTile label={t('privacy.requests.open')} value={summary?.open} hint={t('privacy.requests.openHint')} icon="inbox" tone={summary?.open ? 'warning' : 'neutral'} />
        <SummaryTile
          label={t('privacy.requests.overdue')}
          value={summary?.overdue}
          hint={t(summary?.overdue ? 'privacy.requests.overdueHint' : 'privacy.requests.overdueNone')}
          icon="alarm"
          tone={summary?.overdue ? 'danger' : 'neutral'}
        />
      </div>

      <Toolbar
        actions={
          canManage && (
            <Button icon="plus" onClick={() => setCreating({ guest: null })}>
              {t('privacy.requests.new')}
            </Button>
          )
        }
      >
        <ChoiceChips
          label={t('privacy.requests.view')}
          options={VIEWS.map((value) => ({ value, label: t(`privacy.requests.view${value}`) }))}
          value={view}
          onChange={(next) => {
            setView(next);
            setPage(1);
          }}
        />
        <Input label={t('privacy.requests.search')} name="privacy-search" type="search" className="w-full sm:w-72" placeholder={t('privacy.requests.searchPlaceholder')} value={text} onChange={(event) => setText(event.target.value)} />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={query.data?.items}
        meta={query.data?.pagination}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.data ? null : query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t(search ? 'privacy.requests.emptySearch' : view === 'OPEN' ? 'privacy.requests.emptyOpen' : 'privacy.requests.emptyClosed')}
        emptyHint={!search && view === 'OPEN' ? t('privacy.requests.emptyOpenHint') : undefined}
        rowActions={(row) => (
          <Button variant="outline" size="sm" onClick={() => open(row.id)}>
            {t('privacy.requests.openRow')}
          </Button>
        )}
      />

      {creating && canManage && (
        <CreateRequestDialog
          initialGuest={creating.guest}
          onClose={() => {
            setCreating(null);
            if (location.state?.guest) open(null);
          }}
          onCreated={(id) => {
            setCreating(null);
            open(id);
          }}
        />
      )}
      {openId && !creating && <RequestDialog key={openId} requestId={openId} canManage={canManage} onClose={() => open(null)} />}
    </div>
  );
}
