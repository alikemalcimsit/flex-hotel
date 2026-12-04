import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APARTMENT_METER_KINDS, apartmentMeterCharge, apartmentMeterReadingSchema, normalizeDecimalInput } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { apartmentKeys, formatDay, formatReading, formatUnitPrice, meterKindLabel, meterUnit, newRequestId } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ApartmentGuard, Tag } from './ApartmentShared.jsx';

/** Sayaç türü seçenekleri (etkin dilde; çizimde çağrılır). */
const kindOptions = () => APARTMENT_METER_KINDS.map((value) => ({ value, label: meterKindLabel(value) }));

/** Türkçe sayı metni ("1.234,50") → "1234.50" (geçersizse null). */
function toValue(text) {
  const clean = normalizeDecimalInput(text);
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}

/**
 * Sayaçlar (modül 64): daire daire elektrik / su / doğalgaz / ısınma okuması. Tüketim önceki okumadan × birim fiyat (Apart
 * ayarı) → okuma günü dairede oturan kiracının folyosuna; boş dairede okuma başlangıç değeri olur. Son okuma apart
 * yönetimince gerekçeyle geri alınır.
 */
export function MetersPage() {
  const t = useT();
  const can = useCan();
  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('apartment.meters.title')}
          description={t('apartment.meters.description')}
        />
        {can(PERMISSIONS.APARTMENT_LEASE) && <ReadingForm />}
        <ReadingsList />
      </div>
    </ApartmentGuard>
  );
}

/** Okuma formu: daire, tür, değer, okuma günü, sayaç değişti; önceki okuma ve tutar önizlemesi. */
function ReadingForm() {
  const t = useT();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const today = hotel.data?.today ?? '';
  const currency = hotel.data?.currency;
  const [unitId, setUnitId] = useState('');
  const [kind, setKind] = useState('ELECTRICITY');
  const [value, setValue] = useState('');
  const [readOnInput, setReadOn] = useState('');
  const readOn = readOnInput || today;
  const [replaced, setReplaced] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);
  const [errors, setErrors] = useState({});

  const units = useQuery({ queryKey: apartmentKeys.units({}), queryFn: () => api('/apartment/units') });
  const settings = useQuery({ queryKey: apartmentKeys.settings(), queryFn: () => api('/apartment/settings') });
  const last = useQuery({
    queryKey: apartmentKeys.readings({ unitId, kind }),
    queryFn: () => api(withQuery('/apartment/meters/readings', { unitId, kind })),
    enabled: Boolean(unitId),
  });
  const unit = units.data?.find((row) => row.id === unitId) ?? null;
  const previous = last.data?.[0] ?? null;
  const unitPrice = settings.data?.meterPrices?.[kind];
  const parsed = toValue(value);
  const preview = parsed && unitPrice && last.data ? apartmentMeterCharge({ value: parsed, previousValue: previous?.value ?? null, meterReplaced: replaced, unitPrice, kind }) : null;
  const meterNo = unit?.unit?.meterNumbers?.[kind];

  const save = useMutation({
    mutationFn: (body) => apiPost('/apartment/meters/readings', body),
    onSuccess: (reading) => {
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      toastSuccess(reading.folioItemId ? t('apartment.meters.postedToFolio', { unit: reading.unit, consumption: formatReading(reading.consumption), unitLabel: meterUnit(reading.kind) }) : t(reading.reservationId ? 'apartment.meters.saved' : 'apartment.meters.savedVacant', { unit: reading.unit }));
      setValue('');
      setReplaced(false);
      setRequestId(newRequestId());
      setErrors({});
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = { requestId, unitId, kind, value: parsed ?? value, meterReplaced: replaced, readOn: readOn || null };
    const checked = validateWith(apartmentMeterReadingSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    if (preview?.problem) {
      setErrors({ value: preview.problem });
      return;
    }
    save.mutate(checked.data);
  }

  const occupant = unit?.current?.tenant;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card">
      <h2 className="text-sm font-bold text-ink">{t('apartment.meters.formTitle')}</h2>
      <div className="grid gap-4 md:grid-cols-5">
        <Select
          label={t('apartment.meters.unit')}
          value={unitId}
          onChange={(event) => { setUnitId(event.target.value); setErrors({}); }}
          options={[{ value: '', label: units.isPending ? t('apartment.meters.loading') : t('apartment.meters.choose') }, ...(units.data ?? []).map((row) => ({ value: row.id, label: `${row.number}${row.current ? ` · ${row.current.tenant}` : t('apartment.meters.vacantSuffix')}` }))]}
          error={errors.unitId}
        />
        <Select label={t('apartment.meters.meter')} value={kind} onChange={(event) => { setKind(event.target.value); setErrors({}); }} options={kindOptions()} error={errors.kind} />
        <Input label={t('apartment.meters.newValue', { unit: meterUnit(kind) })} inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setErrors((current) => ({ ...current, value: undefined })); }} error={errors.value} placeholder="15234,5" />
        <Input label={t('apartment.meters.readOn')} type="date" value={readOn} max={today || undefined} onChange={(event) => setReadOn(event.target.value)} error={errors.readOn} />
        <div className="flex items-end gap-3 pb-1">
          <Checkbox id="apartment-meter-replaced" label={t('apartment.meters.replaced')} checked={replaced} onChange={(event) => setReplaced(event.target.checked)} />
        </div>
      </div>
      {unitId && (
        <div className="flex flex-col gap-1 text-sm text-ink-muted">
          <span>
            {meterNo ? t('apartment.meters.meterNo', { number: meterNo }) : t('apartment.meters.noMeterNo')}
            {t('apartment.meters.lastReading', { value: last.isPending ? t('apartment.meters.lastLoading') : previous ? `${formatReading(previous.value)} ${meterUnit(kind)} · ${formatDay(previous.readOn)}` : t('apartment.meters.lastNone') })}
            {unitPrice && t('apartment.meters.unitPrice', { price: formatUnitPrice(unitPrice), currency: currency ?? '', unit: meterUnit(kind) })}
          </span>
          <span>{readOn && today && readOn < today ? t('apartment.meters.pastDay', { date: formatDay(readOn) }) : occupant ? t('apartment.meters.occupant', { tenant: occupant }) : t('apartment.meters.vacant')}</span>
          {preview && !preview.problem && (
            <span className="font-semibold text-ink">
              {t('apartment.meters.consumption', { value: formatReading(preview.consumption), unit: meterUnit(kind) })}
              {occupant && Number(preview.amount) > 0 && <> · <MoneyText value={preview.amount} currency={currency} /> {t('apartment.meters.toFolio')}</>}
            </span>
          )}
          {preview?.problem && <span className="text-danger-ink" role="alert">{preview.problem}</span>}
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" icon="check" disabled={save.isPending || !unitId || !value}>{save.isPending ? t('common.saving') : t('apartment.meters.submit')}</Button>
      </div>
    </form>
  );
}

/** Okumalar: daire ve tür süzgeci; her sayacın son okuması yönetimce geri alınabilir. */
function ReadingsList() {
  const t = useT();
  const can = useCan();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const [unitId, setUnitId] = useState('');
  const [kind, setKind] = useState('');
  const [undoing, setUndoing] = useState(null);
  const units = useQuery({ queryKey: apartmentKeys.units({}), queryFn: () => api('/apartment/units') });
  const list = useQuery({
    queryKey: apartmentKeys.readings({ unitId, kind, list: true }),
    queryFn: () => api(withQuery('/apartment/meters/readings', { unitId: unitId || undefined, kind: kind || undefined })),
    placeholderData: (previous) => previous,
  });
  const rows = list.data ?? [];
  // Liste en yeni önce: daire + türün ilk satırı o sayacın son okumasıdır (yalnız o geri alınır).
  const latestIds = new Set();
  const seen = new Set();
  for (const row of rows) {
    const key = `${row.roomId}:${row.kind}`;
    if (!seen.has(key)) latestIds.add(row.id);
    seen.add(key);
  }

  const columns = [
    { key: 'readOn', header: t('apartment.meters.colDay'), render: (row) => <span className="whitespace-nowrap">{formatDay(row.readOn)}</span> },
    { key: 'unit', header: t('apartment.meters.colUnit'), render: (row) => <span className="font-semibold">{row.unit}</span> },
    { key: 'kind', header: t('apartment.meters.colMeter'), render: (row) => meterKindLabel(row.kind) },
    {
      key: 'value',
      header: t('apartment.meters.colValue'),
      className: 'text-right',
      render: (row) => (
        <span className="tabular-nums">
          {formatReading(row.value)}
          <span className="block text-xs text-ink-muted">{row.meterReplaced ? t('apartment.meters.wasReplaced') : row.previousValue ? t('apartment.meters.previous', { value: formatReading(row.previousValue) }) : t('apartment.meters.initial')}</span>
        </span>
      ),
    },
    { key: 'consumption', header: t('apartment.meters.colConsumption'), className: 'text-right', render: (row) => <span className="tabular-nums">{formatReading(row.consumption)} {meterUnit(row.kind)}</span> },
    {
      key: 'amount',
      header: t('apartment.meters.colFolio'),
      className: 'text-right',
      render: (row) => (row.folioItemId ? <MoneyText value={row.amount} currency={currency} /> : <Tag tone="neutral">{row.reservationId ? t('apartment.meters.noAmount') : t('apartment.meters.unitVacant')}</Tag>),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label={t('apartment.meters.meter')} options={[{ value: '', label: t('apartment.meters.all') }, ...kindOptions()]} value={kind} onChange={setKind} />
        <Select label={t('apartment.meters.unit')} value={unitId} onChange={(event) => setUnitId(event.target.value)} options={[{ value: '', label: t('apartment.meters.allUnits') }, ...(units.data ?? []).map((row) => ({ value: row.id, label: row.number }))]} className="lg:w-56" />
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle={t('apartment.meters.empty')}
        emptyHint={t('apartment.meters.emptyHint')}
        rowActions={
          can(PERMISSIONS.APARTMENT_MANAGE)
            ? (row) => (latestIds.has(row.id) ? <Button size="sm" variant="ghost" icon="rotateCcw" onClick={() => setUndoing(row)} aria-label={t('apartment.meters.undoAria', { unit: row.unit, kind: meterKindLabel(row.kind) })}>{t('apartment.meters.undo')}</Button> : null)
            : undefined
        }
      />
      {undoing && <UndoReadingDialog reading={undoing} onClose={() => setUndoing(null)} />}
    </div>
  );
}

/** Son okumayı geri alma (gerekçeli). @param {{ reading: any, onClose: () => void }} props */
function UndoReadingDialog({ reading, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const run = useMutation({
    mutationFn: () => apiPost(`/apartment/meters/readings/${reading.id}/undo`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      toastSuccess(t(reading.folioItemId ? 'apartment.meters.undoneWithFolio' : 'apartment.meters.undone', { unit: reading.unit }));
      onClose();
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('apartment.meters.undoTitle', { unit: reading.unit, kind: meterKindLabel(reading.kind) })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" icon="rotateCcw" disabled={run.isPending || reason.trim().length < 3} onClick={() => run.mutate()}>{run.isPending ? t('apartment.meters.undoing') : t('apartment.meters.undo')}</Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-muted">
        {t('apartment.meters.undoBody')}{reading.folioItemId ? t('apartment.meters.undoBodyFolio') : ''}{t('apartment.meters.undoBodyEnd')}
      </p>
      <Input label={t('apartment.meters.reason')} value={reason} onChange={(event) => { setReason(event.target.value); setError(''); }} error={error || undefined} placeholder={t('apartment.meters.reasonPlaceholder')} required />
    </Modal>
  );
}
