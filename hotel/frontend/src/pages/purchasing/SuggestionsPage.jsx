import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { STOCK_ITEM_GROUPS } from '@hotelos/hotel-contracts';
import { Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { purchasingKeys } from '../../lib/kitchen.js';
import { quantityText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { NewRequestDialog } from './NewRequestDialog.jsx';

const PAGE_SIZE = 25;

/**
 * Minimum stok önerileri (modül 45): minimum seviyesi tanımlı malzemelerde öneri = minimum −
 * (eldeki + yoldaki siparişler + henüz siparişe dönmemiş elle / stok talepleri); en kritik önce.
 * Seçilenler (sayfalar arası) "minimum stok" kaynaklı talebe döner; miktar talep formunda
 * düzenlenebilir. Minimum seviye Stok → Mevcut ekranında tanımlanır.
 */
export function SuggestionsPage() {
  const t = useT();
  const groupOptions = [{ value: '', label: t('kitchen.stockItems.allGroups') }, ...STOCK_ITEM_GROUPS.map((value) => ({ value, label: t(`kitchen.stockGroup.${value}`) }))];
  const can = useCan();
  const { data: hotel } = useHotelContext();
  const canRequest = can(PERMISSIONS.PURCHASING_REQUEST);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(1);
  /** @type {[Map<string, any>, Function]} */
  const [selected, setSelected] = useState(() => new Map());
  const [requesting, setRequesting] = useState(false);
  useEffect(() => setPage(1), [search, group]);

  const filters = { search: search || undefined, group: group || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: purchasingKeys.suggestions(filters), queryFn: () => api(withQuery('/purchasing/suggestions', filters)), placeholderData: keepPreviousData });

  const toggle = (row) =>
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(row.stockItemId)) next.delete(row.stockItemId);
      else next.set(row.stockItemId, row);
      return next;
    });
  const rows = list.data?.items ?? [];
  const allOnPage = rows.length > 0 && rows.every((row) => selected.has(row.stockItemId));
  const togglePage = () =>
    setSelected((current) => {
      const next = new Map(current);
      for (const row of rows) {
        if (allOnPage) next.delete(row.stockItemId);
        else next.set(row.stockItemId, row);
      }
      return next;
    });

  const columns = [
    ...(canRequest
      ? [
          {
            key: 'pick',
            header: t('purchasing.openLines.pick'),
            render: (row) => <input type="checkbox" className="size-4 accent-ink" aria-label={t('purchasing.openLines.pickItem', { name: row.name })} checked={selected.has(row.stockItemId)} onChange={() => toggle(row)} />,
          },
        ]
      : []),
    {
      key: 'name',
      header: t('kitchen.stockItems.colItem'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, t(`kitchen.stockGroup.${row.group}`)].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    { key: 'onHand', header: t('purchasing.openLines.onHand'), className: 'text-right tabular-nums', render: (row) => quantityText(row.onHand, row.unit) },
    { key: 'min', header: t('stock.levels.min'), className: 'text-right tabular-nums', render: (row) => quantityText(row.minLevel, row.unit) },
    { key: 'onOrder', header: t('stock.levels.onOrder'), className: 'text-right tabular-nums', render: (row) => quantityText(row.onOrder, row.unit) },
    { key: 'requested', header: t('purchasing.suggestions.requested'), className: 'text-right tabular-nums', render: (row) => quantityText(row.requested, row.unit) },
    { key: 'suggested', header: t('purchasing.suggestions.suggested'), className: 'text-right tabular-nums font-semibold', render: (row) => quantityText(row.suggested, row.unit) },
    { key: 'total', header: t('purchasing.openLines.estimated'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.estimatedTotal, hotel?.currency) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canRequest && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={togglePage} disabled={rows.length === 0}>
                {allOnPage ? t('purchasing.openLines.unselectPage') : t('purchasing.openLines.selectPage')}
              </Button>
              <Button type="button" icon="plus" onClick={() => setRequesting(true)} disabled={selected.size === 0}>
                {selected.size ? t('purchasing.suggestions.requestFrom', { count: selected.size }) : t('purchasing.suggestions.request')}
              </Button>
            </div>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="suggestion-search" placeholder={t('stock.manual.itemSearch')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Select label={t('kitchen.stockItems.group')} name="suggestion-group" options={groupOptions} value={group} onChange={(event) => setGroup(event.target.value)} className="w-full sm:w-56" />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={rows}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || group ? t('purchasing.suggestions.emptyFiltered') : t('purchasing.suggestions.empty')}
        emptyHint={search || group ? undefined : t('purchasing.suggestions.emptyHint')}
      />
      <p className="text-xs text-ink-muted">
        {t('purchasing.suggestions.footBefore')} <Link to="/stok" className="font-semibold underline">{t('purchasing.suggestions.footLink')}</Link> {t('purchasing.suggestions.footAfter')}
      </p>
      {requesting && (
        <NewRequestDialog
          source="STOCK"
          initialLines={[...selected.values()].map((row) => ({ stockItemId: row.stockItemId, name: row.name, unit: row.unit, quantity: row.suggested }))}
          onClose={() => setRequesting(false)}
        />
      )}
    </div>
  );
}
