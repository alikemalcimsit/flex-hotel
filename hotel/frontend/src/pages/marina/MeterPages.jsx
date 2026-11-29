import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MARINA_METER_KINDS, MARINA_METER_UNITS, marinaMeterCharge } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatReading, formatStamp, marinaKeys, meterKindLabel, newRequestId } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { MarinaSection, MoreButton, Tag } from './MarinaShared.jsx';

const KIND_OPTIONS = MARINA_METER_KINDS.map((value) => ({ value, label: meterKindLabel(value) }));
/** Sayaç birim fiyatı 4 ondalığa kadar (0,4550): para biçimi 2 ondalığa yuvarlardı. */
const formatUnitPrice = (value) => Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const PAGE_SIZE = 50;

export function MeterSection() {
  return (
    <MarinaSection
      to="/marina/sayac"
      title="Sayaç okuma"
      description="Bağlama yerlerinin elektrik / su sayacı. Tüketim önceki okumadan hesaplanır, yerde bağlı teknenin folyosuna yazılır; yer boşsa okuma başlangıç değeri olur."
    />
  );
}

/** `/marina/sayac` → okuma yapabilen tura, diğerleri geçmişe. */
export function MeterIndex() {
  const can = useCan();
  return <Navigate to={can(PERMISSIONS.MARINA_OPERATE) ? '/marina/sayac/tur' : '/marina/sayac/gecmis'} replace />;
}

/** Virgüllü sayı metni → "1234.50" (geçersizse null). */
function toValue(text) {
  const clean = String(text ?? '').trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}

/**
 * Okuma turu: iskele ve sayaç türü seçilir; her yerin son okuması ve yerdeki tekne görünür, yeni değer satıra yazılır
 * ("Kaydet" ya da Enter). Tüketim ve tutar gönderilmeden önce gösterilir; sayaç değiştiyse işaretlenir.
 */
export function MeterRoundTab() {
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

  if (piers.isPending) return <Spinner label="İskeleler yükleniyor…" className="py-12" />;
  if (piers.isError) return <Alert tone="danger" title="İskeleler alınamadı" action={<Button size="sm" variant="outline" onClick={() => piers.refetch()}>Tekrar dene</Button>}>{piers.error.message}</Alert>;
  if (piers.data.length === 0) {
    return (
      <div className="rounded-card bg-surface p-8 shadow-card">
        <EmptyState icon="anchor" title="Henüz iskele yok" description="İskele ve bağlama yerleri Tanımlar › İskeleler'den açılır." />
      </div>
    );
  }
  const data = round.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label="Sayaç" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        <div className="flex flex-wrap items-end gap-4">
          {data && (
            <span className="pb-2 text-sm text-ink-muted">
              Birim fiyat: {Number(data.unitPrice) > 0 ? `${formatUnitPrice(data.unitPrice)} ${data.currency} / ${data.unit}` : <span className="text-warning-ink">girilmemiş (Tanımlar › Ayarlar)</span>}
            </span>
          )}
          <Select label="İskele" value={activePier} onChange={(event) => setPierId(event.target.value)} options={piers.data.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))} className="w-56" />
        </div>
      </div>
      {round.isPending ? (
        <Spinner label="Sayaçlar yükleniyor…" className="py-12" />
      ) : round.isError ? (
        <Alert tone="danger" title="Sayaçlar alınamadı" action={<Button size="sm" variant="outline" onClick={() => round.refetch()}>Tekrar dene</Button>}>{round.error.message}</Alert>
      ) : data.items.length === 0 ? (
        <div className="rounded-card bg-surface p-8 shadow-card">
          <EmptyState icon={kind === 'WATER' ? 'droplet' : 'zap'} title={kind === 'WATER' ? 'Bu iskelede suyu olan yer yok' : 'Bu iskelede bağlama yeri yok'} />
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
      toastSuccess(reading.charged ? `${row.number}: ${formatReading(reading.consumption)} ${unit} · ${reading.boatName} folyosuna yazıldı` : `${row.number}: okuma kaydedildi${reading.contractId ? '' : ' (yer boş — başlangıç değeri)'}`);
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
      setError('Sayaç değerini girin (ör. 15234,5)');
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
        <span className="block text-xs text-ink-muted">{row.meterNo ? `Sayaç ${row.meterNo}` : 'Sayaç no girilmemiş'}</span>
      </div>
      <div className="min-w-0 text-sm">
        <span className="font-semibold">{row.boatName ?? <span className="font-normal text-ink-muted">Yer boş</span>}</span>
        <span className="block text-xs text-ink-muted">
          Son okuma: {row.lastValue ? `${formatReading(row.lastValue)} ${unit} · ${formatStamp(row.lastReadAt, timeZone)}` : 'yok (ilk okuma başlangıç değeri)'}
        </span>
        {preview && !preview.problem && (
          <span className="block text-xs text-ink">
            Tüketim {formatReading(preview.consumption)} {unit}
            {row.boatName && Number(preview.amount) > 0 && <> · <MoneyText value={preview.amount} currency={currency} /> folyoya</>}
          </span>
        )}
        {error && <span className="block text-xs text-danger-ink" role="alert">{error}</span>}
      </div>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
        <Input label={`Yeni değer (${MARINA_METER_UNITS[kind]})`} inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setError(''); }} className="w-40" aria-invalid={Boolean(error)} />
        <Checkbox id={`meter-replaced-${row.berthId}-${kind}`} label="Sayaç değişti" checked={replaced} onChange={(event) => setReplaced(event.target.checked)} />
        <Button type="submit" size="sm" icon="check" disabled={save.isPending || !value}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
      </form>
    </li>
  );
}

/**
 * Okuma geçmişi: yer, tür ve gün aralığına göre; folyoya yazılan tutar. Sayacın son okuması (yanlış yazıldıysa)
 * marina yönetimince gerekçeyle geri alınır: kalem ters kayıtla düşer.
 */
export function ReadingsTab() {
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
    { key: 'readAt', header: 'Zaman', render: (row) => <span className="whitespace-nowrap">{formatStamp(row.readAt, tz)}</span> },
    { key: 'berth', header: 'Yer', render: (row) => <span className="font-semibold">{row.berth}</span> },
    { key: 'kind', header: 'Sayaç', render: (row) => meterKindLabel(row.kind) },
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
    { key: 'consumption', header: 'Tüketim', className: 'text-right', render: (row) => <span className="tabular-nums">{formatReading(row.consumption)}</span> },
    {
      key: 'amount',
      header: 'Folyo',
      className: 'text-right',
      render: (row) => (row.charged ? <span><MoneyText value={row.amount} currency={currency} /><span className="block text-xs text-ink-muted">{row.boatName}</span></span> : <Tag tone="neutral">{row.contractId ? 'Tutar yok' : 'Yer boş'}</Tag>),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <ChoiceChips label="Sayaç" options={[{ value: '', label: 'Tümü' }, ...KIND_OPTIONS]} value={kind} onChange={setKind} />
        <div className="flex flex-wrap items-end gap-3">
          <Input label="Başlangıç" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-44" />
          <Input label="Bitiş" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-44" />
        </div>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle="Bu süzgeçte okuma yok"
        rowActions={can(PERMISSIONS.MARINA_MANAGE) ? (row) => <Button size="sm" variant="ghost" icon="rotateCcw" onClick={() => setVoiding(row)} aria-label={`${row.berth} okumasını geri al`}>Geri al</Button> : undefined}
      />
      <MoreButton query={list} />
      {voiding && <VoidReadingDialog reading={voiding} onClose={() => setVoiding(null)} />}
    </div>
  );
}

/** Son okumayı geri alma (gerekçeli). */
function VoidReadingDialog({ reading, onClose }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  useEffect(() => setError(''), [reason]);
  const run = useMutation({
    mutationFn: () => apiPost(`/marina/meters/readings/${reading.id}/void`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(`${reading.berth} okuması geri alındı${reading.charged ? '; folyo kalemi ters kayıtla düştü' : ''}`);
      onClose();
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${reading.berth} · ${meterKindLabel(reading.kind)} okuması geri alınsın mı?`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" icon="rotateCcw" disabled={run.isPending || reason.trim().length < 3} onClick={() => run.mutate()}>{run.isPending ? 'Geri alınıyor…' : 'Geri al'}</Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-muted">
        Yalnız sayacın son okuması geri alınır. {reading.charged ? 'Folyoya yazılan tutar ters kayıtla düşer; ' : ''}sonraki okuma bir öncekinden hesaplanır.
      </p>
      <Input label="Gerekçe" value={reason} onChange={(event) => setReason(event.target.value)} error={error || undefined} placeholder="Ör. değer yanlış yazıldı" required />
    </Modal>
  );
}
