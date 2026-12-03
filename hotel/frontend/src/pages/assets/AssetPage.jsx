import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import {
  ASSETS_PATH,
  ASSET_DISPOSAL_TONES,
  ASSET_MOVEMENT_ICONS,
  ASSET_STATUS_TONES,
  DEPRECIATION_SOURCE_TONES,
  monthlyShare,
  warrantyTone,
} from '../../lib/assets.js';
import { useAsset, useAssetsLive } from '../../lib/assetQueries.js';
import { formatDate, formatDateTime, formatMoney, formatPercent } from '../../lib/format.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { AssetLabelDialog, AssignAssetDialog, DisposeAssetDialog, ReturnAssetDialog, TransferAssetDialog } from './AssetDialogs.jsx';
import { Field, useAssetAccess } from './AssetFields.jsx';
import { AssetFormDialog } from './AssetFormDialog.jsx';

const DAY_MS = 86_400_000;

/** @param {string} from @param {string} to "YYYY-AA-GG" */
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * Demirbaş kartı (modül 46): kimlik, konum ve zimmet; maliyet, birikmiş amortisman ve net değer; yıl yıl amortisman
 * tablosu (açılış / kaydedilen / plan); ekle-yalnız hareket geçmişi. İşlemler yetkiye ve duruma göre.
 */
export function AssetPage() {
  const t = useT();
  const { assetId } = useParams();
  useAssetsLive();
  const query = useAsset(assetId);
  if (!query.data) return <QueryFallback query={query} errorTitle={t('assets.card.loadFailed')} />;
  return <AssetView asset={query.data} />;
}

/** @param {{ asset: any }} props */
function AssetView({ asset }) {
  const t = useT();
  const access = useAssetAccess();
  const { today } = useHotelToday();
  const [dialog, setDialog] = useState(null);
  const active = asset.status === 'ACTIVE';
  const close = () => setDialog(null);
  const warrantyDays = asset.warrantyUntil ? daysBetween(today, asset.warrantyUntil) : null;
  const currentYear = Number(today.slice(0, 4));
  const thisYear = asset.schedule.find((row) => row.year === currentYear);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to={ASSETS_PATH} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink">
            <Icon name="arrowLeft" className="size-3.5" /> {t('assets.tabs.list')}
          </Link>
          <h1 className="mt-1 text-[1.75rem] font-bold leading-tight text-ink">{asset.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <span className="font-mono font-semibold text-ink">{asset.code}</span>
            <Badge tone={ASSET_STATUS_TONES[asset.status]}>{t(`assets.status.${asset.status}`)}</Badge>
            <span>{asset.category.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {access.manage && active && (
            <>
              <Button type="button" variant="outline" icon="fileText" onClick={() => setDialog('labels')}>
                {t('assets.card.label')}
              </Button>
              <Button type="button" variant="outline" icon="pencil" onClick={() => setDialog('edit')}>
                {t('assets.edit')}
              </Button>
              <Button type="button" variant="outline" icon="arrowRight" onClick={() => setDialog('transfer')}>
                {t('assets.action.transfer')}
              </Button>
              <Button type="button" variant="outline" icon="user" onClick={() => setDialog('assign')}>
                {asset.employee ? t('assets.card.reassign') : t('assets.action.assign')}
              </Button>
              {asset.employee && (
                <Button type="button" variant="outline" icon="rotateCcw" onClick={() => setDialog('return')}>
                  {t('assets.card.return')}
                </Button>
              )}
            </>
          )}
          {access.finance && active && (
            <Button type="button" variant="dangerSoft" icon="trash" onClick={() => setDialog('dispose')}>
              {t('assets.action.dispose')}
            </Button>
          )}
        </div>
      </header>

      {asset.disposal && (
        <Alert tone="warning" title={`${t(`assets.disposalType.${asset.disposal.type}`)} · ${formatDate(asset.disposal.disposedOn)}`}>
          <p>{asset.disposal.reason}</p>
          <p className="mt-1">
            {t('assets.card.disposalBookValue', { amount: formatMoney(asset.disposal.bookValue) })}
            {asset.disposal.type === 'SOLD' &&
              ` · ${t(Number(asset.disposal.gainLoss) >= 0 ? 'assets.card.disposalSoldGain' : 'assets.card.disposalSoldLoss', { price: formatMoney(asset.disposal.price), amount: formatMoney(String(Math.abs(Number(asset.disposal.gainLoss)))) })}`}
            {' · '}
            {asset.disposal.disposedBy}
          </p>
          <Badge tone={ASSET_DISPOSAL_TONES[asset.disposal.type]} className="mt-2">
            {t(`assets.disposalType.${asset.disposal.type}`)}
          </Badge>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={t('assets.card.details')} className="lg:col-span-2">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Field label={t('assets.col.location')}>{asset.location.label}</Field>
            <Field label={t('assets.field.assignee')}>
              {asset.employee ? (
                <>
                  {asset.employee.name} <span className="text-ink-muted">({asset.employee.code})</span>
                  {asset.assignedAt && <span className="block text-xs text-ink-muted">{t('assets.card.assignedSince', { date: formatDate(asset.assignedAt) })}</span>}
                </>
              ) : (
                t('assets.form.noAssignee')
              )}
            </Field>
            <Field label={t('assets.tabs.warranty')}>
              {asset.warrantyUntil ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {formatDate(asset.warrantyUntil)}
                  {active && (
                    <Badge tone={warrantyTone(warrantyDays)} dot={false}>
                      {warrantyDays < 0 ? t('assets.card.warrantyExpired') : t('assets.card.warrantyDaysLeft', { days: warrantyDays })}
                    </Badge>
                  )}
                </span>
              ) : (
                t('common.none')
              )}
            </Field>
            <Field label={t('assets.card.brandModel')}>{[asset.brand, asset.model].filter(Boolean).join(' · ') || '—'}</Field>
            <Field label={t('assets.field.serial')}>{asset.serialNumber}</Field>
            <Field label={t('assets.card.supplierInvoice')}>{[asset.supplierName, asset.invoiceNumber].filter(Boolean).join(' · ') || '—'}</Field>
            {asset.note && (
              <div className="sm:col-span-3">
                <Field label={t('assets.field.note')}>{asset.note}</Field>
              </div>
            )}
          </dl>
        </Card>
        <Card title={t('assets.card.value')}>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-ink-muted">{t('assets.list.purchase')}</dt>
            <dd className="text-right">{formatDate(asset.purchaseDate)}</dd>
            <dt className="text-ink-muted">{t('assets.col.cost')}</dt>
            <dd className="text-right tabular-nums">{formatMoney(asset.cost)}</dd>
            <dt className="text-ink-muted">{t('assets.card.lifeRate')}</dt>
            <dd className="text-right tabular-nums">
              {t('assets.dep.years', { years: asset.usefulLifeYears })} · {formatPercent(asset.ratePct)}
            </dd>
            <dt className="text-ink-muted">{t('assets.field.accumulated')}</dt>
            <dd className="text-right tabular-nums">{formatMoney(asset.accumulated)}</dd>
            <dt className="font-semibold">{t('assets.col.bookValue')}</dt>
            <dd className="text-right text-lg font-bold tabular-nums">{formatMoney(asset.bookValue)}</dd>
            {thisYear && active && (
              <>
                <dt className="text-ink-muted">{t('assets.card.yearShare', { year: currentYear })}</dt>
                <dd className="text-right tabular-nums">
                  {formatMoney(thisYear.amount)}
                  <span className="block text-xs text-ink-muted">{t('assets.card.monthly', { amount: formatMoney(monthlyShare(thisYear.amount)) })}</span>
                </dd>
              </>
            )}
          </dl>
          {asset.lastPostedYear && <p className="mt-3 text-xs text-ink-muted">{t('assets.card.locked', { year: asset.lastPostedYear })}</p>}
        </Card>
      </div>

      <Card title={t('assets.card.schedule')} description={t('assets.card.scheduleHint')}>
        {asset.schedule.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('assets.card.noSchedule')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="px-3 py-2.5">{t('assets.dep.year')}</th>
                  <th className="px-3 py-2.5 text-right">{t('assets.tabs.depreciation')}</th>
                  <th className="px-3 py-2.5 text-right">{t('assets.dep.accumulated')}</th>
                  <th className="px-3 py-2.5 text-right">{t('assets.col.bookValue')}</th>
                  <th className="px-3 py-2.5">{t('assets.col.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {asset.schedule.map((row) => (
                  <tr key={`${row.source}-${row.year}`} className={row.year === currentYear ? 'bg-info-soft/40' : ''}>
                    <td className="px-3 py-2 tabular-nums">{row.source === 'OPENING' ? `≤ ${row.year}` : row.year}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.accumulated)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.bookValue)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={DEPRECIATION_SOURCE_TONES[row.source]} dot={false}>
                        {t(`assets.depSource.${row.source}`)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={t('assets.card.history')}>
        <ol className="flex flex-col gap-3">
          {asset.movements.map((movement) => (
            <li key={movement.id} className="flex gap-3">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-item bg-surface-muted text-ink-muted">
                <Icon name={ASSET_MOVEMENT_ICONS[movement.kind] ?? 'info'} className="size-4" />
              </span>
              <span className="min-w-0 text-sm">
                <span className="block font-semibold">
                  {t(`assets.movementKind.${movement.kind}`)}
                  {(movement.fromLabel || movement.toLabel) && (
                    <span className="font-normal text-ink-soft">
                      {' · '}
                      {movement.fromLabel ?? '—'} → {movement.toLabel ?? '—'}
                    </span>
                  )}
                </span>
                {movement.note && <span className="block text-ink-soft">{movement.note}</span>}
                <span className="block text-xs text-ink-muted">
                  {formatDateTime(movement.occurredAt)} · {movement.actor}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Card>

      {dialog === 'edit' && <AssetFormDialog asset={asset} onClose={close} onDone={close} />}
      {dialog === 'transfer' && <TransferAssetDialog asset={asset} onClose={close} />}
      {dialog === 'assign' && <AssignAssetDialog asset={asset} onClose={close} />}
      {dialog === 'return' && <ReturnAssetDialog asset={asset} onClose={close} />}
      {dialog === 'dispose' && <DisposeAssetDialog asset={asset} onClose={close} />}
      {dialog === 'labels' && <AssetLabelDialog ids={[asset.id]} onClose={close} />}
    </div>
  );
}
