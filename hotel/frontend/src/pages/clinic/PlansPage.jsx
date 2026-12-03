import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_TAX_CATEGORIES, planPricing } from '@hotelos/hotel-contracts';
import { Button, Input, Select, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { PLAN_STATUS_TONES, clinicKeys, formatMoney, planStatusLabel, toAmount } from '../../lib/clinic.js';
import { TAX_APPLIES_TO_LABELS } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, PatientLink, PlanLink, Tag } from './ClinicShared.jsx';
import { PatientField } from './PatientField.jsx';

const PAGE_SIZE = 50;
/** Durum süzgeci seçenekleri (etkin dilde). @param {(key: string) => string} t */
const statusOptions = (t) => [
  { value: 'OPEN', label: t('clinic.plans.statusOpen') },
  ...['QUOTED', 'ACCEPTED', 'COMPLETED', 'CANCELLED'].map((value) => ({ value, label: planStatusLabel(value) })),
  { value: 'ALL', label: t('common.all') },
];

/**
 * Tedavi planları (modül 68): teklif → kabul → depozito → seanslar. Liste durum süzgeci, arama (plan no, ad, hasta),
 * seans ilerlemesi, tutar. Yeni plan hekimin (klinik yetkisi) işidir; kabul ve depozito sekreteryanın.
 */
export function PlansPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const [params] = useSearchParams();
  const [status, setStatus] = useState('OPEN');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(Boolean(params.get('hasta')));
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  const list = useQuery({
    queryKey: clinicKeys.plans({ status, search, page }),
    queryFn: () => api(withQuery('/clinic/plans', { status, search: search || undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: (previous) => previous,
  });
  const currency = hotel.data?.currency;
  const columns = [
    { key: 'code', header: t('clinic.common.plan'), render: (row) => <PlanLink id={row.id}>{row.code} · {row.title}</PlanLink> },
    { key: 'patient', header: t('clinic.common.patient'), render: (row) => <PatientLink id={row.patientId}>{row.patientName}</PatientLink> },
    { key: 'doctor', header: t('clinic.common.doctor'), render: (row) => row.doctorName ?? '—' },
    { key: 'status', header: t('clinic.common.status'), render: (row) => <Tag tone={PLAN_STATUS_TONES[row.status]}>{planStatusLabel(row.status)}</Tag> },
    { key: 'progress', header: t('clinic.common.session'), render: (row) => (row.progress.total ? `${row.progress.done}/${row.progress.total}` : '—') },
    { key: 'total', header: t('clinic.plans.totalDeposit'), className: 'text-right', render: (row) => <span className="whitespace-nowrap">{formatMoney(row.total, currency)}<span className="block text-xs text-ink-muted">{t('clinic.plans.depositShort', { amount: formatMoney(row.depositAmount, currency) })}</span></span> },
  ];
  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('clinic.plans.title')}
          description={t('clinic.plans.description')}
          actions={can(PERMISSIONS.CLINIC_CLINICAL) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('clinic.plans.new')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('clinic.plans.show')} options={statusOptions(t)} value={status} onChange={(value) => { setStatus(value); setPage(1); }} />
          <Input label={t('clinic.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('clinic.plans.searchPlaceholder')} className="lg:w-72" />
        </div>
        <DataTable columns={columns} rows={list.data?.items ?? []} meta={list.data?.meta} onPageChange={setPage} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle={t('clinic.plans.empty')} />
      </div>
      {creating && <PlanFormDialog patientId={params.get('hasta')} onClose={() => setCreating(false)} onSaved={(row) => navigate(`/klinik/tedavi-planlari/${row.id}`)} />}
    </ClinicGuard>
  );
}

const emptyItem = () => ({ serviceId: '', description: '', sessions: '1', unitPrice: '', taxCategory: 'OTHER' });

/**
 * Plan formu (yeni ya da taslak / teklif düzenleme). Hizmet seçilince açıklama ve birim fiyat hizmetten dolar. Toplam
 * esas tutardır (vergi sunucuda folyonun vergi ayarıyla eklenir).
 * @param {{ plan?: any, patientId?: string | null, onClose: () => void, onSaved?: (row: any) => void }} props
 */
export function PlanFormDialog({ plan = null, patientId = null, onClose, onSaved }) {
  const t = useT();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const preset = useQuery({ queryKey: clinicKeys.patient(patientId), queryFn: () => api(`/clinic/patients/${patientId}`), enabled: Boolean(patientId) && !plan });
  const [patient, setPatient] = useState(plan ? { id: plan.patientId, name: plan.patientName, fileNo: plan.fileNo } : null);
  useEffect(() => {
    if (preset.data && !patient) setPatient({ id: preset.data.id, name: preset.data.name, fileNo: preset.data.fileNo });
  }, [preset.data, patient]);
  const [form, setForm] = useState(() => ({
    title: plan?.title ?? '',
    doctorId: plan?.doctorId ?? '',
    discountPct: plan ? plan.discountPct.replace('.', ',') : '0',
    depositPct: plan ? plan.depositPct.replace('.', ',') : '',
    note: plan?.note ?? '',
    items: plan ? plan.items.map((item) => ({ serviceId: item.serviceId ?? '', description: item.description, sessions: String(item.sessions), unitPrice: item.unitPrice.replace('.', ','), taxCategory: item.taxCategory })) : [emptyItem()],
  }));
  const [error, setError] = useState(null);
  const setItem = (index, patch) => setForm((current) => ({ ...current, items: current.items.map((item, at) => (at === index ? { ...item, ...patch } : item)) }));
  const pickService = (index, serviceId) => {
    const service = setup.data?.services.find((row) => row.id === serviceId);
    setItem(index, service ? { serviceId, description: service.name, unitPrice: service.price.replace('.', ','), taxCategory: service.taxCategory } : { serviceId: '' });
  };
  const items = form.items.map((item) => ({ ...item, unitPrice: toAmount(item.unitPrice), sessions: Number(item.sessions) || 0 }));
  const valid = items.every((item) => item.unitPrice !== null && item.sessions >= 1 && item.description.trim());
  const preview = valid ? planPricing({ items, discountPct: (form.discountPct || '0').replace(',', '.') }) : null;

  const save = useMutation({
    mutationFn: (body) => (plan ? apiPut(`/clinic/plans/${plan.id}`, body) : apiPost('/clinic/plans', body)),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ['clinic', 'plans'] });
      queryClient.setQueryData(clinicKeys.plan(row.id), row);
      toastSuccess(plan ? t('clinic.planForm.updated') : t('clinic.planForm.created', { code: row.code }));
      onSaved?.(row);
      onClose();
    },
    onError: (failure) => {
      setError(failure.message);
      toastError(failure.message);
    },
  });
  function submit() {
    if (!patient) return setError(t('clinic.common.selectPatient'));
    if (!valid) return setError(t('clinic.planForm.invalidItems'));
    return save.mutate({
      ...(plan ? { expectedUpdatedAt: plan.updatedAt } : {}),
      patientId: patient.id,
      doctorId: form.doctorId || null,
      title: form.title,
      discountPct: (form.discountPct || '0').replace(',', '.'),
      depositPct: form.depositPct ? form.depositPct.replace(',', '.') : null,
      note: form.note || null,
      items: items.map((item) => ({ serviceId: item.serviceId || null, description: item.description, sessions: item.sessions, unitPrice: item.unitPrice, taxCategory: item.taxCategory })),
    });
  }
  const services = [{ value: '', label: t('clinic.planForm.freeItem') }, ...(setup.data?.services ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: `${row.name} (${formatMoney(row.price)})` }))];
  return (
    <Modal
      open
      size="xl"
      title={plan ? t('clinic.planForm.titleEdit', { code: plan.code }) : t('clinic.planForm.titleNew')}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button icon="check" disabled={save.isPending} onClick={submit}>{save.isPending ? t('common.saving') : t('clinic.planForm.saveDraft')}</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <PatientField value={patient} onChange={setPatient} disabled={Boolean(plan)} />
          <Input label={t('clinic.planForm.name')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={t('clinic.planForm.namePlaceholder')} />
          <Select label={t('clinic.common.doctor')} value={form.doctorId} onChange={(event) => setForm({ ...form, doctorId: event.target.value })} options={[{ value: '', label: t('clinic.common.notSelected') }, ...(setup.data?.doctors ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: row.displayName }))]} />
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('clinic.planForm.discountPct')} inputMode="decimal" value={form.discountPct} onChange={(event) => setForm({ ...form, discountPct: event.target.value })} />
            <Input label={t('clinic.planForm.depositPct')} inputMode="decimal" value={form.depositPct} placeholder={t('clinic.planForm.depositPlaceholder')} onChange={(event) => setForm({ ...form, depositPct: event.target.value })} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-ink">{t('clinic.planForm.items')}</span>
          {form.items.map((item, index) => (
            <div key={index} className="grid items-end gap-2 rounded-item border border-line p-2 sm:grid-cols-[1.2fr_1.4fr_0.5fr_0.7fr_0.8fr_auto]">
              <Select label={t('clinic.common.service')} compact value={item.serviceId} onChange={(event) => pickService(index, event.target.value)} options={services} />
              <Input label={t('clinic.planForm.description')} value={item.description} onChange={(event) => setItem(index, { description: event.target.value })} />
              <Input label={t('clinic.common.session')} inputMode="numeric" value={item.sessions} onChange={(event) => setItem(index, { sessions: event.target.value.replace(/\D/g, '') })} />
              <Input label={t('clinic.common.sessionPrice')} inputMode="decimal" value={item.unitPrice} onChange={(event) => setItem(index, { unitPrice: event.target.value })} />
              <Select label={t('clinic.planForm.tax')} compact value={item.taxCategory} onChange={(event) => setItem(index, { taxCategory: event.target.value })} options={CLINIC_TAX_CATEGORIES.map((value) => ({ value, label: TAX_APPLIES_TO_LABELS[value] ?? value }))} />
              <Button type="button" variant="ghost" icon="trash" aria-label={t('clinic.planForm.removeItem')} disabled={form.items.length === 1} onClick={() => setForm({ ...form, items: form.items.filter((_, at) => at !== index) })} />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" icon="plus" className="self-start" onClick={() => setForm({ ...form, items: [...form.items, emptyItem()] })}>{t('clinic.planForm.addItem')}</Button>
        </div>
        <Textarea label={t('clinic.planForm.note')} rows={2} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
        {preview && (
          <p className="rounded-item bg-surface-muted px-3 py-2 text-sm">
            {t('clinic.planForm.previewGross', { gross: formatMoney(preview.gross, hotel.data?.currency), discount: formatMoney(preview.discount, hotel.data?.currency) })}{' '}
            <strong>{t('clinic.planForm.previewSubtotal', { amount: formatMoney(preview.subtotal, hotel.data?.currency) })}</strong> {t('clinic.planForm.previewTaxNote')}
          </p>
        )}
        {error && <p className="text-sm font-semibold text-sec-strong">{error}</p>}
      </div>
    </Modal>
  );
}
