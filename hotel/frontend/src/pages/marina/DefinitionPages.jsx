import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MARINA_CONTRACT_KINDS,
  MARINA_LENGTH_ROUNDINGS,
  MARINA_MAX_BERTHS_PER_PIER,
  MARINA_SERVICE_UNITS,
  marinaBerthBulkSchema,
  marinaBerthCreateSchema,
  marinaBerthUpdateSchema,
  marinaPierSchema,
  marinaServiceSchema,
  marinaSettingsSchema,
  marinaTariffSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, EmptyState, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { getCurrentLocale } from '../../i18n/current.js';
import { formatAmountInput } from '../../lib/amountInput.js';
import { api, apiDelete, apiPatch, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { contractKindLabel, formatDay, formatMeters, marinaKeys, serviceUnitLabel } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { MarinaSection, MoreButton, Tag } from './MarinaShared.jsx';


/** Ortak hata işleyici: alan hataları forma, mesaj bildirime. */
const failInto = (setErrors) => (error) => {
  if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
  toastError(error.message);
};

export function DefinitionSection() {
  const t = useT();
  return (
    <MarinaSection
      to="/marina/tanimlar"
      title={t('marina.def.title')}
      description={t('marina.def.description')}
    />
  );
}

/** `/marina/tanimlar` → iskeleler. */
export function DefinitionIndex() {
  return <Navigate to="/marina/tanimlar/iskeleler" replace />;
}

/* ─────────────── İskeleler ve bağlama yerleri ─────────────── */

/**
 * İskeleler ve bağlama yerleri. Bağlama yeri çekirdekte bir odadır ("A-12", oda tipi = bağlama sınıfı): rezervasyon,
 * kat hizmetleri (ayrılış sonrası yer kontrolü) ve arıza kaydı onu görür.
 */
export function PiersTab() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.MARINA_MANAGE);
  const piers = useQuery({ queryKey: marinaKeys.piers(), queryFn: () => api('/marina/piers') });
  const [pierId, setPierId] = useState('');
  const [pierDialog, setPierDialog] = useState(null);
  const [berthDialog, setBerthDialog] = useState(null);
  const [bulk, setBulk] = useState(false);
  const activePier = piers.data?.find((row) => row.id === pierId) ?? piers.data?.[0] ?? null;
  const berths = useInfiniteQuery({
    queryKey: marinaKeys.berths({ pierId: activePier?.id }),
    queryFn: ({ pageParam }) => api(withQuery('/marina/berths', { pierId: activePier.id, cursor: pageParam || undefined, limit: 100 })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(activePier),
  });
  const rows = berths.data?.pages.flatMap((page) => page.items) ?? [];

  if (piers.isPending) return <Spinner label={t('marina.def.piersLoading')} className="py-12" />;
  if (piers.isError) return <Alert tone="danger" title={t('marina.def.piersFailed')} action={<Button size="sm" variant="outline" onClick={() => piers.refetch()}>{t('common.retry')}</Button>}>{piers.error.message}</Alert>;

  const columns = [
    { key: 'number', header: t('marina.boats.colPlace'), render: (row) => <span className="font-bold">{row.number}</span> },
    { key: 'class', header: t('marina.def.class'), render: (row) => row.roomTypeName },
    {
      key: 'size',
      header: t('marina.def.largestBoat'),
      render: (row) => <span className="tabular-nums">{formatMeters(row.maxLength)} × {formatMeters(row.maxBeam)}{row.maxDraft ? ` · ${t('marina.contractDialog.depth', { depth: formatMeters(row.maxDraft) })}` : ''}</span>,
    },
    {
      key: 'utilities',
      header: t('marina.def.utilities'),
      render: (row) => (
        <span className="text-xs">
          {row.powerAmps ? `${row.powerAmps} A` : t('marina.contractDialog.noPower')} · {row.hasWater ? t('marina.contractDialog.water') : t('marina.contractDialog.noWater')}
          {(row.electricMeterNo || row.waterMeterNo) && <span className="block text-ink-muted">{t('marina.def.meterNos', { numbers: [row.electricMeterNo, row.waterMeterNo].filter(Boolean).join(' / ') })}</span>}
        </span>
      ),
    },
    {
      key: 'current',
      header: t('marina.def.now'),
      render: (row) =>
        row.current ? (
          <span>
            <span className="font-semibold">{row.current.boat?.name ?? row.current.owner}</span>
            <span className="block text-xs text-ink-muted">{t('marina.contract.departs', { date: formatDay(row.current.checkOut) })}</span>
          </span>
        ) : row.next ? (
          <span className="text-xs text-ink-muted">{t('marina.def.next', { name: row.next.boat?.name ?? row.next.owner, date: formatDay(row.next.checkIn) })}</span>
        ) : (
          <Tag tone="neutral">{t('marina.def.free')}</Tag>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {piers.data.length === 0 ? (
        <div className="rounded-card bg-surface p-8 shadow-card">
          <EmptyState icon="anchor" title={t('marina.def.noPiers')} description={canManage ? t('marina.def.noPiersHint') : t('marina.def.piersByManager')} />
          {canManage && <div className="mt-4 flex justify-center"><Button icon="plus" onClick={() => setPierDialog({})}>{t('marina.def.openPier')}</Button></div>}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
            <ChoiceChips label={t('marina.contractDialog.pier')} options={piers.data.map((row) => ({ value: row.id, label: `${row.code} — ${row.name} (${row.berthCount})` }))} value={activePier.id} onChange={setPierId} />
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" icon="pencil" onClick={() => setPierDialog(activePier)}>{t('marina.def.editPier')}</Button>
                <Button size="sm" variant="outline" icon="plus" onClick={() => setPierDialog({})}>{t('marina.def.openPier')}</Button>
                <Button size="sm" variant="outline" icon="plus" onClick={() => setBerthDialog({ pierId: activePier.id })}>{t('marina.contractDialog.berth')}</Button>
                <Button size="sm" icon="layers" onClick={() => setBulk(true)} disabled={activePier.berthCount >= MARINA_MAX_BERTHS_PER_PIER}>{t('marina.def.bulkAdd')}</Button>
              </div>
            )}
          </div>
          <DataTable
            columns={columns}
            rows={rows}
            isLoading={berths.isPending}
            isFetching={berths.isFetching}
            error={berths.error}
            onRetry={() => berths.refetch()}
            emptyTitle={t('marina.def.noBerths')}
            emptyHint={canManage ? t('marina.def.noBerthsHint') : undefined}
            rowActions={canManage ? (row) => <Button size="sm" variant="ghost" icon="pencil" onClick={() => setBerthDialog(row)} aria-label={t('marina.def.editItem', { name: row.number })} /> : undefined}
          />
          <MoreButton query={berths} />
        </>
      )}
      {pierDialog && <PierDialog pier={pierDialog.id ? pierDialog : null} onClose={() => setPierDialog(null)} onSaved={(pier) => setPierId(pier.id)} />}
      {berthDialog && <BerthDialog berth={berthDialog.id ? berthDialog : null} pierId={berthDialog.pierId} onClose={() => setBerthDialog(null)} />}
      {bulk && activePier && <BerthBulkDialog pier={activePier} onClose={() => setBulk(false)} />}
    </div>
  );
}

/** İskele aç / düzenle / sil. */
function PierDialog({ pier, onClose, onSaved }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ code: pier?.code ?? '', name: pier?.name ?? '', notes: pier?.notes ?? '' });
  const [errors, setErrors] = useState({});
  const [deleting, setDeleting] = useState(false);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: marinaKeys.all });
    queryClient.invalidateQueries({ queryKey: ['rooms'] });
    toastSuccess(message);
    onClose();
  };
  const save = useMutation({
    mutationFn: (body) => (pier ? apiPut(`/marina/piers/${pier.id}`, body) : apiPost('/marina/piers', body)),
    onSuccess: (saved) => {
      onSaved?.(saved);
      done(pier ? t('marina.def.pierSaved', { code: saved.code }) : t('marina.def.pierCreated', { code: saved.code }));
    },
    onError: failInto(setErrors),
  });
  const remove = useMutation({ mutationFn: () => apiDelete(`/marina/piers/${pier.id}`), onSuccess: () => done(t('marina.def.pierDeleted', { code: pier.code })), onError: failInto(setErrors) });
  function submit(event) {
    event.preventDefault();
    const body = pier ? { ...form, expectedUpdatedAt: pier.updatedAt } : form;
    const checked = validateWith(marinaPierSchema, form);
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
      title={pier ? t('marina.def.pierTitle', { code: pier.code }) : t('marina.def.openPier')}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {pier ? <Button variant="dangerSoft" icon="trash" onClick={() => setDeleting(true)}>{t('marina.common.delete')}</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="marina-pier-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
          </div>
        </div>
      }
    >
      <form id="marina-pier-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label={t('marina.def.code')} value={form.code} onChange={(event) => set('code', event.target.value.toUpperCase())} error={errors.code} placeholder="A" maxLength={4} required />
        <Input label={t('marina.boat.ownerName')} value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} placeholder={t('marina.def.pierNamePlaceholder')} required />
        <Textarea label={t('marina.common.note')} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} rows={2} className="sm:col-span-2" />
        {pier && form.code !== pier.code && <p className="text-xs text-warning-ink sm:col-span-2">{t('marina.def.codeChangeHint', { old: pier.code, next: form.code || '?' })}</p>}
      </form>
      {pier && (
        <ConfirmDialog
          open={deleting}
          title={t('marina.def.pierDeleteTitle', { code: pier.code })}
          message={t('marina.def.pierDeleteMessage')}
          confirmLabel={t('marina.common.delete')}
          isPending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={() => setDeleting(false)}
        />
      )}
    </Modal>
  );
}

/** Bağlama yerinin ortak alanları. */
/** "3.80" → "3,80" (formda ondalık virgül). */
const comma = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));
const berthFields = (berth) => ({
  roomTypeId: berth?.roomTypeId ?? '',
  maxLength: comma(berth?.maxLength),
  maxBeam: comma(berth?.maxBeam),
  maxDraft: comma(berth?.maxDraft),
  powerAmps: berth?.powerAmps === null || berth?.powerAmps === undefined ? '' : String(berth.powerAmps),
  hasWater: berth?.hasWater ?? true,
  electricMeterNo: berth?.electricMeterNo ?? '',
  waterMeterNo: berth?.waterMeterNo ?? '',
  notes: berth?.notes ?? '',
});

/** Ölçü / sınıf / sayaç alanları (tek ve toplu formda ortak). */
function BerthFields({ form, set, errors, types }) {
  const t = useT();
  return (
    <>
      <Select label={t('marina.def.berthClass')} value={form.roomTypeId} onChange={(event) => set('roomTypeId', event.target.value)} options={[{ value: '', label: types.isPending ? t('common.loading') : t('marina.common.choose') }, ...types.options]} error={errors.roomTypeId} required />
      <Input label={t('marina.def.maxLength')} inputMode="decimal" value={form.maxLength} onChange={(event) => set('maxLength', event.target.value)} error={errors.maxLength} placeholder="12" required />
      <Input label={t('marina.def.maxBeam')} inputMode="decimal" value={form.maxBeam} onChange={(event) => set('maxBeam', event.target.value)} error={errors.maxBeam} placeholder="4,2" required />
      <Input label={t('marina.def.maxDraft')} inputMode="decimal" value={form.maxDraft} onChange={(event) => set('maxDraft', event.target.value)} error={errors.maxDraft} placeholder="2,5" />
      <Input label={t('marina.def.power')} type="number" min={0} value={form.powerAmps} onChange={(event) => set('powerAmps', event.target.value)} error={errors.powerAmps} placeholder="32" />
      <Checkbox id="berth-has-water" label={t('marina.def.hasWater')} checked={form.hasWater} onChange={(event) => set('hasWater', event.target.checked)} className="self-end pb-2" />
    </>
  );
}

/** Tek bağlama yeri aç / düzenle / kaldır. */
function BerthDialog({ berth, pierId, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const types = useRoomTypes();
  const [form, setForm] = useState({ number: berth?.berthNo ?? '', ...berthFields(berth) });
  const [errors, setErrors] = useState({});
  const [removing, setRemoving] = useState(false);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: marinaKeys.all });
    queryClient.invalidateQueries({ queryKey: ['rooms'] });
    toastSuccess(message);
    onClose();
  };
  const save = useMutation({
    mutationFn: (body) => (berth ? apiPut(`/marina/berths/${berth.id}`, body) : apiPost('/marina/berths', body)),
    onSuccess: (saved) => done(t('marina.boatForm.saved', { name: saved.number })),
    onError: failInto(setErrors),
  });
  const remove = useMutation({ mutationFn: () => apiDelete(`/marina/berths/${berth.id}`), onSuccess: () => done(t('marina.def.berthRemoved', { number: berth.number })), onError: failInto(setErrors) });
  function submit(event) {
    event.preventDefault();
    const { number, ...rest } = form;
    const body = berth ? { ...rest, expectedUpdatedAt: berth.updatedAt } : { ...rest, pierId, number };
    const checked = validateWith(berth ? marinaBerthUpdateSchema : marinaBerthCreateSchema, body);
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
      title={berth ? t('marina.def.berthTitle', { number: berth.number }) : t('marina.def.openBerth')}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {berth ? <Button variant="dangerSoft" icon="trash" onClick={() => setRemoving(true)}>{t('marina.def.remove')}</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="marina-berth-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
          </div>
        </div>
      }
    >
      <form id="marina-berth-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!berth && <Input label={t('marina.def.number')} value={form.number} onChange={(event) => set('number', event.target.value.toUpperCase())} error={errors.number} placeholder="12" required />}
        <BerthFields form={form} set={set} errors={errors} types={types} />
        <Input label={t('marina.def.electricMeterNo')} value={form.electricMeterNo} onChange={(event) => set('electricMeterNo', event.target.value)} error={errors.electricMeterNo} />
        <Input label={t('marina.def.waterMeterNo')} value={form.waterMeterNo} onChange={(event) => set('waterMeterNo', event.target.value)} error={errors.waterMeterNo} />
        <Input label={t('marina.common.note')} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} className="sm:col-span-2" />
      </form>
      {berth && (
        <ConfirmDialog
          open={removing}
          title={t('marina.def.berthRemoveTitle', { number: berth.number })}
          message={t('marina.def.berthRemoveMessage')}
          confirmLabel={t('marina.def.remove')}
          isPending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={() => setRemoving(false)}
        />
      )}
    </Modal>
  );
}

/** Aynı ölçüde bir dizi bağlama yeri (A-1 … A-n). */
function BerthBulkDialog({ pier, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const types = useRoomTypes();
  const [form, setForm] = useState({ from: '1', count: '10', ...berthFields(null) });
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => apiPost('/marina/berths/bulk', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
      toastSuccess(t('marina.def.bulkCreated', { code: pier.code, count: result.created }));
      onClose();
    },
    onError: failInto(setErrors),
  });
  const first = Number(form.from) || 1;
  const last = first + (Number(form.count) || 1) - 1;
  function submit(event) {
    event.preventDefault();
    const body = { ...form, pierId: pier.id };
    const checked = validateWith(marinaBerthBulkSchema, body);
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
      title={t('marina.def.bulkTitle', { code: pier.code })}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{pier.code}-{first} … {pier.code}-{last}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="marina-bulk-form" icon="check" disabled={save.isPending}>{save.isPending ? t('marina.def.opening') : t('marina.def.open')}</Button>
          </div>
        </div>
      }
    >
      <form id="marina-bulk-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label={t('marina.def.firstNumber')} type="number" min={1} value={form.from} onChange={(event) => set('from', event.target.value)} error={errors.from} />
        <Input label={t('marina.def.count', { max: MARINA_MAX_BERTHS_PER_PIER })} type="number" min={1} max={MARINA_MAX_BERTHS_PER_PIER - pier.berthCount} value={form.count} onChange={(event) => set('count', event.target.value)} error={errors.count} />
        <BerthFields form={form} set={set} errors={errors} types={types} />
      </form>
    </Modal>
  );
}

/* ─────────────── Tarifeler ─────────────── */

/**
 * Bağlama tarifeleri: metre fiyatı (gün / ay / sezon başına), sınıf, en küçük faturalanan boy, sezon tarihleri.
 * Tarife değişmez — yeni fiyat için yeni tarife açılır, eskisi pasife alınır (sözleşmeler kendi fiyatını taşır).
 */
export function TariffsTab() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.MARINA_MANAGE);
  const hotel = useHotelContext();
  const queryClient = useQueryClient();
  const [showInactive, setShowInactive] = useState(false);
  const [creating, setCreating] = useState(false);
  const tariffs = useQuery({ queryKey: marinaKeys.tariffs({ includeInactive: showInactive }), queryFn: () => api(withQuery('/marina/tariffs', { includeInactive: showInactive || undefined, limit: 200 })) });
  const toggle = useMutation({
    mutationFn: (row) => apiPatch(`/marina/tariffs/${row.id}`, { active: !row.active, expectedUpdatedAt: row.updatedAt }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(saved.active ? t('marina.def.nowActive', { name: saved.name }) : t('marina.def.nowInactive', { name: saved.name }));
    },
    onError: (error) => toastError(error.message),
  });
  const columns = [
    { key: 'name', header: t('marina.contractDialog.tariff'), render: (row) => <span className="font-semibold">{row.name}</span> },
    { key: 'kind', header: t('marina.common.type'), render: (row) => contractKindLabel(row.kind) },
    { key: 'rate', header: t('marina.contract.ratePerMeter'), className: 'text-right', render: (row) => <span><MoneyText value={row.ratePerMeter} currency={hotel.data?.currency} /> <span className="text-xs text-ink-muted">/ {t(`marina.contractKindUnit.${row.kind}`)}</span></span> },
    { key: 'class', header: t('marina.def.class'), render: (row) => row.roomTypeName ?? <span className="text-ink-muted">{t('marina.def.allClasses')}</span> },
    { key: 'min', header: t('marina.def.minLength'), render: (row) => (Number(row.minLength) > 0 ? formatMeters(row.minLength) : '—') },
    { key: 'season', header: t('marina.def.season'), render: (row) => (row.seasonStart ? `${formatDay(row.seasonStart)} – ${formatDay(row.seasonEnd)}` : '—') },
    { key: 'used', header: t('marina.def.contractCount'), className: 'text-right', render: (row) => row.contractCount ?? 0 },
    {
      key: 'active',
      header: t('marina.common.status'),
      render: (row) => (canManage ? <Switch checked={row.active} onChange={() => toggle.mutate(row)} label={t('marina.def.activeLabel', { name: row.name })} busy={toggle.isPending && toggle.variables?.id === row.id} /> : <Tag tone={row.active ? 'success' : 'neutral'}>{row.active ? t('marina.def.active') : t('marina.def.inactive')}</Tag>),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface p-5 shadow-card">
        <Checkbox id="tariffs-inactive" label={t('marina.def.showInactiveTariffs')} checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
        {canManage && <Button icon="plus" onClick={() => setCreating(true)}>{t('marina.def.openTariff')}</Button>}
      </div>
      <DataTable
        columns={columns}
        rows={tariffs.data ?? []}
        isLoading={tariffs.isPending}
        isFetching={tariffs.isFetching}
        error={tariffs.error}
        onRetry={() => tariffs.refetch()}
        emptyTitle={t('marina.def.noTariffs')}
        emptyHint={canManage ? t('marina.def.noTariffsHint') : undefined}
      />
      {creating && <TariffDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function TariffDialog({ onClose }) {
  const t = useT();
  const kindOptions = MARINA_CONTRACT_KINDS.map((value) => ({ value, label: contractKindLabel(value) }));
  const queryClient = useQueryClient();
  const types = useRoomTypes();
  const [form, setForm] = useState({ name: '', kind: 'MONTHLY', roomTypeId: '', ratePerMeter: '', minLength: '', seasonStart: '', seasonEnd: '' });
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => apiPost('/marina/tariffs', body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t('marina.def.tariffCreated', { name: saved.name }));
      onClose();
    },
    onError: failInto(setErrors),
  });
  function submit(event) {
    event.preventDefault();
    const seasonal = form.kind === 'SEASONAL';
    const body = { ...form, roomTypeId: form.roomTypeId || null, seasonStart: seasonal ? form.seasonStart || null : null, seasonEnd: seasonal ? form.seasonEnd || null : null };
    const checked = validateWith(marinaTariffSchema, body);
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
      title={t('marina.def.openTariff')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="marina-tariff-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('marina.def.open')}</Button>
        </div>
      }
    >
      <form id="marina-tariff-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label={t('marina.boat.ownerName')} value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} placeholder={t('marina.def.tariffNamePlaceholder')} required className="sm:col-span-2" />
        <Select label={t('marina.common.type')} value={form.kind} onChange={(event) => set('kind', event.target.value)} options={kindOptions} error={errors.kind} />
        <Input label={t('marina.def.rateLabel', { unit: t(`marina.contractKindUnit.${form.kind}`) })} inputMode="decimal" value={form.ratePerMeter} onChange={(event) => set('ratePerMeter', event.target.value)} error={errors.ratePerMeter} required />
        <Select label={t('marina.def.berthClass')} value={form.roomTypeId} onChange={(event) => set('roomTypeId', event.target.value)} options={[{ value: '', label: t('marina.def.allClasses') }, ...types.options]} error={errors.roomTypeId} />
        <Input label={t('marina.def.minBilledLength')} inputMode="decimal" value={form.minLength} onChange={(event) => set('minLength', event.target.value)} error={errors.minLength} placeholder="8" />
        {form.kind === 'SEASONAL' && (
          <>
            <Input label={t('marina.def.seasonStart')} type="date" value={form.seasonStart} onChange={(event) => set('seasonStart', event.target.value)} error={errors.seasonStart} required />
            <Input label={t('marina.def.seasonEnd')} type="date" value={form.seasonEnd} min={form.seasonStart || undefined} onChange={(event) => set('seasonEnd', event.target.value)} error={errors.seasonEnd} required />
          </>
        )}
        <p className="text-xs text-ink-muted sm:col-span-2">{t('marina.def.tariffImmutable')}</p>
      </form>
    </Modal>
  );
}

/* ─────────────── Kara hizmeti listesi ─────────────── */

export function ServiceCatalogTab() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.MARINA_MANAGE);
  const hotel = useHotelContext();
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState(null);
  const services = useQuery({ queryKey: marinaKeys.services({ includeInactive: showInactive }), queryFn: () => api(withQuery('/marina/services', { includeInactive: showInactive || undefined, limit: 200 })) });
  const columns = [
    { key: 'name', header: t('marina.def.service'), render: (row) => <span className="font-semibold">{row.name}</span> },
    { key: 'unit', header: t('marina.contract.units'), render: (row) => serviceUnitLabel(row.unit) },
    { key: 'price', header: t('marina.def.price'), className: 'text-right', render: (row) => <span><MoneyText value={row.price} currency={hotel.data?.currency} />{row.unit === 'PER_METER' && <span className="text-xs text-ink-muted"> / m</span>}</span> },
    { key: 'active', header: t('marina.common.status'), render: (row) => <Tag tone={row.active ? 'success' : 'neutral'}>{row.active ? t('marina.def.active') : t('marina.def.inactive')}</Tag> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface p-5 shadow-card">
        <Checkbox id="services-inactive" label={t('marina.def.showInactiveServices')} checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
        {canManage && <Button icon="plus" onClick={() => setEditing({})}>{t('marina.def.addService')}</Button>}
      </div>
      <DataTable
        columns={columns}
        rows={services.data ?? []}
        isLoading={services.isPending}
        isFetching={services.isFetching}
        error={services.error}
        onRetry={() => services.refetch()}
        emptyTitle={t('marina.def.noServices')}
        emptyHint={canManage ? t('marina.def.noServicesHint') : undefined}
        rowActions={canManage ? (row) => <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)} aria-label={t('marina.def.editItem', { name: row.name })} /> : undefined}
      />
      {editing && <ServiceDialog service={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ServiceDialog({ service, onClose }) {
  const t = useT();
  const unitOptions = MARINA_SERVICE_UNITS.map((value) => ({ value, label: serviceUnitLabel(value) }));
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: service?.name ?? '', unit: service?.unit ?? 'FIXED', price: formatAmountInput(service?.price, getCurrentLocale()), active: service?.active ?? true });
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => (service ? apiPut(`/marina/services/${service.id}`, body) : apiPost('/marina/services', body)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t('marina.boatForm.saved', { name: saved.name }));
      onClose();
    },
    onError: failInto(setErrors),
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(marinaServiceSchema, form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(service ? { ...form, expectedUpdatedAt: service.updatedAt } : form);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={service ? service.name : t('marina.def.addService')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="marina-service-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      }
    >
      <form id="marina-service-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label={t('marina.boat.ownerName')} value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} placeholder={t('marina.def.serviceNamePlaceholder')} required className="sm:col-span-2" />
        <Select label={t('marina.def.priceUnit')} value={form.unit} onChange={(event) => set('unit', event.target.value)} options={unitOptions} error={errors.unit} />
        <Input label={form.unit === 'PER_METER' ? t('marina.def.pricePerMeter') : t('marina.def.price')} inputMode="decimal" value={form.price} onChange={(event) => set('price', event.target.value)} error={errors.price} required />
        <Checkbox id="service-active" label={t('marina.def.serviceActive')} checked={form.active} onChange={(event) => set('active', event.target.checked)} />
        {service && <p className="text-xs text-ink-muted sm:col-span-2">{t('marina.def.newPriceHint')}</p>}
      </form>
    </Modal>
  );
}

/* ─────────────── Ayar ─────────────── */

export function MarinaSettingsTab() {
  const t = useT();
  const roundingOptions = MARINA_LENGTH_ROUNDINGS.map((value) => ({ value, label: t(`marina.lengthRounding.${value}`) }));
  const can = useCan();
  const canManage = can(PERMISSIONS.MARINA_MANAGE);
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: marinaKeys.settings(), queryFn: () => api('/marina/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (settings.data && !form) {
      setForm({ electricityPrice: settings.data.electricityPrice, waterPrice: settings.data.waterPrice, lengthRounding: settings.data.lengthRounding, expiryAlertDays: String(settings.data.expiryAlertDays) });
    }
  }, [settings.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/marina/settings', body),
    onSuccess: (saved) => {
      queryClient.setQueryData(marinaKeys.settings(), saved);
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t('marina.def.settingsSaved'));
    },
    onError: failInto(setErrors),
  });
  if (settings.isPending || !form) {
    if (settings.isError) return <Alert tone="danger" title={t('marina.def.settingsFailed')} action={<Button size="sm" variant="outline" onClick={() => settings.refetch()}>{t('common.retry')}</Button>}>{settings.error.message}</Alert>;
    return <Spinner label={t('marina.def.settingsLoading')} className="py-12" />;
  }
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(marinaSettingsSchema, form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(form);
  }
  const currency = settings.data.currency;
  return (
    <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6 rounded-card bg-surface p-6 shadow-card">
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!canManage}>
        <legend className="mb-3 text-sm font-bold text-ink">{t('marina.def.meterPrices')}</legend>
        <Input label={t('marina.def.electricityPrice', { currency })} inputMode="decimal" value={form.electricityPrice} onChange={(event) => set('electricityPrice', event.target.value)} error={errors.electricityPrice} />
        <Input label={t('marina.def.waterPrice', { currency })} inputMode="decimal" value={form.waterPrice} onChange={(event) => set('waterPrice', event.target.value)} error={errors.waterPrice} />
        <p className="text-xs text-ink-muted sm:col-span-2">{t('marina.def.meterPriceHint')}</p>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!canManage}>
        <legend className="mb-3 text-sm font-bold text-ink">{t('marina.def.contractSettings')}</legend>
        <Select label={t('marina.contract.billedLength')} value={form.lengthRounding} onChange={(event) => set('lengthRounding', event.target.value)} options={roundingOptions} error={errors.lengthRounding} />
        <Input label={t('marina.def.expiryAlertDays')} type="number" min={0} max={60} value={form.expiryAlertDays} onChange={(event) => set('expiryAlertDays', event.target.value)} error={errors.expiryAlertDays} />
        <p className="text-xs text-ink-muted sm:col-span-2">{t('marina.def.roundingHint')}</p>
      </fieldset>
      {canManage ? (
        <div className="flex justify-end">
          <Button type="submit" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">{t('marina.def.settingsByManager')}</p>
      )}
    </form>
  );
}
