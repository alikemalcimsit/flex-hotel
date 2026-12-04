import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MARINA_METER_KINDS, MARINA_METER_UNITS, marinaMeterCharge, normalizeDecimalInput } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatReading, formatStamp, marinaKeys, meterKindLabel, newRequestId } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { MarinaSection, MoreButton, Tag } from './MarinaShared.jsx';

/** Sayaç birim fiyatı 4 ondalığa kadar (0,4550): para biçimi 2 ondalığa yuvarlardı. */
const formatUnitPrice = (value) => Number(value).toLocaleString(getIntlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const PAGE_SIZE = 50;

export function MeterSection() {
  const t = useT();
  return (
    <MarinaSection
      to="/marina/sayac"
      title={t('marina.meter.title')}
      description={t('marina.meter.description')}
    />
  );
}

/** `/marina/sayac` → okuma yapabilen tura, diğerleri geçmişe. */
export function MeterIndex() {
  const can = useCan();
  return <Navigate to={can(PERMISSIONS.MARINA_OPERATE) ? '/marina/sayac/tur' : '/marina/sayac/gecmis'} replace />;
}

/** Türkçe sayı metni ("1.234,50") → "1234.50" (geçersizse null). */
function toValue(text) {
  const clean = normalizeDecimalInput(text);
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}

/**
 * Okuma turu: iskele ve sayaç türü seçilir; her yerin son okuması ve yerdeki tekne görünür, yeni değer satıra yazılır
 * ("Kaydet" ya da Enter). Tüketim ve tutar gönderilmeden önce gösterilir; sayaç değiştiyse işaretlenir.
 */
export function MeterRoundTab() {
  const t = useT();
  const kindOptions = MARINA_METER_KINDS.map((value) => ({ value, label: meterKindLabel(value) }));
  const hotel = useHotelContext();
  const piers = useQuery({ queryKey: marinaKeys.piers(), queryFn: () => api('/marina/piers') });
  const [pierId, setPierId] = useState('');
  const [kind, setKind] = useState('ELECTRICITY');
  const activePier = pierId || piers.data?.[0]?.id || '';
  const round = useQuery({
    queryKey: marinaKeys.meterRound({ pierId: activePier, kind }),
    queryFn: () => api(withQuery('/marina/meters/round', { pierId: activePier, kind })),
    enabled: Boolean(activePier),
  });

  if (piers.isPending) return <Spinner label={t('marina.def.piersLoading')} className="py-12" />;
  if (piers.isError) return <Alert tone="danger" title={t('marina.def.piersFailed')} action={<Button size="sm" variant="outline" onClick={() => piers.refetch()}>{t('common.retry')}</Button>}>{piers.error.message}</Alert>;
  if (piers.data.length === 0) {
    return (
      <div className="rounded-card bg-surface p-8 shadow-card">
        <EmptyState icon="anchor" title={t('marina.def.noPiers')} description={t('marina.meter.noPiersHint')} />
      </div>
    );
  }
  const data = round.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label={t('marina.meter.meter')} options={kindOptions} value={kind} onChange={setKind} />
        <div className="flex flex-wrap items-end gap-4">
          {data && (
            <span className="pb-2 text-sm text-ink-muted">
              {t('marina.meter.unitPrice')} {Number(data.unitPrice) > 0 ? `${formatUnitPrice(data.unitPrice)} ${data.currency} / ${data.unit}` : <span className="text-warning-ink">{t('marina.meter.unitPriceMissing')}</span>}
            </span>
          )}
          <Select label={t('marina.contractDialog.pier')} value={activePier} onChange={(event) => setPierId(event.target.value)} options={piers.data.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))} className="w-56" />
        </div>
      </div>
      {round.isPending ? (
        <Spinner label={t('marina.meter.loading')} className="py-12" />
      ) : round.isError ? (
        <Alert tone="danger" title={t('marina.meter.loadFailed')} action={<Button size="sm" variant="outline" onClick={() => round.refetch()}>{t('common.retry')}</Button>}>{round.error.message}</Alert>
      ) : data.items.length === 0 ? (
        <div className="rounded-card bg-surface p-8 shadow-card">
          <EmptyState icon={kind === 'WATER' ? 'droplet' : 'zap'} title={kind === 'WATER' ? t('marina.meter.noWaterBerths') : t('marina.def.noBerths')} />
        </div>
      ) : (
        <div className="overflow-hidden rounded-card bg-surface shadow-card">
          <ul className="divide-y divide-line">
            {data.items.map((row) => (
              <MeterRow key={`${row.berthId}-${kind}`} row={row} kind={kind} unit={data.unit} unitPrice={data.unitPrice} currency={data.currency} timeZone={hotel.data?.timezone} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Turun bir satırı: son okuma, yeni değer, tüketim önizlemesi. */
function MeterRow({ row, kind, unit, unitPrice, currency, timeZone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [value, setValue] = useState('');
  const [replaced, setReplaced] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);
  const [error, setError] = useState('');
  const parsed = toValue(value);
  let preview = null;
  if (parsed) {
    try {
      preview = marinaMeterCharge({ value: parsed, previousValue: row.lastValue, meterReplaced: replaced, unitPrice, kind });
    } catch {
      preview = null;
    }
  }
  const save = useMutation({
    mutationFn: () => apiPost('/marina/meters/readings', { berthId: row.berthId, kind, value: parsed, meterReplaced: replaced, requestId }),
    onSuccess: (reading) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(
        reading.charged
          ? t('marina.meter.charged', { number: row.number, consumption: formatReading(reading.consumption), unit, boat: reading.boatName })
          : t(reading.contractId ? 'marina.meter.saved' : 'marina.meter.savedEmpty', { number: row.number }),
      );
      setValue('');
      setReplaced(false);
      setRequestId(newRequestId());
      setError('');
    },
    onError: (failure) => {
      setError(failure.fields?.value ?? failure.message);
      toastError(failure.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    if (!parsed) {
      setError(t('marina.meter.valueRequired'));
      return;
    }
    if (preview?.problem) {
      setError(preview.problem);
      return;
    }
    save.mutate();
  }
  return (
    <li className="grid gap-3 px-5 py-4 md:grid-cols-[10rem_1fr_auto] md:items-center">
      <div>
        <span className="text-base font-bold text-ink">{row.number}</span>
        <span className="block text-xs text-ink-muted">{row.meterNo ? t('marina.def.meterNos', { numbers: row.meterNo }) : t('marina.meter.noMeterNo')}</span>
      </div>
      <div className="min-w-0 text-sm">
        <span className="font-semibold">{row.boatName ?? <span className="font-normal text-ink-muted">{t('marina.meter.berthEmpty')}</span>}</span>
        <span className="block text-xs text-ink-muted">
          {t('marina.meter.lastReading')} {row.lastValue ? `${formatReading(row.lastValue)} ${unit} · ${formatStamp(row.lastReadAt, timeZone)}` : t('marina.meter.noLastReading')}
        </span>
        {preview && !preview.problem && (
          <span className="block text-xs text-ink">
            {t('marina.meter.consumptionPreview', { consumption: formatReading(preview.consumption), unit })}
            {row.boatName && Number(preview.amount) > 0 && <> · <MoneyText value={preview.amount} currency={currency} /> {t('marina.meter.toFolio')}</>}
          </span>
        )}
        {error && <span className="block text-xs text-danger-ink" role="alert">{error}</span>}
      </div>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
        <Input label={t('marina.meter.newValue', { unit: MARINA_METER_UNITS[kind] })} inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setError(''); }} className="w-40" aria-invalid={Boolean(error)} />
        <Checkbox id={`meter-replaced-${row.berthId}-${kind}`} label={t('marina.meter.replaced')} checked={replaced} onChange={(event) => setReplaced(event.target.checked)} />
        <Button type="submit" size="sm" icon="check" disabled={save.isPending || !value}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
      </form>
    </li>
  );
}

/**
 * Okuma geçmişi: yer, tür ve gün aralığına göre; folyoya yazılan tutar. Sayacın son okuması (yanlış yazıldıysa)
 * marina yönetimince gerekçeyle geri alınır: kalem ters kayıtla düşer.
 */
export function ReadingsTab() {
  const t = useT();
  const kindOptions = MARINA_METER_KINDS.map((value) => ({ value, label: meterKindLabel(value) }));
  const can = useCan();
  const hotel = useHotelContext();
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [voiding, setVoiding] = useState(null);
  const list = useInfiniteQuery({
    queryKey: marinaKeys.readings({ kind, from, to }),
    queryFn: ({ pageParam }) => api(withQuery('/marina/meters/readings', { kind: kind || undefined, from: from || undefined, to: to || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const tz = hotel.data?.timezone;
  const currency = hotel.data?.currency;
  const columns = [
    { key: 'readAt', header: t('marina.meter.time'), render: (row) => <span className="whitespace-nowrap">{formatStamp(row.readAt, tz)}</span> },
    { key: 'berth', header: t('marina.boats.colPlace'), render: (row) => <span className="font-semibold">{row.berth}</span> },
    { key: 'kind', header: t('marina.meter.meter'), render: (row) => meterKindLabel(row.kind) },
    {
      key: 'value',
      header: t('marina.meter.value'),
      className: 'text-right',
      render: (row) => (
        <span className="tabular-nums">
          {formatReading(row.value)}
          <span className="block text-xs text-ink-muted">{row.meterReplaced ? t('marina.meter.replacedLower') : row.previousValue ? t('marina.meter.previous', { value: formatReading(row.previousValue) }) : t('marina.meter.initial')}</span>
        </span>
      ),
    },
    { key: 'consumption', header: t('marina.meter.consumption'), className: 'text-right', render: (row) => <span className="tabular-nums">{formatReading(row.consumption)}</span> },
    {
      key: 'amount',
      header: t('marina.meter.folio'),
      className: 'text-right',
      render: (row) => (row.charged ? <span><MoneyText value={row.amount} currency={currency} /><span className="block text-xs text-ink-muted">{row.boatName}</span></span> : <Tag tone="neutral">{row.contractId ? t('marina.meter.noAmount') : t('marina.meter.berthEmpty')}</Tag>),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label={t('marina.meter.meter')} options={[{ value: '', label: t('common.all') }, ...kindOptions]} value={kind} onChange={setKind} />
        <div className="flex flex-wrap items-end gap-3">
          <Input label={t('marina.contractDialog.start')} type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-44" />
          <Input label={t('marina.boat.expires')} type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-44" />
        </div>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle={t('marina.meter.emptyFilter')}
        rowActions={can(PERMISSIONS.MARINA_MANAGE) ? (row) => <Button size="sm" variant="ghost" icon="rotateCcw" onClick={() => setVoiding(row)} aria-label={t('marina.meter.voidAria', { berth: row.berth })}>{t('marina.meter.void')}</Button> : undefined}
      />
      <MoreButton query={list} />
      {voiding && <VoidReadingDialog reading={voiding} onClose={() => setVoiding(null)} />}
    </div>
  );
}

/** Son okumayı geri alma (gerekçeli). */
function VoidReadingDialog({ reading, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  useEffect(() => setError(''), [reason]);
  const run = useMutation({
    mutationFn: () => apiPost(`/marina/meters/readings/${reading.id}/void`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t(reading.charged ? 'marina.meter.voidedCharged' : 'marina.meter.voided', { berth: reading.berth }));
      onClose();
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('marina.meter.voidTitle', { berth: reading.berth, kind: meterKindLabel(reading.kind) })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" icon="rotateCcw" disabled={run.isPending || reason.trim().length < 3} onClick={() => run.mutate()}>{run.isPending ? t('marina.meter.voiding') : t('marina.meter.void')}</Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-muted">
        {reading.charged ? t('marina.meter.voidHintCharged') : t('marina.meter.voidHint')}
      </p>
      <Input label={t('marina.meter.reason')} value={reason} onChange={(event) => setReason(event.target.value)} error={error || undefined} placeholder={t('marina.meter.reasonPlaceholder')} required />
    </Modal>
  );
}
