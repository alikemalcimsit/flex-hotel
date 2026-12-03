import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MANUAL_LEDGER_ACCOUNT_TYPES, MAX_LEDGER_TERM_DAYS, ledgerAccountCreateSchema, ledgerAccountUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys } from '../../lib/accounting.js';
import { apiPost, apiPut } from '../../lib/api.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Cari aç / düzenle (modül 47). Elle açılan cari şirket, şahıs ya da diğer olur; acente / tedarikçi / etkinlik
 * müşterisinin carisi kartından bağlanır — onun ünvan, vergi ve iletişim bilgisi kartından gelir, burada yalnız
 * not, kullanım ve (etkinlik müşterisinde) vade değişir.
 *
 * @param {{ account: any | null, onClose: () => void, onSaved?: (result: any) => void }} props
 */
export function AccountDialog({ account, onClose, onSaved }) {
  const t = useT();
  const queryClient = useQueryClient();
  const linked = Boolean(account?.linked);
  const termEditable = !linked || account?.linked?.kind === 'EVENT_CLIENT';
  const [values, setValues] = useState(() => ({
    type: account?.type ?? 'COMPANY',
    code: account?.code ?? '',
    name: account?.name ?? '',
    taxOffice: account?.taxOffice ?? '',
    taxNumber: account?.taxNumber ?? '',
    contactName: account?.contactName ?? '',
    phone: account?.phone ?? '',
    email: account?.email ?? '',
    address: account?.address ?? '',
    paymentTermDays: String(account?.paymentTermDays ?? 0),
    notes: account?.notes ?? '',
    isActive: account?.isActive ?? true,
  }));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const save = useMutation({
    mutationFn: (body) => (account ? apiPut(`/accounting/accounts/${account.id}`, body) : apiPost('/accounting/accounts', body)),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: accountingKeys.all });
      toastSuccess(account ? t('accounting.common.updated', { name: result.account.name }) : t('accounting.accountDialog.created', { name: result.account.name, code: result.account.code }));
      onSaved?.(result);
      onClose();
    },
    onError: (error) => {
      setServerError(error);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') {
        queryClient.invalidateQueries({ queryKey: accountingKeys.all });
        toastError(t('accounting.accountDialog.stale'));
      }
    },
  });

  function submit(event) {
    event.preventDefault();
    setServerError(null);
    if (String(values.paymentTermDays).trim() === '') return setErrors({ paymentTermDays: t('accounting.accountDialog.termRequired') });
    const { type, isActive, ...rest } = values;
    const body = account ? { ...rest, isActive, expectedUpdatedAt: account.updatedAt } : { ...rest, type };
    const checked = validateWith(account ? ledgerAccountUpdateSchema : ledgerAccountCreateSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending;
  return (
    <Modal
      open
      size="lg"
      title={account ? `${account.name} · ${account.code}` : t('accounting.accountDialog.newTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="ledger-account-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="ledger-account-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {serverError && !serverError.fields && (
          <Alert tone="danger" title={t('common.notSaved')} className="sm:col-span-2">
            {serverError.message}
          </Alert>
        )}
        {linked && (
          <Alert tone="info" title={t('accounting.accountDialog.linkedTitle')} className="sm:col-span-2">
            {account.linked.kind === 'AGENCY' ? t('accounting.accountDialog.linkedAgency') : account.linked.kind === 'SUPPLIER' ? t('accounting.accountDialog.linkedSupplier') : t('accounting.accountDialog.linkedEventClient')}
          </Alert>
        )}
        {!account && (
          <Select
            label={t('accounting.common.type')}
            name="account-type"
            value={values.type}
            onChange={set('type')}
            options={MANUAL_LEDGER_ACCOUNT_TYPES.map((value) => ({ value, label: t(`accounting.accountType.${value}`) }))}
            error={errors.type}
            disabled={busy}
          />
        )}
        <Input label={t('accounting.accountDialog.code')} name="account-code" value={values.code} onChange={set('code')} error={errors.code} disabled={busy || linked} />
        <Input label={t('accounting.accountDialog.name')} name="account-name" value={values.name} onChange={set('name')} error={errors.name} required disabled={busy || linked} className="sm:col-span-2" />
        <Input label={t('accounting.accountDialog.taxOffice')} name="account-tax-office" value={values.taxOffice} onChange={set('taxOffice')} error={errors.taxOffice} disabled={busy || linked} />
        <Input label={t('accounting.accountDialog.taxNumber')} name="account-tax-number" inputMode="numeric" value={values.taxNumber} onChange={set('taxNumber')} error={errors.taxNumber} disabled={busy || linked} />
        <Input label={t('accounting.accountDialog.contact')} name="account-contact" value={values.contactName} onChange={set('contactName')} error={errors.contactName} disabled={busy || linked} />
        <Input label={t('accounting.accountDialog.phone')} name="account-phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} disabled={busy || linked} />
        <Input label={t('accounting.accountDialog.email')} name="account-email" type="email" value={values.email} onChange={set('email')} error={errors.email} disabled={busy || linked} />
        <Input
          label={t('accounting.accountDialog.term', { max: MAX_LEDGER_TERM_DAYS })}
          name="account-term"
          inputMode="numeric"
          value={values.paymentTermDays}
          onChange={set('paymentTermDays')}
          error={errors.paymentTermDays}
          disabled={busy || !termEditable}
        />
        <Textarea label={t('accounting.accountDialog.address')} name="account-address" rows={2} value={values.address} onChange={set('address')} error={errors.address} disabled={busy || linked} className="sm:col-span-2" />
        <Textarea label={t('accounting.common.note')} name="account-notes" rows={2} value={values.notes} onChange={set('notes')} error={errors.notes} disabled={busy} className="sm:col-span-2" />
        {account && (
          <Checkbox
            label={t('accounting.common.inUse')}
            hint={t('accounting.accountDialog.activeHint')}
            checked={values.isActive}
            onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))}
            disabled={busy}
            className="sm:col-span-2"
          />
        )}
      </form>
    </Modal>
  );
}
