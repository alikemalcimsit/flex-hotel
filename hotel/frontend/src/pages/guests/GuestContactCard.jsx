import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card } from '@hotelos/ui';
import { useI18n, useT } from '../../i18n/index.jsx';
import { countryName } from '../../lib/countryNames.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { LeadFormModal } from '../sales/LeadFormModal.jsx';
import { GuestContactDialog } from './GuestContactDialog.jsx';

/**
 * Misafir kartında iletişim bölümü (107, paket C): asıl ve ek telefon / e-postalar, öncelik sırasıyla adresler, kontak
 * kişi bilgisi. Satış yetkilisi buradan misafir adına fırsat açar.
 *
 * @param {{ guest: any, canManage: boolean }} props
 */
export function GuestContactCard({ guest, canManage }) {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  /** `edit` | `lead` | null */
  const [dialog, setDialog] = useState(null);
  const canSell = can(PERMISSIONS.SALES_MANAGE);

  return (
    <Card
      title={t('guests.contact.title')}
      actions={
        <>
          {canSell && <Button size="sm" variant="ghost" icon="plus" onClick={() => setDialog('lead')}>{t('guests.contact.openLead')}</Button>}
          {canManage && <Button size="sm" variant="outline" icon="pencil" onClick={() => setDialog('edit')}>{t('guests.contact.edit')}</Button>}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 text-sm lg:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('guests.contact.reach')}</h3>
          <ContactLine value={guest.phone} label={guest.phones.length ? t('guests.contact.primary') : null} empty={t('guests.contact.noPhone')} />
          {guest.phones.map((row) => <ContactLine key={row.value} value={row.value} label={row.label} />)}
          <ContactLine value={guest.email} label={guest.emails.length ? t('guests.contact.primary') : null} empty={t('guests.contact.noEmail')} />
          {guest.emails.map((row) => <ContactLine key={row.value} value={row.value} label={row.label} />)}
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('guests.contact.addresses')}</h3>
          {guest.addresses.length === 0 ? (
            <p className="text-ink-muted">{t('guests.contact.noAddress')}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {guest.addresses.map((row) => <AddressLine key={row.id} address={row} />)}
            </ol>
          )}
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('guests.contact.company')}</h3>
          {guest.isContactPerson && <Badge tone="info" className="self-start">{t('guests.contact.person')}</Badge>}
          {guest.company || guest.jobTitle ? (
            <p className="text-ink">
              {guest.company && <span className="block font-semibold">{guest.company}</span>}
              {guest.jobTitle && <span className="block text-ink-soft">{guest.jobTitle}</span>}
            </p>
          ) : (
            <p className="text-ink-muted">{t('guests.contact.noCompany')}</p>
          )}
        </section>
      </div>
      {dialog === 'edit' && <GuestContactDialog guest={guest} onClose={() => setDialog(null)} />}
      {dialog === 'lead' && (
        <LeadFormModal
          prefill={{ guestId: guest.id, name: guest.name, company: guest.company, phone: guest.phone, email: guest.email }}
          onSaved={(lead) => navigate(`/satis/${lead.id}`)}
          onClose={() => setDialog(null)}
        />
      )}
    </Card>
  );
}

/** @param {{ value: string | null, label?: string | null, empty?: string }} props */
function ContactLine({ value, label, empty }) {
  if (!value) return <p className="text-ink-muted">{empty}</p>;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-ink">
      <span className="break-all">{value}</span>
      {label && <span className="text-xs text-ink-muted">{label}</span>}
    </p>
  );
}

/** @param {{ address: any }} props */
function AddressLine({ address }) {
  const t = useT();
  const { locale } = useI18n();
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-xs font-semibold text-ink-muted">{t(`guests.addressKind.${address.kind}`)}</span>
      {address.companyName && <span className="font-semibold text-ink">{address.companyName}</span>}
      {address.companyName && address.taxNumber && <span className="font-mono text-xs text-ink-muted">{[address.taxOffice, address.taxNumber].filter(Boolean).join(' · ')}</span>}
      <span className="text-ink">{address.street}</span>
      <span className="text-ink-soft">{[address.district, [address.postalCode, address.city].filter(Boolean).join(' '), countryName(address.country, locale)].filter(Boolean).join(', ')}</span>
    </li>
  );
}
