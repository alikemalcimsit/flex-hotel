import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { APARTMENT_METER_KINDS, apartmentUnitSchema } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPut } from '../../lib/api.js';
import { apartmentKeys, comma, layoutOptions, meterKindLabel } from '../../lib/apartment.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Formun alanları (boş alan boş metin). */
const fieldsOf = (unit) => ({
  block: unit?.block ?? '',
  floor: unit?.floor === null || unit?.floor === undefined ? '' : String(unit.floor),
  layout: unit?.layout ?? '',
  grossM2: comma(unit?.grossM2),
  netM2: comma(unit?.netM2),
  furnished: unit?.furnished ?? false,
  meterNumbers: Object.fromEntries(APARTMENT_METER_KINDS.map((kind) => [kind, unit?.meterNumbers?.[kind] ?? ''])),
  defaultRent: comma(unit?.defaultRent),
  defaultDues: comma(unit?.defaultDues),
  notes: unit?.notes ?? '',
});

/** Boş metin → null; sayısal alanda virgül noktaya. */
const blankToNull = (text) => (String(text ?? '').trim() === '' ? null : String(text).trim().replace(',', '.'));

/** Formdan gövde: boş sayı alanları null (zod boş metni 0'a çevirirdi), boş sayaç numaraları gönderilmez. */
function bodyOf(form, unit) {
  return {
    expectedUpdatedAt: unit?.updatedAt ?? null,
    block: form.block,
    floor: blankToNull(form.floor),
    layout: form.layout || null,
    grossM2: blankToNull(form.grossM2),
    netM2: blankToNull(form.netM2),
    furnished: form.furnished,
    meterNumbers: Object.fromEntries(Object.entries(form.meterNumbers).filter(([, value]) => value.trim() !== '').map(([kind, value]) => [kind, value.trim()])),
    defaultRent: blankToNull(form.defaultRent),
    defaultDues: blankToNull(form.defaultDues),
    notes: form.notes,
  };
}

/**
 * Daire bilgileri (modül 64; apart yönetimi): blok, kat, tip, brüt / net m², eşya, sayaç numaraları, varsayılan kira ve aidat
 * (yeni sözleşme formunu doldurur), not. Daire numarası ve oda tipi ön büronun oda ekranında.
 *
 * @param {{ unit: { id: string, number: string, unit: any | null }, onClose: () => void }} props
 */
export function UnitFormDialog({ unit: row, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => fieldsOf(row.unit));
  const [errors, setErrors] = useState({});

  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const setMeterNo = (kind, value) => {
    setForm((current) => ({ ...current, meterNumbers: { ...current.meterNumbers, [kind]: value } }));
    setErrors((current) => ({ ...current, [`meterNumbers.${kind}`]: undefined }));
  };

  const save = useMutation({
    mutationFn: (body) => apiPut(`/apartment/units/${row.id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      toastSuccess(t('apartment.unitForm.saved', { number: row.number }));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = bodyOf(form, row.unit);
    const checked = validateWith(apartmentUnitSchema, body);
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
      title={t('apartment.unitForm.title', { number: row.number })}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="apartment-unit-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      }
    >
      <form id="apartment-unit-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-3 text-sm font-bold text-ink">{t('apartment.unitForm.unitLegend')}</legend>
          <Input label={t('apartment.unitForm.block')} value={form.block} onChange={(event) => set('block', event.target.value)} error={errors.block} placeholder="B" />
          <Input label={t('apartment.unitForm.floor')} type="number" min={-5} max={200} value={form.floor} onChange={(event) => set('floor', event.target.value)} error={errors.floor} />
          <Select label={t('apartment.unitForm.layout')} value={form.layout} onChange={(event) => set('layout', event.target.value)} options={layoutOptions()} error={errors.layout} />
          <Input label={t('apartment.unitForm.grossM2')} inputMode="decimal" value={form.grossM2} onChange={(event) => set('grossM2', event.target.value)} error={errors.grossM2} placeholder="110" />
          <Input label={t('apartment.unitForm.netM2')} inputMode="decimal" value={form.netM2} onChange={(event) => set('netM2', event.target.value)} error={errors.netM2} placeholder="95" />
          <div className="flex items-end pb-2">
            <Checkbox id="apartment-unit-furnished" label={t('apartment.unitForm.furnished')} checked={form.furnished} onChange={(event) => set('furnished', event.target.checked)} />
          </div>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">{t('apartment.unitForm.defaultsLegend')}</legend>
          <Input label={t('apartment.unitForm.monthlyRent')} inputMode="decimal" value={form.defaultRent} onChange={(event) => set('defaultRent', event.target.value)} error={errors.defaultRent} placeholder="15000" />
          <Input label={t('apartment.unitForm.monthlyDues')} inputMode="decimal" value={form.defaultDues} onChange={(event) => set('defaultDues', event.target.value)} error={errors.defaultDues} placeholder="1200" />
          <p className="text-xs text-ink-muted sm:col-span-2">{t('apartment.unitForm.defaultsHint')}</p>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">{t('apartment.unitForm.metersLegend')}</legend>
          {APARTMENT_METER_KINDS.map((kind) => (
            <Input key={kind} label={meterKindLabel(kind)} value={form.meterNumbers[kind]} onChange={(event) => setMeterNo(kind, event.target.value)} error={errors[`meterNumbers.${kind}`]} />
          ))}
        </fieldset>

        <Textarea label={t('apartment.unitForm.notes')} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} rows={2} />
      </form>
    </Modal>
  );
}
