import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  MAX_AGENCY_CODE_LENGTH,
  MAX_COMMISSION_PCT,
  MAX_CONTRACT_END_REASON_LENGTH,
  MAX_PAYMENT_TERM_DAYS,
  MAX_STOP_SALE_REASON_LENGTH,
  addStopSaleSchema,
  createAgencySchema,
  createContractSchema,
  endContractSchema,
  updateAgencySchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { apiPatch, apiPost } from '../../lib/api.js';
import { agencyKeys } from '../../lib/agencies.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';

/** Sunucu hatasını form alanlarına ya da bildirime dağıtır. @param {Error & { fields?: object, code?: string }} error @param {(fields: object) => void} setErrors */
function handleError(error, setErrors) {
  if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
  toastError(error.code === 'STALE_WRITE' ? tNow('agencies.dialog.stale') : error.message);
}

/* ══════════════════ Acente kartı ══════════════════ */

const EMPTY_AGENCY = Object.freeze({
  code: '',
  name: '',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  taxOffice: '',
  taxNumber: '',
  commissionPct: '0',
  paymentTermDays: '0',
  paysRoomOnAccount: false,
  notes: '',
});

/** @param {any} agency */
const draftOf = (agency) =>
  agency
    ? {
        code: agency.code,
        name: agency.name,
        contactName: agency.contactName ?? '',
        phone: agency.phone ?? '',
        email: agency.email ?? '',
        address: agency.address ?? '',
        taxOffice: agency.taxOffice ?? '',
        taxNumber: agency.taxNumber ?? '',
        commissionPct: String(agency.commissionPct),
        paymentTermDays: String(agency.paymentTermDays),
        paysRoomOnAccount: Boolean(agency.paysRoomOnAccount),
        notes: agency.notes ?? '',
      }
    : { ...EMPTY_AGENCY };

/**
 * Acente kartı: açma ve düzenleme (modül 29). Komisyon oranı rezervasyon
 * açılırken rezervasyona kopyalanır; kartta değişirse açılmış rezervasyonlar
 * etkilenmez.
 *
 * @param {{ agency?: any, onClose: () => void, onSaved: (agency: any) => void }} props
 */
export function AgencyFormDialog({ agency, onClose, onSaved }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() => draftOf(agency));
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const save = useMutation({
    mutationFn: (payload) => (agency ? apiPatch(`/agencies/${agency.id}`, payload) : apiPost('/agencies', payload)),
    onSuccess: (saved) => {
      toastSuccess(agency ? t('agencies.dialog.agencyUpdated') : t('agencies.dialog.agencyCreated'));
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      onSaved(saved);
    },
    onError: (error) => {
      handleError(error, setErrors);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: agencyKeys.all });
    },
  });

  function submit(event) {
    event.preventDefault();
    const payload = { ...values, ...(agency ? { expectedUpdatedAt: agency.updatedAt } : {}) };
    // Boş komisyon "0" sayılır (şema varsayılanı); boş vade 0 gündür.
    if (payload.commissionPct === '') payload.commissionPct = undefined;
    const checked = validateWith(agency ? updateAgencySchema : createAgencySchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate(payload);
  }

  const busy = save.isPending;
  return (
    <Modal
      open
      size="lg"
      title={agency ? t('agencies.dialog.editTitle', { name: agency.name }) : t('agencies.dialog.newAgency')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="agency-form" icon="check" disabled={busy}>{busy ? t('common.saving') : t('agencies.dialog.save')}</Button>
        </>
      }
    >
      <form id="agency-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('agencies.dialog.code')} name="agency-code" value={values.code} onChange={set('code')} error={errors.code} maxLength={MAX_AGENCY_CODE_LENGTH} placeholder="TUI" disabled={busy} className="uppercase" required />
          <Input label={t('agencies.dialog.companyName')} name="agency-name" value={values.name} onChange={set('name')} error={errors.name} disabled={busy} className="sm:col-span-2" required />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('agencies.dialog.contact')} name="agency-contact" value={values.contactName} onChange={set('contactName')} error={errors.contactName} disabled={busy} />
          <Input label={t('agencies.dialog.phone')} name="agency-phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} disabled={busy} />
          <Input label={t('agencies.dialog.email')} name="agency-email" type="email" value={values.email} onChange={set('email')} error={errors.email} disabled={busy} />
        </div>
        <Input label={t('agencies.dialog.address')} name="agency-address" value={values.address} onChange={set('address')} error={errors.address} disabled={busy} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('agencies.dialog.taxOffice')} name="agency-tax-office" value={values.taxOffice} onChange={set('taxOffice')} error={errors.taxOffice} disabled={busy} />
          <Input label={t('agencies.dialog.taxNumber')} name="agency-tax-number" value={values.taxNumber} onChange={set('taxNumber')} error={errors.taxNumber} disabled={busy} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Input label={t('agencies.dialog.commission')} name="agency-commission" type="number" inputMode="decimal" min={0} max={MAX_COMMISSION_PCT} step="0.01" value={values.commissionPct} onChange={set('commissionPct')} error={errors.commissionPct} disabled={busy} />
            <p className="text-xs text-ink-muted">{t('agencies.dialog.commissionHint')}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Input label={t('agencies.dialog.term')} name="agency-term" type="number" inputMode="numeric" min={0} max={MAX_PAYMENT_TERM_DAYS} step="1" value={values.paymentTermDays} onChange={set('paymentTermDays')} error={errors.paymentTermDays} disabled={busy} />
            <p className="text-xs text-ink-muted">{t('agencies.dialog.termHint')}</p>
          </div>
        </div>
        <Checkbox
          label={t('agencies.dialog.paysRoom')}
          hint={t('agencies.dialog.paysRoomHint')}
          name="agency-pays-room"
          checked={values.paysRoomOnAccount}
          onChange={(event) => setValues((current) => ({ ...current, paysRoomOnAccount: event.target.checked }))}
          disabled={busy}
        />
        <Textarea label={t('agencies.dialog.note')} name="agency-notes" rows={3} value={values.notes} onChange={set('notes')} error={errors.notes} disabled={busy} />
      </form>
    </Modal>
  );
}

/* ══════════════════ Kontrat ══════════════════ */

/**
 * Yeni taslak kontrat: ad ve dönem. Fiyatlar kontrat ekranında girilir.
 *
 * @param {{ agencyId: string, onClose: () => void, onCreated: (contract: any) => void }} props
 */
export function CreateContractDialog({ agencyId, onClose, onCreated }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ name: '', startDate: '', endDate: '', notes: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const create = useMutation({
    mutationFn: (payload) => apiPost(`/agencies/${agencyId}/contracts`, payload),
    onSuccess: (contract) => {
      toastSuccess(t('agencies.dialog.contractCreated'));
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      onCreated(contract);
    },
    onError: (error) => handleError(error, setErrors),
  });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(createContractSchema, values);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    create.mutate(values);
  }

  const busy = create.isPending;
  return (
    <Modal
      open
      size="md"
      title={t('agencies.dialog.newContract')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="contract-form" icon="check" disabled={busy}>{busy ? t('agencies.dialog.opening') : t('agencies.dialog.createDraft')}</Button>
        </>
      }
    >
      <form id="contract-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input label={t('agencies.dialog.contractName')} name="new-contract-name" value={values.name} onChange={set('name')} error={errors.name} placeholder={t('agencies.dialog.contractNamePlaceholder')} disabled={busy} required />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('agencies.dialog.from')} name="new-contract-start" type="date" value={values.startDate} onChange={set('startDate')} error={errors.startDate} disabled={busy} required />
          <Input label={t('agencies.dialog.toInclusive')} name="new-contract-end" type="date" min={values.startDate || undefined} value={values.endDate} onChange={set('endDate')} error={errors.endDate} disabled={busy} required />
        </div>
        <Textarea label={t('agencies.dialog.note')} name="new-contract-notes" rows={2} value={values.notes} onChange={set('notes')} error={errors.notes} disabled={busy} />
        <Alert tone="info" title={t('agencies.dialog.draftTitle')}>
          {t('agencies.dialog.draftBody')}
        </Alert>
      </form>
    </Modal>
  );
}

/**
 * Satıştaki kontratı sonlandırır (geri açılmaz).
 *
 * @param {{ contract: any, onClose: () => void, onDone: () => void }} props
 */
export function EndContractDialog({ contract, onClose, onDone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const end = useMutation({
    mutationFn: (payload) => apiPost(`/agencies/contracts/${contract.id}/end`, payload),
    onSuccess: () => {
      toastSuccess(t('agencies.dialog.contractEnded'));
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      onDone();
    },
    onError: (error) => handleError(error, setErrors),
  });

  function submit(event) {
    event.preventDefault();
    const payload = { expectedUpdatedAt: contract.updatedAt, reason };
    const checked = validateWith(endContractSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    end.mutate(payload);
  }

  const busy = end.isPending;
  return (
    <Modal
      open
      size="sm"
      title={t('agencies.dialog.endTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="end-contract-form" variant="danger" icon="lock" disabled={busy}>{busy ? t('agencies.dialog.ending') : t('agencies.dialog.end')}</Button>
        </>
      }
    >
      <form id="end-contract-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Alert tone="warning" title={t('agencies.dialog.irreversible')}>
          {t('agencies.dialog.endBody', { name: contract.name })}
        </Alert>
        <Textarea label={t('agencies.dialog.reason')} name="end-contract-reason" rows={3} maxLength={MAX_CONTRACT_END_REASON_LENGTH} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={busy} required />
      </form>
    </Modal>
  );
}

/**
 * Stop-sale ekler. Açılmış rezervasyonlar iptal edilmez; kaç tanesinin etkilenmediği bildirilir.
 *
 * @param {{ contract: any, onClose: () => void, onDone: () => void }} props
 */
export function StopSaleDialog({ contract, onClose, onDone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { roomTypes } = useRoomTypes();
  const [values, setValues] = useState({ roomTypeId: '', startDate: contract.startDate, endDate: contract.startDate, reason: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const add = useMutation({
    mutationFn: (payload) => apiPost(`/agencies/contracts/${contract.id}/stop-sales`, payload),
    onSuccess: (result) => {
      toastSuccess(
        result.existingReservations > 0
          ? t('agencies.dialog.stopSaleAddedExisting', { count: result.existingReservations })
          : t('agencies.dialog.stopSaleAdded'),
      );
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      onDone();
    },
    onError: (error) => handleError(error, setErrors),
  });

  function submit(event) {
    event.preventDefault();
    const payload = { ...values, roomTypeId: values.roomTypeId || null };
    const checked = validateWith(addStopSaleSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    if (values.startDate < contract.startDate || values.endDate > contract.endDate) {
      setErrors({ startDate: t('agencies.dialog.stopSaleOutside') });
      return;
    }
    setErrors({});
    add.mutate(payload);
  }

  const busy = add.isPending;
  const options = [{ value: '', label: t('agencies.dialog.allRoomTypes') }, ...roomTypes.map((type) => ({ value: type.id, label: type.name }))];
  return (
    <Modal
      open
      size="md"
      title={t('agencies.dialog.addStopSale')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="stop-sale-form" icon="alertTriangle" disabled={busy}>{busy ? t('agencies.dialog.adding') : t('agencies.dialog.addStopSale')}</Button>
        </>
      }
    >
      <form id="stop-sale-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Select label={t('agencies.dialog.scope')} name="stop-scope" value={values.roomTypeId} onChange={set('roomTypeId')} options={options} error={errors.roomTypeId} disabled={busy} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('agencies.dialog.from')} name="stop-start" type="date" min={contract.startDate} max={contract.endDate} value={values.startDate} onChange={set('startDate')} error={errors.startDate} disabled={busy} required />
          <Input label={t('agencies.dialog.toInclusive')} name="stop-end" type="date" min={values.startDate || contract.startDate} max={contract.endDate} value={values.endDate} onChange={set('endDate')} error={errors.endDate} disabled={busy} required />
        </div>
        <Input label={t('agencies.dialog.reason')} name="stop-reason" maxLength={MAX_STOP_SALE_REASON_LENGTH} value={values.reason} onChange={set('reason')} error={errors.reason} placeholder={t('agencies.dialog.optional')} disabled={busy} />
        <p className="text-xs text-ink-muted">
          {t('agencies.dialog.stopSaleHint')}
        </p>
      </form>
    </Modal>
  );
}
