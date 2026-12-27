import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { HOUSE_ACCOUNT_KINDS, HOUSE_ACCOUNT_VIEWS } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { balanceTone, folioKeys } from '../../lib/folios.js';
import { formatMoney } from '../../lib/format.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { FOLIOS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { HouseAccountDialog } from './HouseAccountDialog.jsx';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const OFFLINE_REFRESH_MS = 60_000;
/** Bakiyeler otelin her folyo haberinde değişir; yoğun saatte seyreltilir. */
const LIVE_MIN_INTERVAL_MS = 2000;

/**
 * Müşteri hesapları (paket B): otelde kalmayan ama harcaması olanlar (spa'ya gelen komşu, düzenli yemek yiyen firma)
 * ve grupların ana hesapları. Restoran ve spa bu hesaplara yazabilir; tahsilat ve fatura folyo ekranındaki gibidir.
 */
export function HouseAccountsPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currency = useHotelContext().data?.currency ?? '';
  const [params, setParams] = useSearchParams();
  const view = HOUSE_ACCOUNT_VIEWS.includes(params.get('gorunum')) ? params.get('gorunum') : 'ACTIVE';
  const kind = HOUSE_ACCOUNT_KINDS.includes(params.get('tur')) ? params.get('tur') : '';
  const page = Math.max(1, Number.parseInt(params.get('sayfa') ?? '1', 10) || 1);
  const search = params.get('q') ?? '';
  const [searchText, setSearchText] = useState(search);
  const [creating, setCreating] = useState(false);
  const update = (changes) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('sayfa');
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, String(value));
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  useEffect(() => {
    if (searchText.trim() === search) return undefined;
    const timer = setTimeout(() => update({ q: searchText.trim() }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  const { isLive } = useLiveChannel(FOLIOS_CHANNEL, { queryKeys: [['folios', 'accounts']], minIntervalMs: LIVE_MIN_INTERVAL_MS });
  const filters = { view, kind, search, page };
  const query = useQuery({
    queryKey: folioKeys.accounts(filters),
    queryFn: () => api(withQuery('/house-accounts', { view, kind: kind || undefined, search: search || undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });

  const columns = [
    {
      key: 'name',
      header: t('houseAccount.list.account'),
      render: (row) => (
        <span className="flex flex-col">
          <Link to={`/musteri-hesaplari/${row.id}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">{row.name}</Link>
          <span className="font-mono text-xs text-ink-muted">{row.code}</span>
        </span>
      ),
    },
    { key: 'kind', header: t('houseAccount.field.kind'), render: (row) => <Badge tone={row.kind === 'GROUP' ? 'violet' : 'neutral'} dot={false}>{t(`houseAccount.kind.${row.kind}`)}</Badge> },
    { key: 'contact', header: t('houseAccount.list.contact'), render: (row) => <span className="text-xs text-ink-soft">{[row.phone, row.email].filter(Boolean).join(' · ') || '—'}</span> },
    { key: 'openFolios', header: t('houseAccount.list.openFolios'), className: 'text-right tabular-nums', render: (row) => row.openFolios },
    {
      key: 'balance',
      header: t('folio.list.balance'),
      className: 'text-right',
      render: (row) => <Badge tone={balanceTone(row.balance)}><span className="tabular-nums">{formatMoney(row.balance, currency)}</span></Badge>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('houseAccount.list.title')}
        description={t('houseAccount.list.description')}
        actions={can(PERMISSIONS.FOLIO_POST) && <Button icon="plus" onClick={() => setCreating(true)}>{t('houseAccount.list.create')}</Button>}
      />
      <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('folio.list.view')}>
          {HOUSE_ACCOUNT_VIEWS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => update({ gorunum: value === 'ACTIVE' ? '' : value })}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${view === value ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-soft hover:border-ink'}`}
            >
              {t(`houseAccount.view.${value}`)}
            </button>
          ))}
        </div>
        <Select
          compact
          label={t('houseAccount.field.kind')}
          value={kind}
          onChange={(event) => update({ tur: event.target.value })}
          options={[{ value: '', label: t('houseAccount.list.allKinds') }, ...HOUSE_ACCOUNT_KINDS.map((value) => ({ value, label: t(`houseAccount.kind.${value}`) }))]}
        />
        <Input label={t('folio.list.search')} name="q" type="search" placeholder={t('houseAccount.list.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:ml-auto sm:w-72" />
      </div>
      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        onPageChange={(next) => update({ sayfa: next > 1 ? next : '' })}
        emptyTitle={search || kind ? t('houseAccount.list.noMatch') : t(`houseAccount.list.empty.${view}`)}
        emptyHint={search || kind ? undefined : t('houseAccount.list.emptyHint')}
      />
      {creating && (
        <HouseAccountDialog
          onClose={() => setCreating(false)}
          onSaved={(account) => {
            queryClient.invalidateQueries({ queryKey: folioKeys.all });
            navigate(`/musteri-hesaplari/${account.id}`);
          }}
        />
      )}
    </div>
  );
}
