import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ASSET_WARRANTY_STATES, ASSET_WARRANTY_WINDOWS } from '@hotelos/hotel-contracts';
import { Badge, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { assetPath, warrantyTone } from '../../lib/assets.js';
import { useAssetWarranty } from '../../lib/assetQueries.js';
import { formatDate } from '../../lib/format.js';


/**
 * Garantisi bitecekler (modül 46): seçilen pencerede garantisi bitecek kullanımdaki demirbaşlar (en yakın önce) ya da
 * garantisi son bir yılda bitmişler. İlk pencereye giren kart için yetkiliye günde bir zil çalar.
 */
export function AssetWarrantyPage() {
  const t = useT();
  const stateOptions = ASSET_WARRANTY_STATES.map((value) => ({ value, label: t(`assets.warrantyState.${value}`) }));
  const windowOptions = ASSET_WARRANTY_WINDOWS.map((days) => ({ value: String(days), label: t('assets.warranty.withinDays', { days }) }));
  const [state, setState] = useState('EXPIRING');
  const [windowDays, setWindowDays] = useState(String(ASSET_WARRANTY_WINDOWS[0]));
  const expiring = state === 'EXPIRING';
  const query = useAssetWarranty({ state, ...(expiring ? { withinDays: Number(windowDays) } : {}) });

  const columns = [
    {
      key: 'asset',
      header: t('assets.col.asset'),
      render: (row) => (
        <Link to={assetPath(row.id)} className="block">
          <span className="block font-semibold text-ink hover:underline">{row.name}</span>
          <span className="block text-xs text-ink-muted">
            <span className="font-mono">{row.code}</span> · {row.categoryName}
          </span>
        </Link>
      ),
    },
    { key: 'location', header: t('assets.col.location'), render: (row) => <span className="text-xs">{row.locationLabel}</span> },
    { key: 'supplier', header: t('assets.col.supplier'), render: (row) => <span className="text-xs">{row.supplierName ?? '—'}</span> },
    { key: 'until', header: t('assets.col.warrantyUntil'), className: 'whitespace-nowrap', render: (row) => formatDate(row.warrantyUntil) },
    {
      key: 'days',
      header: t('assets.warranty.remaining'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <Badge tone={warrantyTone(row.daysLeft)} dot={false}>
          {row.daysLeft < 0 ? t('assets.warranty.expiredAgo', { days: Math.abs(row.daysLeft) }) : row.daysLeft === 0 ? t('assets.warranty.endsToday') : t('assets.warranty.daysLeft', { days: row.daysLeft })}
        </Badge>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <ChoiceChips label={t('assets.tabs.warranty')} options={stateOptions} value={state} onChange={setState} required />
        {expiring && <Select label={t('assets.warranty.window')} name="warranty-window" className="w-full sm:w-48" value={windowDays} onChange={(event) => setWindowDays(event.target.value)} options={windowOptions} />}
      </div>
      <DataTable
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.isError ? query.error : null}
        onRetry={() => query.refetch()}
        emptyTitle={expiring ? t('assets.warranty.emptyExpiring', { days: windowDays }) : t('assets.warranty.emptyExpired')}
        emptyHint={t('assets.warranty.emptyHint')}
      />
    </div>
  );
}
