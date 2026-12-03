import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { POS_STATIONS, RECIPE_KINDS } from '@hotelos/hotel-contracts';
import { Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { recipeKeys } from '../../lib/kitchen.js';
import { FOOD_COST_DANGER_PCT, FOOD_COST_WARNING_PCT, allergenText, foodCostTone, leadText, pctText, quantityText, unitText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelContext } from '../../lib/useHotel.js';

const PAGE_SIZE = 25;
/** @param {(key: string) => string} t */
const kindOptions = (t) => [{ value: '', label: t('kitchen.common.any') }, ...RECIPE_KINDS.map((kind) => ({ value: kind, label: t(`kitchen.recipeKind.${kind}`) }))];
/** @param {(key: string) => string} t */
const stationOptions = (t) => [{ value: '', label: t('kitchen.recipes.allStations') }, ...POS_STATIONS.filter((station) => station !== 'NONE').map((station) => ({ value: station, label: t(`pos.station.${station}`) }))];
/** @param {(key: string) => string} t */
const activeOptions = (t) => [
  { value: 'true', label: t('kitchen.common.active') },
  { value: 'false', label: t('kitchen.common.passive') },
  { value: '', label: t('kitchen.common.any') },
];

/**
 * Reçeteler (modül 38'in reçete kısmı — modül 43): maliyet ve kâr marjı tablosu. Porsiyon /
 * birim maliyeti güncel malzeme maliyetinden; menü ürününe bağlı yemekte KDV hariç satış
 * fiyatı ve gıda maliyeti yüzdesi (eşik üstü renkli). Satıra tıklayınca reçete ekranı.
 */
export function RecipesPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const { data: hotel } = useHotelContext();
  const currency = hotel?.currency;
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [kind, setKind] = useState('');
  const [station, setStation] = useState('');
  const [active, setActive] = useState('true');
  const [linked, setLinked] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, kind, station, active, linked]);

  const filters = { search: search || undefined, kind: kind || undefined, station: station || undefined, active: active || undefined, linked: linked ? 'true' : undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: recipeKeys.list(filters), queryFn: () => api(withQuery('/recipes', filters)), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'name',
      header: t('kitchen.recipes.colRecipe'),
      render: (row) => (
        <Link to={`/mutfak/receteler/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">
            {[row.code, row.menuItem ? t('kitchen.recipes.menuLink', { name: row.menuItem.name }) : null].filter(Boolean).join(' · ') || t(`kitchen.recipeKind.${row.kind}`)}
          </span>
        </Link>
      ),
    },
    {
      key: 'kind',
      header: t('kitchen.recipes.colKindStation'),
      render: (row) => (
        <span className="block text-sm">
          <Badge tone={row.kind === 'DISH' ? 'info' : 'violet'}>{t(`kitchen.recipeKind.${row.kind}`)}</Badge>
          <span className="mt-1 block text-xs text-ink-muted">{t(`pos.station.${row.station}`)}</span>
        </span>
      ),
    },
    { key: 'yield', header: t('kitchen.recipes.colYield'), className: 'tabular-nums', render: (row) => <span className="whitespace-nowrap">{quantityText(row.yieldQuantity, row.yieldUnit)}</span> },
    { key: 'lead', header: t('kitchen.recipes.colLead'), render: (row) => <span className="text-xs text-ink-soft">{leadText(row.leadMinutes)}</span> },
    {
      key: 'cost',
      header: t('kitchen.recipes.colCost'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block font-semibold">
            {formatMoney(row.cost.perUnit, currency)} / {unitText(row.yieldUnit)}
          </span>
          {row.cost.missing > 0 && <span className="block text-xs font-semibold text-warning-ink">{t('kitchen.recipes.missingCost', { count: row.cost.missing })}</span>}
        </span>
      ),
    },
    {
      key: 'margin',
      header: t('kitchen.recipes.colMargin'),
      className: 'text-right tabular-nums',
      render: (row) =>
        row.menuItem ? (
          <span className="flex flex-col items-end gap-1">
            <span>{formatMoney(row.menuItem.netPrice, currency)}</span>
            <Badge tone={foodCostTone(row.menuItem.foodCostPct)}>{pctText(row.menuItem.foodCostPct)}</Badge>
          </span>
        ) : (
          <span className="text-xs text-ink-muted">{t('kitchen.recipes.notLinked')}</span>
        ),
    },
    { key: 'allergens', header: t('kitchen.stockItems.colAllergens'), render: (row) => <span className="text-xs text-ink-soft">{allergenText(row.allergens)}</span> },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('kitchen.common.active') : t('kitchen.common.passive')}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          can(PERMISSIONS.RECIPES_MANAGE) && (
            <Button type="button" icon="plus" onClick={() => navigate('/mutfak/receteler/yeni')}>
              {t('kitchen.recipes.new')}
            </Button>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="recipe-search" placeholder={t('kitchen.recipes.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Select label={t('kitchen.recipes.kind')} name="recipe-kind" options={kindOptions(t)} value={kind} onChange={(event) => setKind(event.target.value)} className="w-full sm:w-36" />
        <Select label={t('kitchen.recipes.station')} name="recipe-station" options={stationOptions(t)} value={station} onChange={(event) => setStation(event.target.value)} className="w-full sm:w-48" />
        <Select label={t('kitchen.common.status')} name="recipe-active" options={activeOptions(t)} value={active} onChange={(event) => setActive(event.target.value)} className="w-full sm:w-36" />
        <Checkbox label={t('kitchen.recipes.onlyMenu')} hint={t('kitchen.recipes.onlyMenuHint')} name="recipe-linked" checked={linked} onChange={(event) => setLinked(event.target.checked)} className="pb-1" />
      </Toolbar>
      <p className="text-xs text-ink-muted">
        {t('kitchen.recipes.footnote', { warn: pctText(FOOD_COST_WARNING_PCT), danger: pctText(FOOD_COST_DANGER_PCT) })}
      </p>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || kind || station || linked ? t('kitchen.recipes.emptyFiltered') : t('kitchen.recipes.empty')}
        emptyHint={!search && !kind ? t('kitchen.recipes.emptyHint') : undefined}
      />
    </div>
  );
}
