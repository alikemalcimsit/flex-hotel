import { useState } from 'react';
import {
  GUEST_ADDRESS_KINDS,
  MAX_COMPANY_NAME_LENGTH,
  MAX_CONTACT_LABEL_LENGTH,
  MAX_GUEST_ADDRESSES,
  MAX_GUEST_EXTRA_CONTACTS,
  MAX_JOB_TITLE_LENGTH,
  guestContactsUpdateSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useI18n, useT } from '../../i18n/index.jsx';
import { countryOptions } from '../../lib/countryNames.js';
import { useSaveGuestContacts } from '../../lib/crm.js';
import { blankAddress, contactsBody, contactsForm, makePrimary, missingLegalNames, moveItem, sentIndexOf } from '../../lib/guestContacts.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/**
 * Misafirin iletişimini düzenle (107, paket C): telefonlar, e-postalar, sırası öncelik olan adresler ve kontak kişi
 * bilgisi tek pencerede, tek kayıtla. Boş bırakılan ek telefon / e-posta satırı gönderilmez.
 *
 * @param {{ guest: any, onClose: () => void }} props
 */
export function GuestContactDialog({ guest, onClose }) {
  const t = useT();
  const [form, setForm] = useState(() => contactsForm(guest));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const save = useSaveGuestContacts(guest.id);
  const busy = save.isPending;
  const patch = (next) => setForm((current) => ({ ...current, ...next }));

  function submit(event) {
    event.preventDefault();
    setFailure(null);
    const result = validateWith(guestContactsUpdateSchema, contactsBody(form, guest.updatedAt));
    const unnamed = Object.fromEntries(missingLegalNames(form).map((path) => [path, t('guests.contact.legalNameRequired')]));
    if (!result.ok || Object.keys(unnamed).length > 0) {
      setErrors({ ...(result.ok ? {} : result.errors), ...unnamed });
      return;
    }
    setErrors({});
    save.mutate(result.data, {
      onSuccess: () => {
        toastSuccess(t('guests.contact.saved'));
        onClose();
      },
      onError: (error) => {
        setErrors(error.fields ?? {});
        setFailure(error.message);
      },
    });
  }

  return (
    <Modal
      open
      size="lg"
      title={t('guests.contact.editTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="guest-contact-form" icon="check" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</Button>
        </>
      }
    >
      <form id="guest-contact-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        {(failure || Object.keys(errors).length > 0) && <Alert tone="danger" title={failure ?? t('guests.contact.fixErrors')} />}
        <ContactList kind="phone" form={form} onChange={patch} errors={errors} disabled={busy} />
        <ContactList kind="email" form={form} onChange={patch} errors={errors} disabled={busy} />

        <section className="flex flex-col gap-3" aria-labelledby="guest-addresses">
          <div>
            <h3 id="guest-addresses" className="text-sm font-bold text-ink">{t('guests.contact.addresses')}</h3>
            <p className="text-xs text-ink-muted">{t('guests.contact.addressesHint')}</p>
          </div>
          {form.addresses.map((address, index) => (
            <AddressFields
              key={address.key}
              address={address}
              index={index}
              count={form.addresses.length}
              errors={errors}
              disabled={busy}
              onChange={(next) => patch({ addresses: form.addresses.map((row, at) => (at === index ? next : row)) })}
              onMove={(step) => patch({ addresses: moveItem(form.addresses, index, step) })}
              onRemove={() => patch({ addresses: form.addresses.filter((_, at) => at !== index) })}
            />
          ))}
          {form.addresses.length < MAX_GUEST_ADDRESSES && (
            <div>
              <Button type="button" size="sm" variant="outline" icon="plus" disabled={busy} onClick={() => patch({ addresses: [...form.addresses, blankAddress(form.addresses)] })}>
                {t('guests.contact.addAddress')}
              </Button>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3" aria-labelledby="guest-company">
          <h3 id="guest-company" className="text-sm font-bold text-ink">{t('guests.contact.company')}</h3>
          <Checkbox
            label={t('guests.contact.isContactPerson')}
            hint={t('guests.contact.isContactPersonHint')}
            checked={form.isContactPerson}
            onChange={(event) => patch({ isContactPerson: event.target.checked })}
            disabled={busy}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label={t('guests.contact.companyName')} name="company" value={form.company} onChange={(event) => patch({ company: event.target.value })} error={errors.company} maxLength={MAX_COMPANY_NAME_LENGTH} disabled={busy} autoComplete="off" />
            <Input label={t('guests.contact.jobTitle')} name="jobTitle" value={form.jobTitle} onChange={(event) => patch({ jobTitle: event.target.value })} error={errors.jobTitle} maxLength={MAX_JOB_TITLE_LENGTH} disabled={busy} autoComplete="off" />
          </div>
        </section>
      </form>
    </Modal>
  );
}

/**
 * Asıl telefon (ya da e-posta) ve ekleri. "Asıl yap" iki değeri yer değiştirir.
 * @param {{ kind: 'phone' | 'email', form: any, onChange: (patch: any) => void, errors: Record<string, string>, disabled: boolean }} props
 */
function ContactList({ kind, form, onChange, errors, disabled }) {
  const t = useT();
  const list = kind === 'phone' ? 'phones' : 'emails';
  const type = kind === 'phone' ? 'tel' : 'email';
  const rows = form[list];
  const set = (index, field) => (event) => onChange({ [list]: rows.map((row, at) => (at === index ? { ...row, [field]: event.target.value } : row)) });
  const name = t(`guests.field.${kind}`);
  return (
    <section className="flex flex-col gap-2" aria-label={name}>
      <Input label={rows.length ? t('guests.contact.primaryOf', { name }) : name} name={kind} type={type} value={form[kind]} onChange={(event) => onChange({ [kind]: event.target.value })} error={errors[kind]} disabled={disabled} autoComplete="off" />
      {rows.map((row, index) => {
        const error = row.value.trim() ? errors[`${list}.${sentIndexOf(rows, index)}.value`] : undefined;
        return (
          <div key={row.key} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
            <Input className="min-w-0 basis-full sm:flex-[3] sm:basis-0" type={type} aria-label={t('guests.contact.extraOf', { name, index: index + 1 })} value={row.value} onChange={set(index, 'value')} error={error} disabled={disabled} autoComplete="off" />
            <Input className="min-w-0 flex-[2] basis-0" aria-label={t('guests.contact.label')} placeholder={t('guests.contact.labelPlaceholder')} value={row.label} onChange={set(index, 'label')} maxLength={MAX_CONTACT_LABEL_LENGTH} disabled={disabled} autoComplete="off" />
            <Button type="button" variant="ghost" size="sm" className="mt-1 shrink-0" disabled={disabled || !row.value.trim()} onClick={() => onChange(makePrimary(form, kind, index))}>{t('guests.contact.makePrimary')}</Button>
            <Button type="button" variant="ghost" size="sm" icon="trash" className="mt-1 shrink-0" aria-label={t('guests.contact.removeExtra', { name, index: index + 1 })} disabled={disabled} onClick={() => onChange({ [list]: rows.filter((_, at) => at !== index) })} />
          </div>
        );
      })}
      {rows.length < MAX_GUEST_EXTRA_CONTACTS && form[kind].trim() !== '' && (
        <div>
          <Button type="button" size="sm" variant="ghost" icon="plus" disabled={disabled} onClick={() => onChange({ [list]: [...rows, { key: crypto.randomUUID(), value: '', label: '' }] })}>
            {t(`guests.contact.add.${kind}`)}
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * @param {{ address: any, index: number, count: number, errors: Record<string, string>, disabled: boolean, onChange: (next: any) => void, onMove: (step: number) => void, onRemove: () => void }} props
 */
function AddressFields({ address, index, count, errors, disabled, onChange, onMove, onRemove }) {
  const t = useT();
  const { locale } = useI18n();
  const error = (field) => errors[`addresses.${index}.${field}`];
  const set = (field) => (event) => onChange({ ...address, [field]: event.target.value });
  const field = (name, label, props = {}) => <Input label={label} name={`addresses.${index}.${name}`} value={address[name]} onChange={set(name)} error={error(name)} disabled={disabled} autoComplete="off" {...props} />;
  return (
    <fieldset className="flex flex-col gap-3 rounded-panel border border-line p-4">
      <legend className="sr-only">{t('guests.contact.addressNo', { index: index + 1 })}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-muted">{index === 0 && count > 1 ? t('guests.contact.firstChoice') : t('guests.contact.addressNo', { index: index + 1 })}</span>
        <span className="flex gap-1">
          {index > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => onMove(-1)} disabled={disabled}>{t('guests.contact.moveUp')}</Button>}
          {index < count - 1 && <Button type="button" size="sm" variant="ghost" onClick={() => onMove(1)} disabled={disabled}>{t('guests.contact.moveDown')}</Button>}
          <Button type="button" size="sm" variant="ghost" icon="trash" onClick={onRemove} disabled={disabled} aria-label={t('guests.contact.removeAddress', { index: index + 1 })} />
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select label={t('guests.contact.kind')} name={`addresses.${index}.kind`} value={address.kind} onChange={set('kind')} options={GUEST_ADDRESS_KINDS.map((value) => ({ value, label: t(`guests.addressKind.${value}`) }))} error={error('kind')} disabled={disabled} />
        <Select label={t('guests.contact.country')} name={`addresses.${index}.country`} value={address.country} onChange={set('country')} options={[{ value: '', label: t('stay.guest.choose') }, ...countryOptions(locale)]} error={error('country')} disabled={disabled} />
        {field('street', t('guests.contact.street'), { className: 'sm:col-span-2' })}
        {field('district', t(address.country === 'TR' ? 'guests.contact.district' : 'guests.contact.districtOptional'))}
        {field('city', t('guests.contact.city'))}
        {field('postalCode', t('guests.contact.postalCode'))}
      </div>
      <Checkbox
        label={t('guests.contact.toCompany')}
        hint={t('guests.contact.toCompanyHint')}
        checked={address.toCompany}
        onChange={(event) => onChange({ ...address, toCompany: event.target.checked })}
        disabled={disabled}
      />
      {address.toCompany && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field('companyName', t('guests.contact.legalName'), { className: 'sm:col-span-2' })}
          {field('taxNumber', t('guests.contact.taxNumber'))}
          {field('taxOffice', t('guests.contact.taxOffice'))}
        </div>
      )}
    </fieldset>
  );
}
