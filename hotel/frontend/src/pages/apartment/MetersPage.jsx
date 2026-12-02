import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APARTMENT_METER_KINDS, apartmentMeterCharge, apartmentMeterReadingSchema } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { apartmentKeys, formatDay, formatReading, formatUnitPrice, meterKindLabel, meterUnit, newRequestId } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ApartmentGuard, Tag } from './ApartmentShared.jsx';

const KIND_OPTIONS = APARTMENT_METER_KINDS.map((value) => ({ value, label: meterKindLabel(value) }));

/** Virgüllü sayı metni → "1234.50" (geçersizse null). */
function toValue(text) {
  const clean = String(text ?? '').trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}

/**
 * Sayaçlar (modül 64): daire daire elektrik / su / doğalgaz / ısınma okuması. Tüketim önceki okumadan × birim fiyat (Apart
 * ayarı) → okuma günü dairede oturan kiracının folyosuna; boş dairede okuma başlangıç değeri olur. Son okuma apart
 * yönetimince gerekçeyle geri alınır.
 */
export function MetersPage() {
  const can = useCan();
  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Sayaçlar"
          description="Tüketim = yeni değer − önceki okuma; tutar = tüketim × birim fiyat (Apart ayarı). Tutar okuma günü dairede oturan kiracının folyosuna yazılır (geçmiş günlü okuma o gün oturana); daire boşsa okuma başlangıç değeri olur."
        />
        {can(PERMISSIONS.APARTMENT_LEASE) && <ReadingForm />}
        <ReadingsList />
      </div>
    </ApartmentGuard>
  );
}

/** Okuma formu: daire, tür, değer, okuma günü, sayaç değişti; önceki okuma ve tutar önizlemesi. */
function ReadingForm() {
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
      toastSuccess(reading.folioItemId ? `${reading.unit}: ${formatReading(reading.consumption)} ${reading.unitLabel} kiracının folyosuna yazıldı` : `${reading.unit}: okuma kaydedildi${reading.reservationId ? '' : ' (daire boş — başlangıç değeri)'}`);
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
      <h2 className="text-sm font-bold text-ink">Okuma gir</h2>
      <div className="grid gap-4 md:grid-cols-5">
        <Select
          label="Daire"
          value={unitId}
          onChange={(event) => { setUnitId(event.target.value); setErrors({}); }}
          options={[{ value: '', label: units.isPending ? 'Yükleniyor…' : 'Seçin' }, ...(units.data ?? []).map((row) => ({ value: row.id, label: `${row.number}${row.current ? ` · ${row.current.tenant}` : ' · boş'}` }))]}
          error={errors.unitId}
        />
        <Select label="Sayaç" value={kind} onChange={(event) => { setKind(event.target.value); setErrors({}); }} options={KIND_OPTIONS} error={errors.kind} />
        <Input label={`Yeni değer (${meterUnit(kind)})`} inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setErrors((current) => ({ ...current, value: undefined })); }} error={errors.value} placeholder="15234,5" />
        <Input label="Okuma günü" type="date" value={readOn} max={today || undefined} onChange={(event) => setReadOn(event.target.value)} error={errors.readOn} />
        <div className="flex items-end gap-3 pb-1">
          <Checkbox id="apartment-meter-replaced" label="Sayaç değişti" checked={replaced} onChange={(event) => setReplaced(event.target.checked)} />
        </div>
      </div>
      {unitId && (
        <div className="flex flex-col gap-1 text-sm text-ink-muted">
          <span>
            {meterNo ? `Sayaç no ${meterNo} · ` : 'Sayaç no girilmemiş · '}
            Son okuma: {last.isPending ? 'yükleniyor…' : previous ? `${formatReading(previous.value)} ${meterUnit(kind)} · ${formatDay(previous.readOn)}` : 'yok (bu okuma başlangıç değeri olur)'}
            {unitPrice && ` · birim fiyat ${formatUnitPrice(unitPrice)} ${currency ?? ''} / ${meterUnit(kind)}`}
          </span>
          <span>{readOn && today && readOn < today ? `Geçmiş gün (${formatDay(readOn)}): tutar o gün dairede oturan kiracının folyosuna yazılır; daire o gün boşsa başlangıç değeri olur.` : occupant ? `Dairede oturan: ${occupant} — tutar onun folyosuna yazılır.` : 'Daire boş: okuma kaydedilir, kimseye yazılmaz (başlangıç değeri).'}</span>
          {preview && !preview.problem && (
            <span className="font-semibold text-ink">
              Tüketim {formatReading(preview.consumption)} {meterUnit(kind)}
              {occupant && Number(preview.amount) > 0 && <> · <MoneyText value={preview.amount} currency={currency} /> folyoya</>}
            </span>
          )}
          {preview?.problem && <span className="text-danger-ink" role="alert">{preview.problem}</span>}
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" icon="check" disabled={save.isPending || !unitId || !value}>{save.isPending ? 'Kaydediliyor…' : 'Okumayı kaydet'}</Button>
      </div>
    </form>
  );
}

/** Okumalar: daire ve tür süzgeci; her sayacın son okuması yönetimce geri alınabilir. */
function ReadingsList() {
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
    { key: 'readOn', header: 'Gün', render: (row) => <span className="whitespace-nowrap">{formatDay(row.readOn)}</span> },
    { key: 'unit', header: 'Daire', render: (row) => <span className="font-semibold">{row.unit}</span> },
    { key: 'kind', header: 'Sayaç', render: (row) => row.kindLabel },
    {
      key: 'value',
      header: 'Değer',
      className: 'text-right',
      render: (row) => (
        <span className="tabular-nums">
          {formatReading(row.value)}
          <span className="block text-xs text-ink-muted">{row.meterReplaced ? 'sayaç değişti' : row.previousValue ? `önceki ${formatReading(row.previousValue)}` : 'başlangıç'}</span>
        </span>
      ),
    },
    { key: 'consumption', header: 'Tüketim', className: 'text-right', render: (row) => <span className="tabular-nums">{formatReading(row.consumption)} {row.unitLabel}</span> },
    {
      key: 'amount',
      header: 'Folyo',
      className: 'text-right',
      render: (row) => (row.folioItemId ? <MoneyText value={row.amount} currency={currency} /> : <Tag tone="neutral">{row.reservationId ? 'Tutar yok' : 'Daire boş'}</Tag>),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label="Sayaç" options={[{ value: '', label: 'Tümü' }, ...KIND_OPTIONS]} value={kind} onChange={setKind} />
        <Select label="Daire" value={unitId} onChange={(event) => setUnitId(event.target.value)} options={[{ value: '', label: 'Tüm daireler' }, ...(units.data ?? []).map((row) => ({ value: row.id, label: row.number }))]} className="lg:w-56" />
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle="Bu süzgeçte okuma yok"
        emptyHint="En yeni 200 okuma gösterilir."
        rowActions={
          can(PERMISSIONS.APARTMENT_MANAGE)
            ? (row) => (latestIds.has(row.id) ? <Button size="sm" variant="ghost" icon="rotateCcw" onClick={() => setUndoing(row)} aria-label={`${row.unit} ${row.kindLabel} okumasını geri al`}>Geri al</Button> : null)
            : undefined
        }
      />
      {undoing && <UndoReadingDialog reading={undoing} onClose={() => setUndoing(null)} />}
    </div>
  );
}

/** Son okumayı geri alma (gerekçeli). @param {{ reading: any, onClose: () => void }} props */
function UndoReadingDialog({ reading, onClose }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const run = useMutation({
    mutationFn: () => apiPost(`/apartment/meters/readings/${reading.id}/undo`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      toastSuccess(`${reading.unit} okuması geri alındı${reading.folioItemId ? '; folyo kalemi ters kayıtla düştü' : ''}`);
      onClose();
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${reading.unit} · ${reading.kindLabel} okuması geri alınsın mı?`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" icon="rotateCcw" disabled={run.isPending || reason.trim().length < 3} onClick={() => run.mutate()}>{run.isPending ? 'Geri alınıyor…' : 'Geri al'}</Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-muted">
        Yalnız sayacın son okuması geri alınır; okuma silinmez, "geri alındı" işaretlenir. {reading.folioItemId ? 'Folyoya yazılan tutar ters kayıtla düşer (folyo kapanmışsa — dönem faturalandıysa — geri alınamaz). ' : ''}Sonraki okuma bir öncekinden hesaplanır.
      </p>
      <Input label="Gerekçe" value={reason} onChange={(event) => { setReason(event.target.value); setError(''); }} error={error || undefined} placeholder="Ör. değer yanlış yazıldı" required />
    </Modal>
  );
}
