import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BOARD_TYPES, BOARD_TYPE_LABELS, DORM_TERM_STATUS_LABELS, dormTermCreateSchema, dormTermUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { dormKeys, formatDay } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { Tag } from './DormShared.jsx';

const BOARD_OPTIONS = BOARD_TYPES.map((value) => ({ value, label: BOARD_TYPE_LABELS[value] }));

/**
 * Kayıt dönemleri (modül 65): tarih aralığı, pansiyon, varsayılan taksit planı, yatak tipine göre dönem ücreti. Ücret
 * ve plan yalnız yeni kayıtlara uygulanır; kaydı olan dönemin tarihi ve pansiyonu değişmez.
 */
export function TermsTab() {
  const can = useCan();
  const hotel = useHotelContext();
  const [editing, setEditing] = useState(null);
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: dormKeys.terms({ list: true }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/terms', { cursor: pageParam || undefined, limit: 50 })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const canManage = can(PERMISSIONS.DORM_MANAGE);

  const toggle = useMutation({
    mutationFn: (term) => apiPost(`/dormitory/terms/${term.id}/status`, { status: term.status === 'OPEN' ? 'CLOSED' : 'OPEN', expectedUpdatedAt: term.updatedAt }),
    onSuccess: (term) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(term.status === 'OPEN' ? `${term.name} kayda açıldı` : `${term.name} yeni kayda kapatıldı`);
    },
    onError: (error) => toastError(error.message),
  });

  const columns = [
    { key: 'name', header: 'Dönem', render: (row) => <span className="font-semibold">{row.name}<span className="block text-xs font-normal text-ink-muted">{formatDay(row.startDate)} – {formatDay(row.endDate)}</span></span> },
    { key: 'board', header: 'Pansiyon', render: (row) => BOARD_TYPE_LABELS[row.boardType] ?? row.boardType },
    { key: 'plan', header: 'Taksit', render: (row) => `${row.installmentCount} taksit · ilk ${formatDay(row.firstDueDate)}${row.installmentCount > 1 ? ` · ${row.intervalMonths} ay arayla` : ''}` },
    {
      key: 'fees',
      header: 'Ücret',
      render: (row) => (
        <ul className="text-xs">
          {row.fees.map((fee) => (
            <li key={fee.roomTypeId}>{fee.roomTypeName}: <MoneyText value={fee.amount} currency={hotel.data?.currency} /></li>
          ))}
        </ul>
      ),
    },
    { key: 'active', header: 'Kayıt', render: (row) => row.activeEnrollments },
    { key: 'status', header: 'Durum', render: (row) => <Tag tone={row.status === 'OPEN' ? 'success' : 'neutral'}>{DORM_TERM_STATUS_LABELS[row.status]}</Tag> },
  ];

  return (
    <div className="flex flex-col gap-5">
      {canManage && (
        <div className="flex justify-end">
          <Button icon="plus" onClick={() => setEditing({})}>Yeni dönem</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle="Henüz dönem yok"
        emptyHint={canManage ? 'Dönem açıp yatak tiplerinin dönem ücretini girin; kayıt bu ücretle açılır.' : 'Dönemi yurt müdürü açar.'}
        rowActions={
          canManage
            ? (row) => (
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(row)}>Düzenle</Button>
                  <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(row)}>{row.status === 'OPEN' ? 'Kaydı kapat' : 'Kaydı aç'}</Button>
                </div>
              )
            : undefined
        }
      />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Daha fazla göster</Button>
        </div>
      )}
      {editing && <TermDialog term={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ term: any | null, onClose: () => void }} props */
function TermDialog({ term, onClose }) {
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const types = useRoomTypes();
  const [form, setForm] = useState({
    name: term?.name ?? '',
    startDate: term?.startDate ?? '',
    endDate: term?.endDate ?? '',
    boardType: term?.boardType ?? 'HB',
    installmentCount: String(term?.installmentCount ?? 4),
    firstDueDate: term?.firstDueDate ?? '',
    intervalMonths: String(term?.intervalMonths ?? 1),
  });
  const [fees, setFees] = useState(() => Object.fromEntries((term?.fees ?? []).map((fee) => [fee.roomTypeId, fee.amount])));
  const [errors, setErrors] = useState({});
  const locked = Boolean(term?.activeEnrollments);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const save = useMutation({
    mutationFn: (body) => (term ? apiPut(`/dormitory/terms/${term.id}`, body) : apiPost('/dormitory/terms', body)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(term ? `${saved.name} kaydedildi` : `${saved.name} dönemi açıldı`);
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      ...form,
      fees: Object.entries(fees).filter(([, amount]) => String(amount).trim() !== '').map(([roomTypeId, amount]) => ({ roomTypeId, amount })),
      ...(term ? { expectedUpdatedAt: term.updatedAt } : {}),
    };
    const checked = validateWith(term ? dormTermUpdateSchema : dormTermCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={term ? 'Dönemi düzenle' : 'Yeni dönem'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="dorm-term-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      }
    >
      <form id="dorm-term-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {locked && <Alert tone="info">Bu dönemde {term.activeEnrollments} kayıt var: tarih ve pansiyon değiştirilemez. Ücret ve plan yalnız yeni kayıtlara uygulanır.</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Dönem adı" value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} placeholder="2026-2027 Güz" className="sm:col-span-2" required />
          <Input label="Başlangıç (yerleşme)" type="date" value={form.startDate} onChange={(event) => set('startDate', event.target.value)} error={errors.startDate} disabled={locked} />
          <Input label="Bitiş (ayrılış günü)" type="date" value={form.endDate} onChange={(event) => set('endDate', event.target.value)} error={errors.endDate} disabled={locked} />
          <Select label="Pansiyon" value={form.boardType} onChange={(event) => set('boardType', event.target.value)} options={BOARD_OPTIONS} disabled={locked} />
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-bold text-ink">Varsayılan taksit planı</legend>
          <Input label="Taksit" type="number" min={1} max={12} value={form.installmentCount} onChange={(event) => set('installmentCount', event.target.value)} error={errors.installmentCount} />
          <Input label="İlk vade" type="date" value={form.firstDueDate} onChange={(event) => set('firstDueDate', event.target.value)} error={errors.firstDueDate} />
          <Input label="Ay arayla" type="number" min={1} max={6} value={form.intervalMonths} onChange={(event) => set('intervalMonths', event.target.value)} error={errors.intervalMonths} />
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-bold text-ink">Dönem ücreti (yatak tipine göre, {hotel.data?.currency ?? ''})</legend>
          {errors.fees && <p className="text-sm text-danger-ink">{errors.fees}</p>}
          {types.isPending ? (
            <p className="text-sm text-ink-muted">Yatak tipleri yükleniyor…</p>
          ) : types.roomTypes.length === 0 ? (
            <Alert tone="warning">Önce Ayarlar › Oda tipleri'nden yatak tipi tanımlayın (ör. "4 kişilik oda yatağı").</Alert>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {types.roomTypes.map((type) => (
                <Input key={type.id} label={`${type.code} — ${type.name}`} inputMode="decimal" value={fees[type.id] ?? ''} onChange={(event) => setFees((current) => ({ ...current, [type.id]: event.target.value }))} placeholder="Ücret yoksa boş bırakın" />
              ))}
            </div>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
