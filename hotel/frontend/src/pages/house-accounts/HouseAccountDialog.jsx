import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { HOUSE_ACCOUNT_MANUAL_KINDS, HOUSE_ACCOUNT_NAME_MAX, HOUSE_ACCOUNT_NOTE_MAX, createHouseAccountSchema, updateHouseAccountSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPatch, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { newRequestId, reservationKeys } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { LedgerAccountField } from '../accounting/LedgerAccountField.jsx';

/** Sunucu iki harften kısa aramayı reddeder. */
const MIN_GUEST_QUERY = 2;
const guestQuery = (search) => ({
  queryKey: reservationKeys.guests(search),
  queryFn: () => (search.length < MIN_GUEST_QUERY ? Promise.resolve([]) : api(withQuery('/reservations/guests', { q: search }))),
});

/**
 * Müşteri hesabı aç / düzenle (paket B): otelde kalmayan ama harcaması olan kişi ya da firma. Kişi misafir kartına,
 * firma muhasebedeki carisine bağlanabilir; fatura bilgisi oradan gelir. Grup hesabının adı gruptan gelir.
 *
 * @param {{ account?: any | null, onClose: () => void, onSaved: (account: any) => void }} props
 */
export function HouseAccountDialog({ account = null, onClose, onSaved }) {
  const t = useT();
  const can = useCan();
  // Cari arama ucu muhasebeyi ya da kasayı kullanana açık; öbürüne kutu gösterilmez.
  const canPickLedger = can(PERMISSIONS.ACCOUNTING_VIEW) || can(PERMISSIONS.PAYMENT_RECEIVE) || can(PERMISSIONS.PAYMENT_REFUND);
  const canPickGuest = can(PERMISSIONS.RESERVATIONS_VIEW);
  const [requestId] = useState(newRequestId);
  const group = account?.kind === 'GROUP';
  const [form, setForm] = useState(() => ({
    kind: account?.kind ?? 'PERSON',
    name: account?.name ?? '',
    phone: account?.phone ?? '',
    email: account?.email ?? '',
    note: account?.note ?? '',
  }));
  const [guest, setGuest] = useState(account?.guest ?? null);
  const [ledgerAccount, setLedgerAccount] = useState(account?.ledgerAccount ?? null);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const set = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    // Düzeltilen alanın hatası yazarken kalkar.
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in patch))));
  };
  const mutation = useMutation({
    mutationFn: (body) => (account ? apiPatch(`/house-accounts/${account.id}`, body) : apiPost('/house-accounts', body)),
    onSuccess: (result) => {
      toastSuccess(account ? t('houseAccount.form.saved') : t('houseAccount.form.created', { code: result.account.code }));
      onSaved(result.account);
      onClose();
    },
    onError: (error) => {
      setFailure(error.message);
      if (error.fields) setErrors(error.fields);
    },
  });
  const busy = mutation.isPending;

  function submit(event) {
    event.preventDefault();
    setFailure('');
    const { kind, ...rest } = form;
    const body = {
      ...rest,
      ...(group ? {} : { kind }),
      guestId: guest?.id ?? null,
      ledgerAccountId: ledgerAccount?.id ?? null,
      ...(account ? { expectedUpdatedAt: account.updatedAt } : { requestId }),
    };
    const result = validateWith(account ? updateHouseAccountSchema : createHouseAccountSchema, body);
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) mutation.mutate(body);
  }

  return (
    <Modal
      open
      size="md"
      title={account ? t('houseAccount.form.editTitle', { name: account.name }) : t('houseAccount.form.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="house-account-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : account ? t('common.save') : t('houseAccount.form.submit')}
          </Button>
        </>
      }
    >
      <form id="house-account-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure && <Alert tone="danger" title={t('common.notSaved')}>{failure}</Alert>}
        {group ? (
          <p className="text-sm text-ink-soft">{t('houseAccount.form.groupHint')}</p>
        ) : (
          <>
            <ChoiceChips label={t('houseAccount.field.kind')} options={HOUSE_ACCOUNT_MANUAL_KINDS.map((value) => ({ value, label: t(`houseAccount.kind.${value}`) }))} value={form.kind} onChange={(kind) => set({ kind })} disabled={busy} required />
            <Input label={form.kind === 'COMPANY' ? t('houseAccount.field.company') : t('houseAccount.field.name')} value={form.name} maxLength={HOUSE_ACCOUNT_NAME_MAX} onChange={(event) => set({ name: event.target.value })} error={errors.name} disabled={busy} required autoFocus />
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('houseAccount.field.phone')} type="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} error={errors.phone} disabled={busy} />
          <Input label={t('houseAccount.field.email')} type="email" value={form.email} onChange={(event) => set({ email: event.target.value })} error={errors.email} disabled={busy} />
        </div>
        {form.kind === 'PERSON' &&
          (guest ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-ink">{t('houseAccount.field.guest')}</span>
              <div className="flex items-center justify-between gap-3 rounded-item border border-line-strong bg-surface px-3 py-2">
                <span className="truncate font-semibold text-ink">{guest.name}</span>
                <Button size="sm" variant="ghost" icon="close" onClick={() => setGuest(null)} disabled={busy}>{t('accounting.field.change')}</Button>
              </div>
            </div>
          ) : (
            canPickGuest && (
              <div className="flex flex-col gap-1">
                <SearchPicker
                  label={t('houseAccount.field.guest')}
                  placeholder={t('houseAccount.field.guestPlaceholder')}
                  queryOf={guestQuery}
                  itemsOf={(data) => data?.guests ?? data ?? []}
                  renderItem={(item) => (
                    <span className="block">
                      <span className="block font-semibold">{item.name}</span>
                      <span className="block text-xs text-ink-muted">{[item.phone, item.email].filter(Boolean).join(' · ')}</span>
                    </span>
                  )}
                  onPick={(item) => {
                    setGuest({ id: item.id, name: item.name });
                    set({ name: form.name || item.name, phone: form.phone || item.phone || '', email: form.email || item.email || '' });
                  }}
                  emptyText={t('houseAccount.field.guestEmpty')}
                  disabled={busy}
                  error={errors.guestId}
                />
                <p className="text-xs text-ink-muted">{t('houseAccount.field.guestHint')}</p>
              </div>
            )
          ))}
        {(canPickLedger || ledgerAccount) && (
          <LedgerAccountField label={t('houseAccount.field.ledger')} value={ledgerAccount} onChange={setLedgerAccount} hint={t('houseAccount.field.ledgerHint')} error={errors.ledgerAccountId} disabled={busy} />
        )}
        <Textarea label={t('houseAccount.field.note')} rows={2} maxLength={HOUSE_ACCOUNT_NOTE_MAX} value={form.note} onChange={(event) => set({ note: event.target.value })} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}
