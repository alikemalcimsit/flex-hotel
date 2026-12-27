import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLeadSchema, LEAD_SOURCES, updateLeadSchema } from '@hotelos/hotel-contracts';
import { Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const EMPTY = {
  guestId: null,
  name: '',
  company: '',
  phone: '',
  email: '',
  source: 'PHONE',
  checkIn: '',
  checkOut: '',
  roomTypeId: '',
  adults: '',
  children: '',
  notes: '',
  followUpAt: '',
};

/** Fırsat DTO'su → form değerleri; yeni fırsatta misafir kartından gelen bilgi (`prefill`). */
function formOf(lead, prefill) {
  if (!lead) return { ...EMPTY, ...Object.fromEntries(Object.entries(prefill ?? {}).map(([key, value]) => [key, value ?? EMPTY[key]])) };
  return {
    guestId: lead.guestId ?? null,
    name: lead.name,
    company: lead.company ?? '',
    phone: lead.phone ?? '',
    email: lead.email ?? '',
    source: lead.source,
    checkIn: lead.checkIn ?? '',
    checkOut: lead.checkOut ?? '',
    roomTypeId: lead.roomTypeId ?? '',
    adults: lead.adults === null ? '' : String(lead.adults),
    children: lead.children === null ? '' : String(lead.children),
    notes: lead.notes ?? '',
    followUpAt: lead.followUpAt ?? '',
  };
}

/** Form değerleri → sözleşme gövdesi (boş metinler null/undefined'a iner). */
function payloadOf(form) {
  return {
    name: form.name,
    company: form.company,
    phone: form.phone,
    email: form.email,
    source: form.source,
    guestId: form.guestId,
    checkIn: form.checkIn || null,
    checkOut: form.checkOut || null,
    roomTypeId: form.roomTypeId || null,
    adults: form.adults === '' ? null : form.adults,
    children: form.children === '' ? null : form.children,
    notes: form.notes,
    followUpAt: form.followUpAt || null,
  };
}

/**
 * Fırsat aç / düzenle modalı (modül 36). Aynı form iki modda: `lead` verilirse
 * düzenleme (optimistic-lock sürümüyle), verilmezse yeni kayıt. `prefill` misafir kartından ya da kontak kişiden açılan
 * fırsatı kişiye bağlar; bağ düzenlemede de korunur.
 *
 * @param {{ lead?: object | null, prefill?: { guestId: string, name: string, company?: string | null, phone?: string | null, email?: string | null }, onSaved: (lead: object) => void, onClose: () => void }} props
 */
export function LeadFormModal({ lead = null, prefill = undefined, onSaved, onClose }) {
  const t = useT();
  const sourceOptions = LEAD_SOURCES.map((value) => ({ value, label: t(`agencies.sales.leadSource.${value}`) }));
  const [form, setForm] = useState(() => formOf(lead, prefill));
  const [errors, setErrors] = useState({});

  const roomTypes = useQuery({ queryKey: ['settings', 'room-types', 'all'], queryFn: () => api('/settings/room-types?pageSize=200') });

  const mutation = useMutation({
    mutationFn: (values) => (lead ? apiPut(`/sales/leads/${lead.id}`, values) : apiPost('/sales/leads', values)),
    onSuccess: (saved) => {
      toastSuccess(lead ? t('agencies.sales.lead.updated') : t('agencies.sales.lead.created'));
      onSaved(saved);
    },
    onError: (error) => toastError(error.message),
  });

  const setField = (name) => (event) => {
    const value = event?.target ? event.target.value : event;
    setForm((current) => ({ ...current, [name]: value }));
  };

  function save() {
    const schema = lead ? updateLeadSchema : createLeadSchema;
    const body = lead ? { ...payloadOf(form), expectedUpdatedAt: lead.updatedAt } : payloadOf(form);
    const result = validateWith(schema, body);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(result.data);
  }

  return (
    <Modal
      open
      title={lead ? t('agencies.sales.lead.editTitle') : t('agencies.sales.lead.newTitle')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="check" disabled={mutation.isPending} onClick={save}>
            {mutation.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('agencies.sales.lead.name')} name="name" value={form.name} error={errors.name} onChange={setField('name')} />
          <Input label={t('agencies.sales.lead.company')} name="company" value={form.company} error={errors.company} onChange={setField('company')} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('agencies.sales.lead.phone')} name="phone" value={form.phone} error={errors.phone} onChange={setField('phone')} />
          <Input label={t('agencies.sales.lead.email')} name="email" value={form.email} error={errors.email} onChange={setField('email')} />
          <Select label={t('agencies.sales.lead.source')} name="source" value={form.source} error={errors.source} onChange={setField('source')} options={sourceOptions} />
        </div>

        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('agencies.sales.lead.stayRequest')}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('agencies.sales.lead.checkIn')} name="checkIn" type="date" value={form.checkIn} error={errors.checkIn} onChange={setField('checkIn')} />
          <Input label={t('agencies.sales.lead.checkOut')} name="checkOut" type="date" value={form.checkOut} error={errors.checkOut} onChange={setField('checkOut')} />
          <Select
            label={t('agencies.sales.lead.roomType')}
            name="roomTypeId"
            value={form.roomTypeId}
            error={errors.roomTypeId}
            onChange={setField('roomTypeId')}
            options={[{ value: '', label: t('agencies.sales.lead.notSelected') }, ...(roomTypes.data?.items ?? []).map((type) => ({ value: type.id, label: type.name }))]}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('agencies.sales.lead.adults')} name="adults" type="number" min="1" value={form.adults} error={errors.adults} onChange={setField('adults')} />
          <Input label={t('agencies.sales.lead.children')} name="children" type="number" min="0" value={form.children} error={errors.children} onChange={setField('children')} />
          <Input
            label={t('agencies.sales.lead.followUp')}
            name="followUpAt"
            type="date"
            value={form.followUpAt}
            error={errors.followUpAt}
            onChange={setField('followUpAt')}
          />
        </div>
        <Textarea label={t('agencies.sales.lead.note')} name="notes" rows={3} value={form.notes} error={errors.notes} onChange={setField('notes')} />
      </div>
    </Modal>
  );
}
